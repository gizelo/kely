import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
import { Pool } from "pg";
import sharp from "sharp";
import type { PostView, SlideDesignView, SlidePoster } from "../../src/shared/studio";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let posts: typeof import("../../src/server/studio/post/handlers");
let changes: typeof import("../../src/server/studio/post/changes");
let slides: typeof import("../../src/server/studio/visual/handlers");
let design: typeof import("../../src/server/studio/visual/design-run");
let background: typeof import("../../src/server/studio/background");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  posts = await import("../../src/server/studio/post/handlers");
  changes = await import("../../src/server/studio/post/changes");
  slides = await import("../../src/server/studio/visual/handlers");
  design = await import("../../src/server/studio/visual/design-run");
  background = await import("../../src/server/studio/background");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
  rmSync(assetRoot, { recursive: true, force: true });
});

type Viewer = { id: string; name: string; email: string };

async function owner(): Promise<Viewer> {
  const id = randomUUID();
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [id, "Design test", `${id}@studio.example.test`]);
  return { id, name: "Design test", email: `${id}@studio.example.test` };
}

const variant = {
  angle: { id: "A1", idea: "Idea", hook: "Hook", ref_id: "F1", ref_quote: "Quote", takeaway: "Takeaway", missing: "", check: null, passed: true, kept: true, keep_note: "" },
  draft: { post: "Text", used_refs: ["F1"], placeholders: [], voice_note: "" },
  spans: [], text: "We now send a weekly report. It takes one minute to read. Clients asked for it. It comes on Fridays.", canned: false,
};

/** A post whose text is chosen, so the next step is its slides. Without pictures they are designed as HTML in every mode. */
async function chosenPost(viewer: Viewer, withPictures = false) {
  const brand = await store.createBrand(viewer.id, { name: "Design brand", website: "https://example.com/", language: "en", examples: [] });
  await store.updateBrand(viewer.id, brand.id, { status: "ready" });
  const post = await store.createPost(viewer.id, { brandId: brand.id, platform: "linkedin", job: "launch", idea: "A weekly report" });
  const [first] = await store.replaceVariants(viewer.id, post.id, [variant]);
  await store.updatePost(viewer.id, post.id, { status: "text_final", withPictures, chosenVariantId: first.id, finalText: first.text });
  return post.id;
}

async function settled(viewer: Viewer, postId: string): Promise<PostView & { slides: SlideDesignView }> {
  await background.stepsIdle();
  return (await store.postView(viewer.id, postId)) as PostView & { slides: SlideDesignView };
}

const codeIs = (code: string) => (error: { code?: string }) => error.code === code;

test("slides are designed, changed by hand and by request, and exported, and their markup never reaches the client", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer);
  await slides.renderSlides(viewer, postId, {});
  const drawn = await settled(viewer, postId);
  assert.equal(drawn.status, "ready");
  assert.equal(drawn.slides.assetIds.length, drawn.slides.texts.length);
  assert.ok(drawn.slides.texts[0][0].startsWith("[Canned]"));
  assert.deepEqual(drawn.slideChanges, { redesigns: 3, wordEdits: 10 });
  for (const leaked of [drawn, (await store.listPosts(viewer.id))[0]]) assert.doesNotMatch(JSON.stringify(leaked.slides), /<div|"css"|"images"/u);

  const texts = drawn.slides.texts.map(slide => [...slide]);
  texts[0][1] = "A headline typed by hand";
  await slides.renderSlides(viewer, postId, { texts });
  const edited = await settled(viewer, postId);
  assert.equal(edited.slides.texts[0][1], "A headline typed by hand");
  assert.notEqual(edited.slides.assetIds[0], drawn.slides.assetIds[0]);
  assert.deepEqual(edited.slideChanges, { redesigns: 3, wordEdits: 10 });
  assert.deepEqual([edited.messages.at(-1)?.card?.kind, edited.canUndo], ["change", true]);

  await assert.rejects(design.reviseSlidesInWords(await owner(), postId, { request: "Shorter" }), codeIs("not_found"));
  await design.reviseSlidesInWords(viewer, postId, { request: "make the headline shorter" });
  const reworded = await settled(viewer, postId);
  assert.ok(reworded.slides.texts[0].some(text => text.includes("make the headline shorter")));

  await design.reviseSlidesInWords(viewer, postId, { request: "Second only", slides: [1] });
  const scoped = await settled(viewer, postId);
  assert.deepEqual(scoped.slides.texts[0], reworded.slides.texts[0]);
  assert.ok(scoped.slides.texts[1].some(text => text.includes("Second only")));

  const zip = await slides.exportPost(viewer, postId, { format: "zip" });
  assert.equal(zip.contentType, "application/zip");
  const entries = unzipSync(zip.bytes);
  assert.equal(Buffer.from(entries["caption.txt"]).toString(), `${scoped.finalText}\n`);
  for (const [slide] of scoped.slides.assetIds.entries()) {
    const png = await slides.exportPost(viewer, postId, { format: "png", slide });
    assert.ok(png.bytes.equals(entries[`slide-${slide + 1}.png`]));
  }
  const pdf = await slides.exportPost(viewer, postId, { format: "pdf" });
  assert.equal(pdf.contentType, "application/pdf");
  assert.equal((await PDFDocument.load(pdf.bytes)).getPageCount(), scoped.slides.assetIds.length);
});

