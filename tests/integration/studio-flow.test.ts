import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { MAX_VERSIONS } from "../../src/shared/studio";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let posts: typeof import("../../src/server/studio/post/handlers");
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
  background = await import("../../src/server/studio/background");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
  rmSync(assetRoot, { recursive: true, force: true });
});

async function owner() {
  const id = randomUUID();
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [id, "Flow test", `${id}@studio.example.test`]);
  const viewer = { id, name: "Flow test", email: `${id}@studio.example.test` };
  const brand = await store.createBrand(id, { name: "Flow brand", website: "", language: "en", examples: [] });
  await store.updateBrand(id, brand.id, {
    status: "ready",
    facts: [{ id: "F1", claim: "Flow brand makes weekly client reports.", quote: "Flow brand makes weekly client reports.", url: "https://kely.invalid/supplied-by-owner", source: "user" }],
  });
  return { viewer, brandId: brand.id };
}

async function settled(ownerId: string, postId: string) {
  await background.stepsIdle();
  return store.postView(ownerId, postId);
}

async function answeredPost(viewer: { id: string; name: string; email: string }, brandId: string) {
  const { post } = await posts.startPost(viewer, { brandId, idea: "We added a weekly report for every client." });
  const { post: asked } = await posts.prepareQuestions(viewer, post.id, {});
  await posts.saveAnswers(viewer, post.id, { answers: asked.questions.map(question => ({ questionId: question.id, answer: `An answer to ${question.id}.` })) });
  return asked;
}

test("a post without a kind or platform takes the last post's platform and gets its kind, title and reasons with the questions", async () => {
  const { viewer, brandId } = await owner();
  await posts.startPost(viewer, { brandId, idea: "An earlier post for Instagram.", platform: "instagram", job: "case", withPictures: false });
  const { post } = await posts.startPost(viewer, { brandId, idea: "We added a weekly report for every client." });
  assert.equal(post.platform, "instagram");
  assert.equal(post.withPictures, true);
  assert.equal((await store.listPosts(viewer.id)).find(item => item.id !== post.id)?.withPictures, false);
  assert.equal(post.jobInferred, true);
  const { post: asked } = await posts.prepareQuestions(viewer, post.id, {});
  assert.ok(asked.title);
  assert.ok(asked.questions.every(question => question.why));
  const { post: corrected } = await posts.updatePostDetails(viewer, post.id, { job: "launch" });
  assert.deepEqual([corrected.job, corrected.jobInferred], ["launch", false]);
});

test("a question is asked another way once, and its answer starts empty", async () => {
  const { viewer, brandId } = await owner();
  const asked = await answeredPost(viewer, brandId);
  const { post } = await posts.swapRequiredQuestion(viewer, asked.id, "Q2");
  const swapped = post.questions.find(question => question.id === "Q2")!;
  assert.equal(swapped.swappedFrom, asked.questions[1].question);
  assert.notEqual(swapped.question, asked.questions[1].question);
  assert.equal(post.answers.some(answer => answer.questionId === "Q2"), false);
  await assert.rejects(posts.swapRequiredQuestion(viewer, asked.id, "Q2"), (error: { code?: string }) => error.code === "swap_used");
});

test("with every question skipped the post is written from the idea and the facts", async () => {
  const { viewer, brandId } = await owner();
  const { post } = await posts.startPost(viewer, { brandId, idea: "We added a weekly report for every client." });
  const { post: asked } = await posts.prepareQuestions(viewer, post.id, {});
  await posts.saveAnswers(viewer, post.id, { answers: asked.questions.map(question => ({ questionId: question.id, answer: "", skipped: true })) });
  await posts.generateVariants(viewer, post.id, {});
  const written = await settled(viewer.id, post.id);
  assert.equal(written.status, "variants_ready");
  assert.equal(written.variants[0].angle.ref_id, "I0");
});

test("another version is added on the next open direction beside the first, which stays; versions stop at the limit", async () => {
  const { viewer, brandId } = await owner();
  const asked = await answeredPost(viewer, brandId);
  await posts.generateVariants(viewer, asked.id, {});
  const first = await settled(viewer.id, asked.id);
  assert.deepEqual(first.variants.map(variant => variant.angle.id), ["A1"]);
  assert.deepEqual(first.angles.map(angle => [angle.id, angle.kept]), [["A1", true], ["A2", false], ["A3", false]]);

  for (let count = 2; count <= MAX_VERSIONS; count += 1) {
    const { post: running } = await posts.addVersion(viewer, asked.id);
    assert.equal(running.progress?.counts.version, count);
    const added = await settled(viewer.id, asked.id);
    assert.deepEqual([added.status, added.variants.length, added.variants[0].id], ["variants_ready", count, first.variants[0].id]);
  }
  // Two directions came with the first post; the fourth version had to find its own and named two more.
  const full = await settled(viewer.id, asked.id);
  assert.deepEqual(full.variants.map(variant => [variant.position, variant.angle.id]), [[0, "A1"], [1, "A2"], [2, "A3"], [3, "A4"], [4, "A5"]]);
  await assert.rejects(posts.addVersion(viewer, asked.id), (error: { code?: string }) => error.code === "version_limit_reached");
});

test("an extra version cut off by a restart returns the owner to the finished one; a changed answer drops the open directions", async () => {
  const { viewer, brandId } = await owner();
  const asked = await answeredPost(viewer, brandId);
  await posts.generateVariants(viewer, asked.id, {});
  const first = await settled(viewer.id, asked.id);
  await store.updatePost(viewer.id, asked.id, { status: "generating", runId: background.newRunId(), progress: background.startProgress("generate", { counts: { version: 2 } }) });
  await store.failStepsInterruptedBefore(new Date(Date.now() + 1000));
  const back = await store.postView(viewer.id, asked.id);
  assert.deepEqual([back.status, back.error?.code, back.variants[0].id], ["variants_ready", "interrupted", first.variants[0].id]);

  const { post: corrected } = await posts.saveAnswers(viewer, asked.id, { answers: [{ questionId: "Q1", answer: "A corrected answer." }] });
  assert.deepEqual(corrected.angles.map(angle => angle.id), ["A1"]);
});

test("saving text with redraw keeps the slides on screen while they are planned again", async () => {
  const { viewer, brandId } = await owner();
  const asked = await answeredPost(viewer, brandId);
  await posts.generateVariants(viewer, asked.id, {});
  const ready = await settled(viewer.id, asked.id);
  await posts.chooseVariant(viewer, asked.id, { variantId: ready.variants[0].id });
  const plan = { look: "editorial" as const, slides: [{ archetype: "cover" as const, slots: { headline: "Weekly reports" } }], assetIds: [randomUUID()] };
  await store.updatePost(viewer.id, asked.id, { slides: plan, status: "ready" });

  const { post } = await posts.updateFinalText(viewer, asked.id, { text: "A new text for the post.", redraw: true });
  assert.equal(post.status, "rendering");
  assert.equal(post.finalText, "A new text for the post.");
  assert.deepEqual(post.slides?.assetIds, plan.assetIds);
  // A failed redraw must not let the old plan be drawn again as if it matched the new text.
  assert.equal(post.slides?.stale, true);
  assert.equal(post.progress?.step, "render");
  await settled(viewer.id, asked.id);
});
