import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import sharp from "sharp";
import { PHOTO_ONLY_IDEA, type MessageCard, type PostView } from "../../src/shared/studio";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let conversation: typeof import("../../src/server/studio/conversation-store");
let posts: typeof import("../../src/server/studio/post/handlers");
let changes: typeof import("../../src/server/studio/post/changes");
let kely: typeof import("../../src/server/studio/assistant/handlers");
let turn: typeof import("../../src/server/studio/assistant/turn");
let visual: typeof import("../../src/server/studio/visual/handlers");
let background: typeof import("../../src/server/studio/background");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false", KELY_STUDIO_CODES: "false", KELY_STUDIO_TRIAL: "false" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  conversation = await import("../../src/server/studio/conversation-store");
  posts = await import("../../src/server/studio/post/handlers");
  changes = await import("../../src/server/studio/post/changes");
  kely = await import("../../src/server/studio/assistant/handlers");
  turn = await import("../../src/server/studio/assistant/turn");
  visual = await import("../../src/server/studio/visual/handlers");
  background = await import("../../src/server/studio/background");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
  rmSync(assetRoot, { recursive: true, force: true });
});

type Viewer = { id: string; name: string; email: string };
const codeIs = (code: string) => (error: { code?: string }) => error.code === code;

async function owner() {
  const viewer: Viewer = { id: randomUUID(), name: "Conversation test", email: `${randomUUID()}@studio.example.test` };
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [viewer.id, viewer.name, viewer.email]);
  const brand = await store.createBrand(viewer.id, { name: "Studio brand", website: "https://example.com/", language: "en", examples: [] });
  await store.updateBrand(viewer.id, brand.id, { status: "ready" });
  return { viewer, brandId: brand.id };
}

async function idle(viewer: Viewer, postId: string): Promise<PostView> {
  await background.stepsIdle();
  return store.postView(viewer.id, postId);
}
const write = (viewer: Viewer, postId: string, text: string, assetIds: string[] = []) => kely.sendMessage(viewer, postId, { text, assetIds, slide: 0 });
const cardOf = <K extends MessageCard["kind"]>(post: PostView, kind: K) => post.messages.findLast(message => message.card?.kind === kind) as (PostView["messages"][number] & { card: Extract<MessageCard, { kind: K }> }) | undefined;
const press = (viewer: Viewer, post: PostView, kind: MessageCard["kind"], value: string) => kely.sendMessage(viewer, post.id, { text: "Pressed", assetIds: [], slide: 0, press: { messageId: cardOf(post, kind)!.id, value } });

async function photoFor(viewer: Viewer, postId: string) {
  const bytes = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#b33" } }).jpeg().toBuffer();
  return store.createAsset(viewer.id, { postId, kind: "photo", contentType: "image/jpeg", bytes, meta: {} });
}

async function made(viewer: Viewer, brandId: string, idea = "We now send every client a weekly report") {
  const { post } = await posts.startPost(viewer, { brandId, platform: "linkedin", idea } as Parameters<typeof posts.startPost>[1]);
  await press(viewer, await idle(viewer, post.id), "brief", "make");
  return idle(viewer, post.id);
}

test("an idea becomes a post, a change, an undo and a version for the other network, within the free allowance", async () => {
  process.env.KELY_STUDIO_TRIAL = "true";
  try {
    const { viewer, brandId } = await owner();
    const { post } = await posts.startPost(viewer, { brandId, platform: "linkedin", idea: "We now send every client a weekly report" } as Parameters<typeof posts.startPost>[1]);
    assert.ok(post.thinking);
    const agreed = await idle(viewer, post.id);
    assert.deepEqual([agreed.status, agreed.thinking, agreed.messages.map(message => message.author)], ["draft", false, ["owner", "kely"]]);

    await press(viewer, agreed, "brief", "make");
    await press(viewer, agreed, "brief", "make");
    const ready = await idle(viewer, post.id);
    assert.deepEqual([ready.status, ready.canned, ready.messages.filter(message => message.card?.kind === "ready").length], ["ready", true, 1], JSON.stringify(ready.error));
    assert.ok(ready.finalText && !ready.finalText.includes("[NEEDS"));
    assert.ok(ready.slides);

    await write(viewer, post.id, "Make the caption shorter");
    const changed = await idle(viewer, post.id);
    assert.notEqual(changed.finalText, ready.finalText);
    await changes.undoChange(viewer, post.id);
    const undone = await idle(viewer, post.id);
    assert.equal(undone.finalText, ready.finalText);
    assert.equal(cardOf(undone, "change")!.card.undone, true);

    await write(viewer, post.id, "Now make it for Instagram");
    assert.match((await idle(viewer, post.id)).messages.at(-1)!.text, /free/iu);
    process.env.KELY_STUDIO_TRIAL = "false";
    const [first, second] = await Promise.all([1, 2].map(() => kely.startVersion(viewer, post.id, { platform: "instagram" })));
    assert.equal(first.post.id, second.post.id);
    const version = await idle(viewer, first.post.id);
    assert.deepEqual([version.status, version.platform, version.versionOf], ["ready", "instagram", post.id], JSON.stringify(version.error));
    assert.equal((await kely.startVersion(viewer, post.id, { platform: "instagram" })).post.id, version.id);
  } finally {
    process.env.KELY_STUDIO_TRIAL = "false";
  }
});