test("where changes are limited, text edits still save and keep the slides after the last one", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer);
  await slides.renderSlides(viewer, postId, {});
  const drawn = await settled(viewer, postId);
  for (const [type, times] of [["slide_design_used", 3], ["slide_words_used", 10]] as const) for (let used = 0; used < times; used += 1) await store.appendEvent(viewer.id, { postId, type });

  process.env.KELY_STUDIO_TRIAL = "true";
  try {
    await assert.rejects(design.reviseSlidesInWords(viewer, postId, { request: "Bigger" }), codeIs("word_edit_limit_reached"));
    const { post } = await posts.updateFinalText(viewer, postId, { text: "A corrected caption.", redraw: true });
    assert.deepEqual([post.status, post.finalText, post.slides?.assetIds], ["ready", "A corrected caption.", drawn.slides.assetIds]);
  } finally {
    delete process.env.KELY_STUDIO_TRIAL;
  }
});

test("painted slides: a real photo is offered, a hand edit changes one slide and can be undone, and only finished pictures are listed", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer, true);
  const brandId = (await store.requirePost(viewer.id, postId)).brandId;
  const logo = await store.createAsset(viewer.id, { brandId, kind: "logo", contentType: "image/svg+xml", bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><rect width="200" height="60" fill="#123"/></svg>'), meta: {} });
  const { FALLBACK_KIT } = await import("../../src/server/studio/visual/tokens");
  await store.updateBrand(viewer.id, brandId, { kit: { ...FALLBACK_KIT, handle: "", logo: { assetId: logo.id, wordmark: "Design brand", lightOnly: false } } });
  const webp = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#b33" } }).webp().toBuffer();
  const photo = await store.createAsset(viewer.id, { postId, kind: "photo", contentType: "image/webp", bytes: webp, meta: { label: "Cup" } });
  const poster = async () => (await store.requirePost(viewer.id, postId)).slides as SlidePoster;

  await slides.renderSlides(viewer, postId, {});
  const drawn = await settled(viewer, postId);
  const first = await poster();
  assert.deepEqual([drawn.status, drawn.canned, first.kind, first.slides.length], ["ready", true, "poster", 2]);
  assert.equal(first.slides[0].subject?.assetId, photo.id);
  assert.equal(new Set([...first.assetIds, ...first.paintingIds]).size, 4);
  const hidden = drawn.assets.filter(asset => asset.meta.hidden).map(asset => asset.id);
  assert.deepEqual(hidden.toSorted(), first.paintingIds.toSorted());

  const texts = drawn.slides.texts.map(slide => [...slide]);
  texts[0][0] = "Typed by hand";
  await slides.renderSlides(viewer, postId, { texts });
  const edited = await settled(viewer, postId);
  assert.equal(edited.slides.problem, undefined);
  assert.deepEqual(edited.slides.texts, texts);
  assert.notEqual(edited.slides.assetIds[0], first.assetIds[0]);
  assert.equal(edited.slides.assetIds[1], first.assetIds[1]);
  assert.equal(edited.messages.at(-1)?.card?.kind, "change");

  await design.reviseSlidesInWords(viewer, postId, { request: "Warmer light", slides: [1] });
  const warmer = await settled(viewer, postId);
  assert.equal(warmer.slides.problem, undefined);
  assert.equal(warmer.slides.assetIds[0], edited.slides.assetIds[0]);
  assert.notEqual(warmer.slides.assetIds[1], edited.slides.assetIds[1]);
  const entries = unzipSync((await slides.exportPost(viewer, postId, { format: "zip" })).bytes);
  assert.deepEqual(Object.keys(entries).toSorted(), ["caption.txt", "slide-1.png", "slide-2.png"]);
  assert.equal((await PDFDocument.load((await slides.exportPost(viewer, postId, { format: "pdf" })).bytes)).getPageCount(), 2);

  await changes.undoChange(viewer, postId);
  await changes.undoChange(viewer, postId);
  assert.deepEqual((await poster()).assetIds, first.assetIds);
});

