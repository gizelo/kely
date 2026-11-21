import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";

// The phase-2 flow features in canned mode: inferred kind and remembered platform, the one-time question swap,
// rewriting a single version, recorded progress, and a text save that keeps the slides while they are redrawn.

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let posts: typeof import("../../src/server/studio/post/handlers");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local", KELY_PROVIDER_MODE: "fixture", KELY_LIVE_ENABLED: "false" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  posts = await import("../../src/server/studio/post/handlers");
});

after(async () => {
  await db?.pool.end();
  await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.end();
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
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const post = await store.postView(ownerId, postId);
    if (!["generating", "rendering"].includes(post.status)) return post;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error("the step did not finish");
}

async function answeredPost(viewer: { id: string; name: string; email: string }, brandId: string) {
  const { post } = await posts.startPost(viewer, { brandId, idea: "We added a weekly report for every client." });
  const { post: asked } = await posts.prepareQuestions(viewer, post.id, {});
  await posts.saveAnswers(viewer, post.id, { answers: asked.questions.map(question => ({ questionId: question.id, answer: `An answer to ${question.id}.` })) });
  return asked;
}

test("a post without a kind or platform takes the last post's platform and gets its kind, title and reasons with the questions", async () => {
  const { viewer, brandId } = await owner();
  await posts.startPost(viewer, { brandId, idea: "An earlier post for Instagram.", platform: "instagram", job: "case" });
  const { post } = await posts.startPost(viewer, { brandId, idea: "We added a weekly report for every client." });
  assert.equal(post.platform, "instagram");
  assert.equal(post.jobInferred, true);
  const { post: asked } = await posts.prepareQuestions(viewer, post.id, {});
  assert.ok(asked.title);
  assert.ok(asked.questions.every(question => question.why));
  const { post: corrected } = await posts.updatePostDetails(viewer, post.id, { job: "launch" });
  assert.deepEqual([corrected.job, corrected.jobInferred], ["launch", false]);
});

test("a required question is asked another way once, and its answer starts empty", async () => {
  const { viewer, brandId } = await owner();
  const asked = await answeredPost(viewer, brandId);
  const { post } = await posts.swapRequiredQuestion(viewer, asked.id, "Q2");
  const swapped = post.questions.find(question => question.id === "Q2")!;
  assert.equal(swapped.swappedFrom, asked.questions[1].question);
  assert.notEqual(swapped.question, asked.questions[1].question);
  assert.equal(post.answers.some(answer => answer.questionId === "Q2"), false);
  await assert.rejects(posts.swapRequiredQuestion(viewer, asked.id, "Q2"), (error: { code?: string }) => error.code === "swap_used");
  await assert.rejects(posts.generateVariants(viewer, asked.id, {}), (error: { code?: string }) => error.code === "answers_required");
});

test("writing one version again replaces only that version, at its place, and records progress while it runs", async () => {
  const { viewer, brandId } = await owner();
  const asked = await answeredPost(viewer, brandId);
  const { post: started } = await posts.generateVariants(viewer, asked.id, {});
  assert.equal(started.progress?.step, "generate");
  const first = await settled(viewer.id, asked.id);
  assert.equal(first.status, "variants_ready");
  assert.equal(first.progress, null);
  const target = first.variants[1];

  const { post: rewriting } = await posts.rewriteOneVariant(viewer, asked.id, target.id);
  assert.equal(rewriting.progress?.rewriting, target.id);
  const after = await settled(viewer.id, asked.id);
  assert.equal(after.status, "variants_ready");
  assert.equal(after.variants.length, first.variants.length);
  const replaced = after.variants.find(variant => variant.position === target.position)!;
  assert.notEqual(replaced.id, target.id);
  assert.deepEqual(after.variants.filter(variant => variant.position !== target.position).map(variant => variant.id), first.variants.filter(variant => variant.id !== target.id).map(variant => variant.id));
  const { rows: [old] } = await db.pool.query("SELECT superseded_at FROM studio_variant WHERE id=$1", [target.id]);
  assert.ok(old.superseded_at);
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
  assert.equal(post.progress?.step, "render");
  await settled(viewer.id, asked.id);
});