test("messages sent together are all taken up, and a change asked for while the post is made waits for it", async () => {
  const { viewer, brandId } = await owner();
  const { post } = await posts.startPost(viewer, { brandId, platform: "linkedin", idea: "We now send every client a weekly report", wait: true } as Parameters<typeof posts.startPost>[1]);
  assert.equal(post.thinking, false);
  await write(viewer, post.id, "We now send every client a weekly report");
  await Promise.all([write(viewer, post.id, "It takes one minute to read"), write(viewer, post.id, "Clients asked us for it often")]);
  const agreed = await idle(viewer, post.id);
  assert.equal(agreed.messages.filter(message => message.author === "owner").length, 3);
  assert.ok((await conversation.listMessages(viewer.id, post.id)).every(message => message.handled));

  await press(viewer, agreed, "brief", "make");
  while (!["generating", "rendering"].includes((await store.requirePost(viewer.id, post.id)).status)) await new Promise(resolve => setTimeout(resolve, 5));
  await write(viewer, post.id, "Make the caption shorter");
  const done = await idle(viewer, post.id);
  assert.equal(done.status, "ready");
  const order = done.messages.map(message => message.card?.kind);
  assert.ok(order.indexOf("change") > order.indexOf("ready"), String(order));
  assert.equal(done.messages.filter(message => message.card?.kind === "change").length, 1);
});

test("a change of the pictures is drawn beside the finished post and taken back with it", async () => {
  const { viewer, brandId } = await owner();
  const ready = await made(viewer, brandId);
  await write(viewer, ready.id, "Make the headline on slide 1 warmer");
  const changed = await idle(viewer, ready.id);
  assert.equal(changed.status, "ready");
  assert.ok(cardOf(changed, "change"), JSON.stringify(changed.messages.at(-1)));
  assert.notDeepEqual(changed.slides, ready.slides);
  await changes.undoChange(viewer, ready.id);
  assert.deepEqual((await store.postView(viewer.id, ready.id)).slides, ready.slides);
});

test("after a change Kely goes on in the language the owner asked for it in", async () => {
  const { viewer, brandId } = await owner();
  const ready = await made(viewer, brandId);
  const { readState } = await import("../../src/server/studio/assistant/state");
  const { change } = await import("../../src/server/studio/assistant/change");
  await change(await readState(viewer, ready.id), { part: "slides", slide: null, request: "A calmer picture", assetIds: [], examples: [], said: "Зроби спокійніше", reply: "Готово.", language: "uk" }, async store => { await store(); });
  await idle(viewer, ready.id);
  // The second half of the change, in the text, is kept for the next turn.
  await turn.startTurn(viewer, ready.id);
  await idle(viewer, ready.id);
  assert.equal((await conversation.listMessages(viewer.id, ready.id)).at(-1)?.context.language, "uk");
});

test("a photo without words is asked about, and the first words become the idea", async () => {
  const { viewer, brandId } = await owner();
  const { post } = await posts.startPost(viewer, { brandId, platform: "instagram", idea: PHOTO_ONLY_IDEA, wait: true } as Parameters<typeof posts.startPost>[1]);
  assert.equal(post.messages.length, 0);
  const photo = await photoFor(viewer, post.id);
  await write(viewer, post.id, "", [photo.id]);
  const asked = await idle(viewer, post.id);
  assert.deepEqual([asked.status, asked.messages.at(-1)!.card?.kind], ["draft", "options"]);
  await write(viewer, post.id, "Make the post");
  const still = await idle(viewer, post.id);
  assert.deepEqual([still.status, still.idea], ["draft", PHOTO_ONLY_IDEA]);
  await write(viewer, post.id, "Our new red cup is in the shop");
  const agreed = await idle(viewer, post.id);
  assert.equal(agreed.idea, "Our new red cup is in the shop");
  assert.deepEqual(cardOf(agreed, "brief")!.card.assetIds, [photo.id]);
});

