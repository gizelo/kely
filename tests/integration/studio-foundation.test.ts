import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let spend: typeof import("../../src/server/studio/spend");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  spend = await import("../../src/server/studio/spend");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
  rmSync(assetRoot, { recursive: true, force: true });
});

async function user() {
  const id = randomUUID();
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [id, "Studio test", `${id}@studio.example.test`]);
  return id;
}

async function rejectsNotFound(work: Promise<unknown>) {
  await assert.rejects(work, (error: { code?: string; status?: number }) => error.code === "not_found" && error.status === 404);
}

test("another owner's rows behave exactly like missing rows", async () => {
  const owner = await user();
  const stranger = await user();
  const brand = await store.createBrand(owner, { name: "Owned brand", website: "https://example.com/", language: "en", examples: [] });
  const post = await store.createPost(owner, { brandId: brand.id, platform: "linkedin", job: "launch", idea: "Owned idea" });
  const angle = { id: "A1", idea: "Idea", hook: "Hook", ref_id: "F1", ref_quote: "Quote", takeaway: "Takeaway", missing: "", check: null, passed: true, kept: true, keep_note: "" };
  const [variant] = await store.replaceVariants(owner, post.id, [{ angle, draft: { post: "Text", used_refs: ["F1"], placeholders: [], voice_note: "" }, spans: [], text: "Text", canned: true }]);
  const asset = await store.createAsset(owner, { postId: post.id, kind: "slide", contentType: "image/png", bytes: Buffer.from("png bytes") });
  await store.appendEvent(owner, { postId: post.id, type: "post_created" });
  const missing = randomUUID();

  for (const reader of [owner, stranger]) {
    const visible = reader === owner;
    assert.equal((await store.getBrand(reader, brand.id)) !== null, visible);
    assert.equal((await store.getPost(reader, post.id)) !== null, visible);
    assert.equal((await store.getVariant(reader, post.id, variant.id)) !== null, visible);
    assert.equal((await store.getAsset(reader, asset.id)) !== null, visible);
    assert.equal((await store.listBrands(reader)).length, visible ? 1 : 0);
    assert.equal((await store.listPosts(reader)).length, visible ? 1 : 0);
    assert.equal((await store.listVariants(reader, post.id)).length, visible ? 1 : 0);
    assert.equal((await store.listAssets(reader, { postId: post.id })).length, visible ? 1 : 0);
    assert.equal((await store.listEvents(reader, { postId: post.id })).length, visible ? 1 : 0);
  }
  assert.equal((await store.readAssetBytes(owner, asset.id)).bytes.toString(), "png bytes");

  for (const id of [brand.id, missing]) {
    await rejectsNotFound(store.updateBrand(stranger, id, { name: "Taken" }));
    await rejectsNotFound(store.updateBrand(stranger, id, { name: "Taken" }, ["draft"]));
    await rejectsNotFound(store.createPost(stranger, { brandId: id, platform: "linkedin", job: "launch", idea: "Taken" }));
    await rejectsNotFound(store.createAsset(stranger, { brandId: id, kind: "logo", contentType: "image/png", bytes: Buffer.from("x") }));
  }
  for (const id of [post.id, missing]) {
    await rejectsNotFound(store.updatePost(stranger, id, { status: "failed", error: { step: "generate", code: "taken", message: "Taken" } }));
    await rejectsNotFound(store.postView(stranger, id));
    await rejectsNotFound(store.replaceVariants(stranger, id, []));
    await rejectsNotFound(store.createAsset(stranger, { postId: id, kind: "slide", contentType: "image/png", bytes: Buffer.from("x") }));
  }
  await rejectsNotFound(store.readAssetBytes(stranger, asset.id));

  const untouched = await store.postView(owner, post.id);
  assert.equal(untouched.status, "draft");
  assert.equal(untouched.variants[0].text, "Text");
  assert.equal((await store.requireBrand(owner, brand.id)).name, "Owned brand");
});

