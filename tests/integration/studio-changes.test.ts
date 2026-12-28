import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import sharp from "sharp";
import type { SlideDesign } from "../../src/shared/studio";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let posts: typeof import("../../src/server/studio/post/handlers");
let changes: typeof import("../../src/server/studio/post/changes");
let membership: typeof import("../../src/server/studio/membership");
let slides: typeof import("../../src/server/studio/visual/handlers");
let design: typeof import("../../src/server/studio/visual/design-run");
let background: typeof import("../../src/server/studio/background");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false", KELY_STUDIO_CODES: "false" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  posts = await import("../../src/server/studio/post/handlers");
  changes = await import("../../src/server/studio/post/changes");
  membership = await import("../../src/server/studio/membership");
  slides = await import("../../src/server/studio/visual/handlers");
  design = await import("../../src/server/studio/visual/design-run");
  background = await import("../../src/server/studio/background");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
  rmSync(assetRoot, { recursive: true, force: true });
});

type Viewer = { id: string; name: string; email: string };
const TEXT = "We now send a weekly report. It takes one minute to read. Clients asked for it. It comes on Fridays.";
const codeIs = (code: string) => (error: { code?: string }) => error.code === code;

async function owner(): Promise<Viewer> {
  const viewer = { id: randomUUID(), name: "Changes test", email: `${randomUUID()}@studio.example.test` };
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [viewer.id, viewer.name, viewer.email]);
  return viewer;
}

async function readyPost(viewer: Viewer, withPictures = true) {
  const brand = await store.createBrand(viewer.id, { name: "Changes brand", website: "https://example.com/", language: "en", examples: [] });
  await store.updateBrand(viewer.id, brand.id, { status: "ready" });
  const post = await store.createPost(viewer.id, { brandId: brand.id, platform: "linkedin", job: "launch", idea: "A weekly report" });
  const [first] = await store.replaceVariants(viewer.id, post.id, [{
    angle: { id: "A1", idea: "Idea", hook: "Hook", ref_id: "F1", ref_quote: "Quote", takeaway: "Takeaway", missing: "", check: null, passed: true, kept: true, keep_note: "" },
    draft: { post: "Text", used_refs: ["F1"], placeholders: [], voice_note: "" }, spans: [], text: TEXT, canned: false,
  }]);
  await store.updatePost(viewer.id, post.id, { status: "text_final", withPictures, chosenVariantId: first.id, finalText: first.text });
  await slides.renderSlides(viewer, post.id, {});
  await background.stepsIdle();
  return store.postView(viewer.id, post.id);
}

test("changes by request can be taken back one by one, and an edit by hand is never overwritten", async () => {
  const viewer = await owner();
  const start = await readyPost(viewer);
  assert.deepEqual([start.changes, start.canUndo, start.trial], [[], false, null]);

  const ask = (request: string) => changes.changePost(viewer, start.id, { request, slide: 0, assetIds: [] });
  const unclear = await ask("make it shorter");
  assert.deepEqual([unclear.ask, unclear.post.changes], ["target", []]);

  const caption = (await ask("mention Fridays first in the caption")).post;
  assert.ok(caption.finalText !== TEXT && caption.finalText?.includes("mention Fridays first"));
  assert.deepEqual(caption.slides?.assetIds, start.slides?.assetIds);

  await ask("a bigger title");
  await background.stepsIdle();
  const reworded = await store.postView(viewer.id, start.id);
  assert.notDeepEqual(reworded.slides?.assetIds, start.slides?.assetIds);
  assert.deepEqual(reworded.changes.map(change => change.request), ["mention Fridays first in the caption", "a bigger title"]);

  await assert.rejects(async () => changes.undoChange(await owner(), start.id), codeIs("not_found"));
  const first = (await changes.undoChange(viewer, start.id)).post;
  assert.deepEqual([first.slides?.assetIds, first.finalText, first.canUndo], [start.slides?.assetIds, caption.finalText, true]);

  await posts.updateFinalText(viewer, start.id, { text: "Written by hand." });
  await assert.rejects(changes.undoChange(viewer, start.id), codeIs("nothing_to_undo"));
  await posts.updateFinalText(viewer, start.id, { text: caption.finalText! });
  const second = (await changes.undoChange(viewer, start.id)).post;
  assert.deepEqual([second.finalText, second.canUndo, second.changes.map(change => change.undone)], [TEXT, false, [true, true]]);
});