test("the owner's price and the page's are both shown, and nothing is made before the owner has chosen", async () => {
  const { viewer, brandId } = await owner();
  const { post } = await posts.startPost(viewer, { brandId, platform: "instagram", idea: "Our haircut for men, a good moment to book", wait: true } as Parameters<typeof posts.startPost>[1]);
  await conversation.addSource(viewer.id, { brandId, postId: post.id, url: "https://example.com/prices", title: "Prices", opened: true, things: [{ kind: "price", claim: "Haircut 35 €", quote: "Haircut 35 €", quoted: true, starts: null, ends: null }] });
  await write(viewer, post.id, "Our haircut for men, a good moment to book");
  await idle(viewer, post.id);
  await write(viewer, post.id, "But it costs 40 € now");
  const open = await idle(viewer, post.id);
  assert.ok(cardOf(open, "conflict"));
  await assert.rejects(press(viewer, open, "brief", "make"), codeIs("choice_open"));
  await assert.rejects(press(viewer, open, "conflict", "neither"), codeIs("invalid_input"));
  await press(viewer, open, "conflict", "owner");
  const chosen = await idle(viewer, post.id);
  assert.equal(cardOf(chosen, "conflict")!.card.chosen, "owner");
  await press(viewer, chosen, "brief", "make");
  assert.equal((await idle(viewer, post.id)).status, "ready");
});

test("trying again after the drawing was cut off keeps the text, and the owner is told about the cut", async () => {
  const { viewer, brandId } = await owner();
  const ready = await made(viewer, brandId);
  await db.pool.query("UPDATE studio_post SET status='rendering', slides=NULL, run_id=$2, updated_at=now() - interval '1 day' WHERE id=$1", [ready.id, randomUUID()]);
  await store.failInterruptedPosts(viewer.id, ready.id);
  const cut = await store.postView(viewer.id, ready.id);
  assert.deepEqual([cut.status, cut.messages.at(-1)!.card?.kind], ["failed", "failed"]);
  await press(viewer, cut, "failed", "retry");
  const again = await idle(viewer, ready.id);
  assert.deepEqual([again.status, again.finalText], ["ready", ready.finalText]);

  await store.updatePost(viewer.id, ready.id, { status: "failed", slides: null, error: { step: "render", code: "owner_spend_cap_reached", message: "Refused." } });
  await write(viewer, ready.id, "Try again");
  const written = await idle(viewer, ready.id);
  assert.deepEqual([written.status, written.chosenVariantId], ["ready", ready.chosenVariantId]);
});

test("content agreed after the drawing failed is written anew instead of drawing the old text", async () => {
  const { viewer, brandId } = await owner();
  const ready = await made(viewer, brandId);
  await store.updatePost(viewer.id, ready.id, { status: "failed", slides: null, error: { step: "render", code: "step_failed", message: "Failed." } });
  await write(viewer, ready.id, "The report now has charts too");
  await press(viewer, await idle(viewer, ready.id), "brief", "make");
  const again = await idle(viewer, ready.id);
  assert.equal(again.status, "ready", JSON.stringify(again.error));
  assert.notEqual(again.chosenVariantId, ready.chosenVariantId);
});

test("a press that fails is told, and the message sent beside it is still answered", async () => {
  const { viewer, brandId } = await owner();
  const ready = await made(viewer, brandId);
  const brief = cardOf(ready, "brief")!;
  await conversation.addMessage(viewer.id, ready.id, { author: "owner", text: "Make the post", context: { press: { messageId: brief.id, value: "make" } } });
  await conversation.addMessage(viewer.id, ready.id, { author: "owner", text: "Make the caption shorter" });
  await turn.startTurn(viewer, ready.id);
  const done = await idle(viewer, ready.id);
  assert.ok(done.messages.some(message => message.text === "This post is finished already."));
  assert.notEqual(done.finalText, ready.finalText);
  assert.ok((await conversation.listMessages(viewer.id, ready.id)).every(message => message.handled));
});