test("no design starts while the text has gaps; completing the text starts it", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer);
  const saved = (await posts.updateFinalText(viewer, postId, { text: "We saved [NEEDS: how many hours] a week.", redraw: true })).post;
  assert.equal(saved.status, "text_final");
  await assert.rejects(slides.renderSlides(viewer, postId, {}), codeIs("gaps_left"));
  await posts.updateFinalText(viewer, postId, { text: "We saved six hours a week.", redraw: true });
  assert.equal((await settled(viewer, postId)).status, "ready");
});

test("a post made with the templates still opens, redraws from its plan and exports", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer);
  await store.updatePost(viewer.id, postId, { status: "ready", slides: { look: "editorial", slides: [{ archetype: "cover", slots: { headline: "Weekly reports" } }], assetIds: [] } });
  await slides.renderSlides(viewer, postId, { look: "block" });
  await background.stepsIdle();
  const post = await store.postView(viewer.id, postId);
  assert.equal(post.status, "ready");
  assert.ok(post.slides && "look" in post.slides && post.slides.look === "block" && post.slides.assetIds.length === 1);
  assert.equal((await slides.exportPost(viewer, postId, { format: "png" })).contentType, "image/png");
});

// ---------- Live calls against a stubbed provider ----------

function streamed(output: unknown) {
  const response = {
    id: "resp_stream", status: "completed",
    usage: { input_tokens: 4000, output_tokens: 2000, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
  };
  const events = [{ type: "response.output_text.delta", delta: "…" }, { type: "response.completed", response }];
  const bytes = Buffer.from(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""));
  // Cut inside the multi-byte character and inside an event, as a network would.
  const cut = bytes.indexOf(Buffer.from("…")) + 1;
  return new Response(new ReadableStream({ start(controller) { controller.enqueue(bytes.subarray(0, cut)); controller.enqueue(bytes.subarray(cut)); controller.close(); } }));
}

async function live(responses: ((body: string) => Response)[], work: () => Promise<unknown>) {
  const saved = { fetch: globalThis.fetch, key: process.env.OPENAI_API_KEY };
  const left = [...responses];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => { const next = left.shift(); assert.ok(next, "an unexpected paid call"); return next(String(init?.body)); }) as typeof fetch;
  Object.assign(process.env, { KELY_STUDIO_LIVE: "true", OPENAI_API_KEY: "sk-test-not-a-real-key" });
  try {
    await work();
    await background.stepsIdle();
  } finally {
    globalThis.fetch = saved.fetch;
    process.env.KELY_STUDIO_LIVE = "false";
    if (saved.key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = saved.key;
  }
  assert.equal(left.length, 0, "a paid call that was expected did not happen");
}

async function spendOf(viewer: Viewer) {
  const { rows } = await db.pool.query<{ step: string; status: string; cost: number }>("SELECT step, status, cost_micros::int AS cost FROM studio_spend WHERE owner_id=$1 ORDER BY created_at, id", [viewer.id]);
  return rows.map(row => [row.step, row.status, row.cost]);
}