test("the database store keeps asset bytes in Postgres while assets already on disk stay readable", async () => {
  const owner = await user();
  const brand = await store.createBrand(owner, { name: "Blob brand", website: "https://example.com/", language: "en", examples: [] });
  const onDisk = await store.createAsset(owner, { brandId: brand.id, kind: "logo", contentType: "image/png", bytes: Buffer.from("disk bytes") });
  process.env.KELY_STUDIO_ASSET_STORE = "db";
  try {
    const inDb = await store.createAsset(owner, { brandId: brand.id, kind: "logo", contentType: "image/png", bytes: Buffer.from("db bytes") });
    assert.equal(existsSync(path.join(assetRoot, `${inDb.id}.png`)), false);
    assert.equal((await store.readAssetBytes(owner, inDb.id)).bytes.toString(), "db bytes");
    assert.equal((await store.readAssetBytes(owner, onDisk.id)).bytes.toString(), "disk bytes");
    await rejectsNotFound(store.readAssetBytes(await user(), inDb.id));
  } finally {
    delete process.env.KELY_STUDIO_ASSET_STORE;
  }
});

async function withEnv(values: Record<string, string>, work: () => Promise<void>) {
  Object.assign(process.env, values);
  try { await work(); } finally { for (const name of Object.keys(values)) delete process.env[name]; }
}

test("an owner at the byte ceiling is refused with a plain message and nothing is stored", async () => {
  const owner = await user();
  const brand = await store.createBrand(owner, { name: "Full brand", website: "https://example.com/", language: "en", examples: [] });
  await withEnv({ KELY_STUDIO_OWNER_MAX_MB: String(12 / 1024 / 1024) }, async () => {
    await store.createAsset(owner, { brandId: brand.id, kind: "logo", contentType: "image/png", bytes: Buffer.from("8 bytes!") });
    await assert.rejects(store.createAsset(owner, { brandId: brand.id, kind: "logo", contentType: "image/png", bytes: Buffer.from("8 bytes!") }), (error: { code?: string }) => error.code === "owner_storage_full");
    assert.equal((await store.listAssets(owner, { brandId: brand.id })).length, 1);
  });
  const late = await user();
  const lateBrand = await store.createBrand(late, { name: "Slides brand", website: "https://example.com/", language: "en", examples: [] });
  await withEnv({ KELY_STUDIO_OWNER_MAX_MB: String(20 / 1024 / 1024) }, async () => {
    const slide = { brandId: lateBrand.id, kind: "logo" as const, contentType: "image/png" as const, bytes: Buffer.from("8 bytes!") };
    await assert.rejects(store.createAssets(late, [slide, slide, slide]), (error: { code?: string }) => error.code === "owner_storage_full");
    assert.equal((await store.listAssets(late, { brandId: lateBrand.id })).length, 0);
  });
});

test("when all owners together reach the total ceiling every new write is refused as the beta being full", async () => {
  const earlier = await user();
  const earlierBrand = await store.createBrand(earlier, { name: "Early brand", website: "https://example.com/", language: "en", examples: [] });
  await store.createAsset(earlier, { brandId: earlierBrand.id, kind: "logo", contentType: "image/png", bytes: Buffer.from("taken") });
  const { rows: [used] } = await db.pool.query<{ total: string }>("SELECT sum(size_bytes)::text AS total FROM studio_asset");
  const owner = await user();
  const brand = await store.createBrand(owner, { name: "Late brand", website: "https://example.com/", language: "en", examples: [] });
  await withEnv({ KELY_STUDIO_TOTAL_MAX_MB: String(Number(used.total) / 1024 / 1024) }, async () => {
    await assert.rejects(store.createAsset(owner, { brandId: brand.id, kind: "logo", contentType: "image/png", bytes: Buffer.from("x") }), (error: { code?: string; message?: string }) => error.code === "storage_full" && /beta has no room/u.test(error.message ?? ""));
  });
  assert.equal((await store.listAssets(owner, { brandId: brand.id })).length, 0);
});