test("a version whose photos cannot be stored leaves no empty post behind", async () => {
  const { viewer, brandId } = await owner();
  const { post } = await posts.startPost(viewer, { brandId, platform: "linkedin", idea: "Our new red cup is in the shop", wait: true } as Parameters<typeof posts.startPost>[1]);
  await write(viewer, post.id, "Our new red cup is in the shop", [(await photoFor(viewer, post.id)).id]);
  await press(viewer, await idle(viewer, post.id), "brief", "make");
  assert.equal((await idle(viewer, post.id)).status, "ready");
  process.env.KELY_STUDIO_OWNER_MAX_MB = "0.001";
  try {
    await assert.rejects(kely.startVersion(viewer, post.id, { platform: "instagram" }), codeIs("owner_storage_full"));
  } finally {
    delete process.env.KELY_STUDIO_OWNER_MAX_MB;
  }
  assert.equal((await store.listPosts(viewer.id)).length, 1);
  const version = await kely.startVersion(viewer, post.id, { platform: "instagram" });
  assert.equal((await idle(viewer, version.post.id)).status, "ready");
  assert.equal((await store.listAssets(viewer.id, { postId: version.post.id })).filter(asset => asset.kind === "photo").length, 1);
});

test("only the latest change can be taken back from its card", async () => {
  const { viewer, brandId } = await owner();
  const ready = await made(viewer, brandId);
  await write(viewer, ready.id, "Make the caption shorter");
  const older = cardOf(await idle(viewer, ready.id), "change")!.card.changeId;
  await write(viewer, ready.id, "Change the caption once more");
  const latest = await idle(viewer, ready.id);
  await assert.rejects(changes.undoChange(viewer, ready.id, older), codeIs("not_latest_change"));
  assert.equal((await store.postView(viewer.id, ready.id)).finalText, latest.finalText);
});

test("a price edited by hand on the picture is offered to the text under the post", async () => {
  const { viewer, brandId } = await owner();
  const ready = await made(viewer, brandId, "The men's haircut costs 40 € from today");
  assert.ok(ready.slides && "texts" in ready.slides && ready.slides.texts);
  const texts = ready.slides.texts.map(slide => slide.map(text => text.replaceAll("40", "45")));
  assert.notDeepEqual(texts, ready.slides.texts);
  await visual.renderSlides(viewer, ready.id, { texts });
  const edited = await idle(viewer, ready.id);
  assert.ok(cardOf(edited, "change"));
  await press(viewer, edited, "options", "update_caption");
  assert.notEqual((await idle(viewer, ready.id)).finalText, ready.finalText);
});

test("words changed on a picture go on into the version for another network", async () => {
  const { viewer, brandId } = await owner();
  const ready = await made(viewer, brandId);
  assert.ok(ready.slides && "texts" in ready.slides && ready.slides.texts);
  await visual.renderSlides(viewer, ready.id, { texts: ready.slides.texts.map((slide, index) => (index ? slide : ["Fridays have a report", ...slide.slice(1)])) });
  await idle(viewer, ready.id);
  const { post } = await kely.startVersion(viewer, ready.id, { platform: "instagram" });
  const version = await idle(viewer, post.id);
  assert.match(JSON.stringify(version.slides), /Changed wording: .*Fridays have a report/u, JSON.stringify(version.error));
});

test("a post from before the conversation goes on from the text it has", async () => {
  const { viewer, brandId } = await owner();
  const post = await store.createPost(viewer.id, { brandId, platform: "linkedin", job: "update", idea: "We now send every client a weekly report" });
  const [first] = await store.replaceVariants(viewer.id, post.id, [{
    angle: { id: "A1", idea: "Idea", hook: "Hook", ref_id: "I0", ref_quote: "Quote", takeaway: "Takeaway", missing: "", check: null, passed: true, kept: true, keep_note: "" },
    draft: { post: "Every client gets a weekly report.", used_refs: ["I0"], placeholders: [], voice_note: "" }, spans: [], text: "Every client gets a weekly report.", canned: true,
  }]);
  await store.updatePost(viewer.id, post.id, { status: "variants_ready" });
  await write(viewer, post.id, "Make the post");
  const done = await idle(viewer, post.id);
  assert.deepEqual([done.status, done.chosenVariantId, done.finalText], ["ready", first.id, first.text], JSON.stringify(done.error));
});