const answer = (html: string) => streamed({ story: "s", css: "p{font-size:60px}", slides: [{ html }] });
const revision = (html: string) => streamed({ problems: ["p"], extra_css: "", replaced: [{ slide: 1, html }] });
const outage = () => new Response('{"error":{"type":"server_error"}}', { status: 503 });

test("a failed revision keeps the first slides, and both calls are booked", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer);
  await live([() => answer("<p>First</p>"), outage], () => slides.renderSlides(viewer, postId, {}));
  const post = await settled(viewer, postId);
  assert.deepEqual([post.status, post.slides.texts], ["ready", [["First"]]]);
  assert.deepEqual(await spendOf(viewer), [["slide_design", "settled", 4000 * 8 + 2000 * 40], ["slide_revision", "failed", 0]]);
});

test("a first render with errors waits for its revision; trying again pays for the revision only", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer);
  const broken = '<p style="margin-left:900px;white-space:nowrap">Runs far off the right side</p>';
  await live([() => answer(broken), outage], () => slides.renderSlides(viewer, postId, {}));
  assert.equal((await settled(viewer, postId)).status, "failed");
  await live([() => revision("<p>Fixed</p>")], () => slides.renderSlides(viewer, postId, {}));
  const post = await settled(viewer, postId);
  assert.deepEqual([post.status, post.slides.texts, post.slides.checks], ["ready", [["Fixed"]], [[]]]);
  assert.equal(post.slideChanges.redesigns, 3);
});

test("a stored design that cannot be drawn is given back, so the post can be designed again", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer);
  await store.appendEvent(viewer.id, { postId, type: "slide_design_used" });
  await store.updatePost(viewer.id, postId, { slides: { kind: "design", css: "", slides: ['<p>One</p></section><section class="slide">'], images: [], assetIds: [], todo: "draw" } });
  await slides.renderSlides(viewer, postId, {});
  const failed = await settled(viewer, postId);
  assert.deepEqual([failed.status, failed.error?.code, failed.slides], ["failed", "design_undrawable", null]);
  await slides.renderSlides(viewer, postId, {});
  const drawn = await settled(viewer, postId);
  assert.deepEqual([drawn.status, drawn.slideChanges.redesigns], ["ready", 3]);
});

test("a redesign that cannot be paid for leaves the slides on show and says why; a stream that breaks keeps its worst case", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer);
  await slides.renderSlides(viewer, postId, {});
  const drawn = await settled(viewer, postId);

  process.env.KELY_STUDIO_OWNER_CAP_USD = "0.01";
  await live([], () => slides.renderSlides(viewer, postId, { replan: true })).finally(() => { delete process.env.KELY_STUDIO_OWNER_CAP_USD; });
  const refused = await settled(viewer, postId);
  assert.deepEqual([refused.status, refused.slides.assetIds, refused.slides.problem?.code, refused.slideChanges.redesigns], ["ready", drawn.slides.assetIds, "owner_spend_cap_reached", 3]);

  await live([() => new Response('data: {"type":"response.created"}\n\n')], () => slides.renderSlides(viewer, postId, { replan: true }));
  const lost = await settled(viewer, postId);
  assert.deepEqual([lost.status, lost.slides.problem?.code, lost.slideChanges.redesigns], ["ready", "model_no_response", 3]);
  const { rows: [row] } = await db.pool.query("SELECT status, cost_micros=worst_case_micros AS kept FROM studio_spend WHERE owner_id=$1", [viewer.id]);
  assert.deepEqual(row, { status: "unknown", kept: true });
});