async function spentMicros() {
  const { rows: [row] } = await db.pool.query<{ total: string }>("SELECT coalesce(sum(CASE WHEN status='pending' THEN worst_case_micros ELSE cost_micros END),0)::text AS total FROM studio_spend");
  return Number(row.total);
}

test("the spend guard refuses a call whose worst case would exceed the cap and records nothing", async () => {
  const owner = await user();
  const capUsd = (await spentMicros()) / 1e6 + 1;
  const before = await spentMicros();
  await assert.rejects(spend.reserveSpend({ ownerId: owner, step: "draft", model: "gpt-6.1-terra", worstCaseMicros: 1_000_001 }, capUsd), (error: { code?: string }) => error.code === "spend_cap_reached");
  assert.equal(await spentMicros(), before);
  await spend.reserveSpend({ ownerId: owner, step: "draft", model: "gpt-6.1-terra", worstCaseMicros: 1_000_000 }, capUsd);
});

test("parallel calls cannot jointly exceed the cap", async () => {
  const owner = await user();
  const base = await spentMicros();
  const capUsd = (base + 1_000_000) / 1e6;
  const attempts = await Promise.allSettled(Array.from({ length: 12 }, () => spend.reserveSpend({ ownerId: owner, step: "draft", model: "gpt-6.1-terra", worstCaseMicros: 300_000 }, capUsd)));
  assert.equal(attempts.filter(attempt => attempt.status === "fulfilled").length, 3);
  assert.ok((await spentMicros()) - base <= 1_000_000);
});

test("a call with an unknown outcome keeps its worst case, while a settled call books its real cost", async () => {
  const owner = await user();
  const base = await spentMicros();
  const capUsd = (base + 1_000_000) / 1e6;
  const unknown = await spend.reserveSpend({ ownerId: owner, step: "critique", model: "gpt-6.2-sol", worstCaseMicros: 600_000 }, capUsd);
  await spend.markSpendUnknown(unknown, { httpStatus: null, note: "no response" });
  assert.equal((await spend.spendSummary(owner, capUsd)).ownerUsd, 0.6);
  await assert.rejects(spend.reserveSpend({ ownerId: owner, step: "draft", model: "gpt-6.1-terra", worstCaseMicros: 500_000 }, capUsd), (error: { code?: string }) => error.code === "spend_cap_reached");

  const settled = await spend.reserveSpend({ ownerId: owner, step: "draft", model: "gpt-6.1-terra", worstCaseMicros: 400_000 }, capUsd);
  await spend.settleSpend(settled, { usage: { input_tokens: 1000, cached_tokens: 0, cache_write_tokens: 0, output_tokens: 100, reasoning_tokens: 0 }, costMicros: 1500, httpStatus: 200, responseId: "resp_test" });
  assert.equal((await spentMicros()) - base, 601_500);
  await assert.rejects(db.pool.query("UPDATE studio_spend SET cost_micros=0 WHERE id=$1", [unknown]));
});