test("a photo is used the way the message means it, and a request about both places is taken back as one", async () => {
  const viewer = await owner();
  // Without pictures of Kely's own the slides are designs, where a photo stands as it is.
  const post = await readyPost(viewer, false);
  const other = await readyPost(viewer);
  const cup = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#b33" } }).png().toBuffer();
  const bytes = await sharp({ create: { width: 900, height: 700, channels: 3, background: "#fff" } }).composite([{ input: cup, left: 300, top: 200 }]).jpeg().toBuffer();
  const photoFor = async (postId: string) => (await store.createAsset(viewer.id, { postId, kind: "photo", contentType: "image/jpeg", bytes, meta: { source: "upload", label: "Cup" } })).id;
  const send = async (request: string, assetIds: string[]) => {
    const answer = await changes.changePost(viewer, post.id, { request, slide: 0, assetIds });
    await background.stepsIdle();
    return { ask: answer.ask, view: await store.postView(viewer.id, post.id), slides: (await store.requirePost(viewer.id, post.id)).slides as SlideDesign };
  };
  const photo = await photoFor(post.id);
  await assert.rejects(photoFor(other.id).then(id => send("our new cup", [id])), codeIs("not_found"));

  const wordless = await send("", [photo]);
  assert.deepEqual([wordless.ask, wordless.view.changes], ["photo", []]);

  const placed = await send("our new cup, before and after", [photo, await photoFor(post.id)]);
  assert.equal(placed.slides.images.filter(image => placed.slides.slides[0].includes(`assets/${image.name}`)).length, 2);
  assert.match(placed.view.changes[0].result, /^I put your photos on slide 1\./u);

  const cut = await send("cut the cup out", [photo]);
  const made = cut.view.assets.find(asset => asset.meta.from === photo);
  assert.ok(made?.meta.cutout && cut.slides.images.some(image => image.assetId === made.id && cut.slides.slides[0].includes(image.name)));

  const example = await send("a style like this", [photo]);
  assert.deepEqual(example.slides.images, cut.slides.images);

  const both = await send("new prices from the menu", [photo]);
  assert.ok(both.view.finalText !== TEXT && both.view.changes.length === 5);
  const { post: back } = await changes.undoChange(viewer, post.id);
  assert.deepEqual([back.finalText, back.slides?.assetIds, back.canUndo], [TEXT, example.slides.assetIds, true]);
});

test("the free allowance is one post and two changes; the waitlist takes a registered account once", async () => {
  process.env.KELY_STUDIO_TRIAL = "true";
  try {
    const viewer = await owner();
    const post = await readyPost(viewer);
    assert.deepEqual(post.trial, { postsLeft: 0, editsLeft: 2 });
    await assert.rejects(posts.startPost(viewer, { brandId: post.brandId, idea: "One more" }), codeIs("trial_exhausted"));
    await changes.reviseCaption(viewer, post.id, { said: "first", request: "first" });
    await changes.reviseCaption(viewer, post.id, { said: "second", request: "second" });
    await assert.rejects(changes.reviseCaption(viewer, post.id, { said: "third", request: "third" }), codeIs("trial_exhausted"));
    await assert.rejects(design.reviseSlidesInWords(viewer, post.id, { request: "third" }), codeIs("trial_exhausted"));
    await assert.rejects(slides.renderSlides(viewer, post.id, { replan: true }), codeIs("trial_exhausted"));
    await assert.rejects(posts.generateVariants(viewer, post.id, {}), codeIs("trial_exhausted"));
    assert.equal((await changes.undoChange(viewer, post.id)).post.trial?.editsLeft, 0);

    await membership.requestMembership(viewer);
    await membership.requestMembership(viewer);
    const { rows } = await db.pool.query("SELECT 1 FROM studio_event WHERE owner_id=$1 AND type='membership_requested'", [viewer.id]);
    assert.equal(rows.length, 1);
    await assert.rejects(membership.requestMembership({ ...viewer, email: "someone@guest.kely.invalid" }), codeIs("account_required"));
  } finally {
    delete process.env.KELY_STUDIO_TRIAL;
  }
});

test("what the owner corrects about the business is kept for later posts, leaves this one alone and can be undone", async () => {
  const viewer = await owner();
  const start = await readyPost(viewer);
  const facts = async () => (await store.requireBrand(viewer.id, start.brandId)).facts.map(fact => fact.claim);

  const asked = await changes.changePost(viewer, start.id, { request: "Don't mention delivery", slide: 0, assetIds: [] });
  assert.equal(asked.ask, "scope");
  assert.deepEqual(await facts(), []);

  const { post } = await changes.changePost(viewer, start.id, { request: "We no longer deliver on Sundays", slide: 0, assetIds: [] });
  assert.equal((await facts()).length, 1);
  assert.match(post.changes.at(-1)!.result, /this one stays as it is/u);
  assert.deepEqual([post.finalText, post.slides?.assetIds], [start.finalText, start.slides?.assetIds]);
  assert.equal(post.canUndo, true);

  assert.equal((await changes.undoChange(viewer, start.id)).post.canUndo, false);
  assert.deepEqual(await facts(), []);

  await changes.changePost(viewer, start.id, { request: "We no longer deliver on Sundays", slide: 0, assetIds: [] });
  await store.updateBrand(viewer.id, start.brandId, { name: "Edited since" });
  assert.equal((await store.postView(viewer.id, start.id)).canUndo, false);
});