test("a painting is refused with its fault named, and after three wrong ones the slide is set in real type", async () => {
  const viewer = await owner();
  const postId = await chosenPost(viewer, true);
  const plan = (...texts: string[]) => streamed({ look: "Calm", props: [], slides: [{ change: "new", scene: "A desk", photo: "", keep: "nothing", lines: texts.map((text, index) => ({ role: index ? "support" : "headline", text })) }] });
  const png = await sharp({ create: { width: 1088, height: 1360, channels: 3, background: "#eee" } }).png().toBuffer();
  const prompts: string[] = [];
  const painted = (body: string) => { prompts.push(JSON.parse(body).prompt); return Response.json({ data: [{ b64_json: png.toString("base64") }], usage: { input_tokens: 100, output_tokens: 1000, input_tokens_details: { text_tokens: 100, image_tokens: 0 } } }); };
  const reads = (text: string) => () => Response.json({
    id: "resp_read", status: "completed", usage: { input_tokens: 100, output_tokens: 50, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ lines: [{ text, on: "poster", box: [10, 20, 90, 30], hard_to_read: false, misdrawn: false }], photo: [], person: false }) }] }],
  });
  const asked: string[] = [];
  process.env.KELY_STUDIO_IMAGES_LIVE = "true";
  try {
    await live([
      () => plan("A weekly report", "Saves 50% of your time"),
      body => { asked.push(body); return plan("A weekly report"); },
      painted, reads("A weekly repost"), painted, reads("A weekly repost"), painted, reads("A weekly repost"),
      () => answer("<p>Real type</p>"), () => revision("<p>Real type</p>"),
    ], () => slides.renderSlides(viewer, postId, {}));
  } finally {
    delete process.env.KELY_STUDIO_IMAGES_LIVE;
  }
  assert.match(asked[0], /Saves 50%/u);
  assert.doesNotMatch(prompts[0], /50%|refused/u);
  assert.match(prompts[1], /"A weekly report" was not drawn exactly like this/u);
  const post = await settled(viewer, postId);
  assert.deepEqual([post.status, post.slides.kind, post.slides.texts, post.slideChanges.redesigns], ["ready", "design", [["Real type"]], 3]);
});

test("a slide with a person is painted around the photo's own pixels, and a line that is hard to read is painted again", async () => {
  const { layPhoto } = await import("../../src/server/studio/visual/poster-pixels");
  const viewer = await owner();
  const postId = await chosenPost(viewer, true);
  const face = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#cdb"/><circle cx="300" cy="280" r="150" fill="#a65"/></svg>')).webp().toBuffer();
  const photo = await store.createAsset(viewer.id, { postId, kind: "photo", contentType: "image/webp", bytes: face, meta: { label: "Our stylist" } });
  const prompts: string[] = [];
  const blank = (await sharp({ create: { width: 1088, height: 1360, channels: 3, background: "#eee8e0" } }).png().toBuffer()).toString("base64");
  // A plain painting without words; the reader's answer supplies those.
  const painted = (body: string) => {
    prompts.push((JSON.parse(body) as { prompt: string }).prompt);
    return Response.json({ data: [{ b64_json: blank }], usage: { input_tokens: 100, output_tokens: 1000, input_tokens_details: { text_tokens: 100, image_tokens: 0 } } });
  };
  const reads = (hard_to_read: boolean) => () => Response.json({
    id: "resp_read", status: "completed", usage: { input_tokens: 100, output_tokens: 50, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ lines: [{ text: "A weekly report", on: "poster", box: [10, 20, 90, 30], hard_to_read, misdrawn: false }], photo: [], person: false }) }] }],
  });
  process.env.KELY_STUDIO_IMAGES_LIVE = "true";
  try {
    await live([
      () => streamed({ look: "Calm", props: [], slides: [{ change: "new", scene: "Linen", photo: "R1", keep: "person", lines: [{ role: "headline", text: "A weekly report" }] }] }),
      painted, reads(true), painted, reads(false),
    ], () => slides.renderSlides(viewer, postId, {}));
  } finally {
    delete process.env.KELY_STUDIO_IMAGES_LIVE;
  }
  assert.match(prompts[1], /"A weekly report" is hard to read/u);
  const post = await settled(viewer, postId);
  const poster = (await store.requirePost(viewer.id, postId)).slides as SlidePoster;
  assert.deepEqual([post.status, poster.kind, poster.slides[0].subject, poster.checks], ["ready", "poster", { assetId: photo.id, keep: "person" }, [[]]]);
  const { bytes } = await store.readAssetBytes(viewer.id, poster.assetIds[0]);
  const raw = (picture: Buffer) => sharp(picture).raw().toBuffer();
  assert.ok((await raw(bytes)).equals(await raw(await layPhoto(bytes, face))));
});