test("deleting a business removes all of it, and gives back neither its spend nor its free allowance", async () => {
  const owner = await user();
  const fill = async (name: string) => {
    const brand = await store.createBrand(owner, { name, website: "", language: "en", examples: [] });
    const post = await store.createPost(owner, { brandId: brand.id, platform: "linkedin", job: "update", idea: "News" });
    const angle = { id: "A1", idea: "Idea", hook: "Hook", ref_id: "F1", ref_quote: "Quote", takeaway: "Takeaway", missing: "", check: null, passed: true, kept: true, keep_note: "" };
    const [variant] = await store.replaceVariants(owner, post.id, [{ angle, draft: { post: "Text", used_refs: ["F1"], placeholders: [], voice_note: "" }, spans: [], text: "Text", canned: true }]);
    await store.updatePost(owner, post.id, { chosenVariantId: variant.id });
    const version = await store.createVersion(owner, post, "instagram", client => client.query("INSERT INTO studio_message(id,owner_id,post_id,author,text) VALUES($1,$2,$3,'owner','Hello')", [randomUUID(), owner, post.id]));
    await db.pool.query("INSERT INTO studio_source(id,owner_id,brand_id,url,opened) VALUES($1,$2,$3,'https://example.com/',true)", [randomUUID(), owner, brand.id]);
    const photo = await store.createAsset(owner, { brandId: brand.id, kind: "photo", contentType: "image/png", bytes: Buffer.from("photo") });
    const slide = await store.createAsset(owner, { postId: version.post.id, kind: "slide", contentType: "image/png", bytes: Buffer.from("slide") });
    await store.appendEvent(owner, { postId: post.id, type: "post_changed", payload: { request: "Shorter", result: "Done", before: { finalText: "Text" }, after: { finalText: "T" } } });
    await spend.reserveSpend({ ownerId: owner, brandId: brand.id, postId: post.id, step: "analyze", model: "gpt-6.1-terra", worstCaseMicros: 1_000 }, 100, null);
    return { brand, assets: [photo, slide] };
  };
  const gone = await fill("Closed shop");
  const kept = await fill("Open shop");
  const files = (assets: { id: string }[]) => assets.map(asset => existsSync(path.join(assetRoot, `${asset.id}.png`)));

  await rejectsNotFound(store.deleteBrand(await user(), gone.brand.id));
  await store.deleteBrand(owner, gone.brand.id);

  const { rows: [left] } = await db.pool.query(
    `SELECT (SELECT count(*) FROM studio_brand WHERE owner_id=$1)::int AS brands, (SELECT count(*) FROM studio_post WHERE owner_id=$1)::int AS posts, (SELECT count(*) FROM studio_variant WHERE owner_id=$1)::int AS variants,
            (SELECT count(*) FROM studio_message WHERE owner_id=$1)::int AS messages, (SELECT count(*) FROM studio_source WHERE owner_id=$1)::int AS sources, (SELECT count(*) FROM studio_asset WHERE owner_id=$1)::int AS assets,
            (SELECT count(*) FROM studio_event WHERE owner_id=$1 AND type='post_changed')::int AS changes, (SELECT count(*) FROM studio_spend WHERE owner_id=$1)::int AS spend`, [owner]);
  assert.deepEqual(left, { brands: 1, posts: 2, variants: 1, messages: 1, sources: 1, assets: 2, changes: 1, spend: 2 });
  assert.deepEqual([files(gone.assets), files(kept.assets)], [[false, false], [true, true]]);
  await assert.rejects(db.pool.query("DELETE FROM studio_event WHERE owner_id=$1", [owner]), /append-only/u);

  await store.deleteBrand(owner, kept.brand.id);
  process.env.KELY_STUDIO_TRIAL = "true";
  try {
    assert.deepEqual(await store.trialLeft(owner), { postsLeft: 0, editsLeft: 0 });
  } finally {
    delete process.env.KELY_STUDIO_TRIAL;
  }
});

test("the business used last opens next, and an unfinished one only when no other is ready", async () => {
  const owner = await user();
  const make = async (name: string, ready: boolean) => {
    const brand = await store.createBrand(owner, { name, website: "", language: "en", examples: [] });
    return ready ? store.updateBrand(owner, brand.id, { status: "ready" }) : brand;
  };
  const first = await make("First", true);
  const second = await make("Second", true);
  const draft = await make("Draft", false);
  const current = async () => store.currentBrand(await store.listBrands(owner))?.id;
  assert.equal(await current(), second.id);
  await store.openBrand(owner, first.id);
  assert.equal(await current(), first.id);
  for (const brand of [first, second]) await store.deleteBrand(owner, brand.id);
  assert.equal(await current(), draft.id);
});
