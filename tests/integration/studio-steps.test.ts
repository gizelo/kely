import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { z } from "zod";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let background: typeof import("../../src/server/studio/background");
let openai: typeof import("../../src/server/studio/openai");
let api: typeof import("../../src/server/studio/api");
let postHandlers: typeof import("../../src/server/studio/post/handlers");
let auth: typeof import("../../src/server/auth");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false", KELY_STUDIO_SIGNUP: "true" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  background = await import("../../src/server/studio/background");
  openai = await import("../../src/server/studio/openai");
  api = await import("../../src/server/studio/api");
  postHandlers = await import("../../src/server/studio/post/handlers");
  auth = await import("../../src/server/auth");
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

async function postFor(owner: string) {
  const brand = await store.createBrand(owner, { name: "Run brand", website: "https://example.com/", language: "en", examples: [] });
  return store.createPost(owner, { brandId: brand.id, platform: "linkedin", job: "launch", idea: "Run idea" });
}

const variant = {
  angle: { id: "A1", idea: "Idea", hook: "Hook", ref_id: "F1", ref_quote: "Quote", takeaway: "Takeaway", missing: "", check: null, passed: true, kept: true, keep_note: "" },
  draft: { post: "Text", used_refs: ["F1"], placeholders: [], voice_note: "" },
  spans: [], text: "Text", canned: true,
};

const isStale = (error: { code?: string }) => error.code === "stale_run";

test("a generation taken over after the interrupted sweep can neither write its result nor mark the post failed", async () => {
  const owner = await user();
  const post = await postFor(owner);
  const first = background.newRunId();
  await store.updatePost(owner, post.id, { status: "generating", runId: first });
  await db.pool.query("UPDATE studio_post SET updated_at = now() - interval '11 minutes' WHERE id=$1", [post.id]);

  const swept = await store.postView(owner, post.id);
  assert.equal(swept.status, "failed");
  assert.deepEqual([swept.error?.step, swept.error?.code], ["generate", "interrupted"]);

  const second = background.newRunId();
  await store.updatePost(owner, post.id, { status: "generating", runId: second, error: null }, ["failed"]);

  await assert.rejects(store.touchPostRun(owner, post.id, first, "generating"), isStale);
  await assert.rejects(store.replaceVariants(owner, post.id, [variant], first), isStale);
  await assert.rejects(store.updatePost(owner, post.id, { status: "variants_ready" }, ["generating"], first), isStale);
  await background.runPostStepInBackground(owner, post.id, first, "generate", async () => { throw new Error("late failure of the first run"); });

  const during = await store.postView(owner, post.id);
  assert.equal(during.status, "generating");
  assert.equal(during.error, null);
  assert.equal(during.variants.length, 0);

  await store.replaceVariants(owner, post.id, [variant], second);
  await store.updatePost(owner, post.id, { status: "variants_ready" }, ["generating"], second);
  const done = await store.postView(owner, post.id);
  assert.equal(done.status, "variants_ready");
  assert.equal(done.variants.length, 1);
});

test("a model call inside a step that was taken over stops before it is dispatched", async () => {
  const owner = await user();
  const post = await postFor(owner);
  const run = background.newRunId();
  await store.updatePost(owner, post.id, { status: "generating", runId: run });
  await store.updatePost(owner, post.id, { status: "generating", runId: background.newRunId() });
  let asked = false;
  await background.runPostStepInBackground(owner, post.id, run, "generate", async () => {
    await openai.callModel({ step: "angles", model: "gpt-6.1-terra", effort: "low", maxOutputTokens: 10, messages: [], schema: z.object({}).strict(), ownerId: owner, postId: post.id, canned: () => { asked = true; return {}; } });
  });
  assert.equal(asked, false);
  assert.equal((await store.requirePost(owner, post.id)).status, "generating");
});

test("steps left running by a stopped process fail on the next start; steps of the running process do not", async () => {
  const owner = await user();
  const stopped = await postFor(owner);
  const running = await postFor(owner);
  await store.updatePost(owner, stopped.id, { status: "rendering", runId: background.newRunId() });
  await db.pool.query("UPDATE studio_post SET updated_at = now() - interval '1 minute' WHERE id=$1", [stopped.id]);
  const startedAt = new Date(Date.now() - 30_000);
  await store.updatePost(owner, running.id, { status: "generating", runId: background.newRunId() });

  await store.failStepsInterruptedBefore(startedAt);
  const failed = await store.requirePost(owner, stopped.id);
  assert.deepEqual([failed.status, failed.error?.step, failed.error?.code], ["failed", "render", "interrupted"]);
  assert.equal((await store.requirePost(owner, running.id)).status, "generating");
});

test("after a failed render the owner can edit the text or choose another variant; after a failed generation they cannot", async () => {
  const owner = await user();
  const viewer = { id: owner, name: "Studio test", email: `${owner}@studio.example.test` };
  const post = await postFor(owner);
  const [first, second] = await store.replaceVariants(owner, post.id, [variant, { ...variant, text: "Other text" }]);
  const renderFailed = { status: "failed" as const, error: { step: "render" as const, code: "slide_plan_invalid", message: "Shorten the post text." }, chosenVariantId: first.id, finalText: first.text };

  await store.updatePost(owner, post.id, renderFailed);
  const edited = (await postHandlers.updateFinalText(viewer, post.id, { text: "Shorter text" })).post;
  assert.deepEqual([edited.status, edited.finalText, edited.error], ["text_final", "Shorter text", null]);

  await store.updatePost(owner, post.id, renderFailed);
  const chosen = (await postHandlers.chooseVariant(viewer, post.id, { variantId: second.id })).post;
  assert.deepEqual([chosen.status, chosen.chosenVariantId, chosen.error], ["text_final", second.id, null]);

  await store.updatePost(owner, post.id, { ...renderFailed, error: { step: "generate", code: "step_failed", message: "Failed." } });
  await assert.rejects(postHandlers.updateFinalText(viewer, post.id, { text: "Shorter text" }), (error: { code?: string }) => error.code === "invalid_state");
});

test("a failed re-read of a ready brand returns it to ready with the reason", async () => {
  const owner = await user();
  const brand = await store.createBrand(owner, { name: "Kept brand", website: "https://example.com/", language: "en", examples: [] });
  const runId = background.newRunId();
  await store.updateBrand(owner, brand.id, { status: "analyzing", runId });
  await background.runBrandStepInBackground(owner, brand.id, runId, async () => { throw new Error("the site did not answer"); }, { keep: "ready" });
  const kept = await store.requireBrand(owner, brand.id);
  assert.deepEqual([kept.status, kept.error?.step], ["ready", "analyze"]);
});

test("a re-read of a brand still being checked that fails or stops returns it to the check", async () => {
  const owner = await user();
  const brand = await store.createBrand(owner, { name: "Checked brand", website: "https://example.com/", language: "en", examples: [] });
  const runId = background.newRunId();
  await store.updateBrand(owner, brand.id, { status: "analyzing", runId });
  await background.runBrandStepInBackground(owner, brand.id, runId, async () => { throw new Error("the site did not answer"); }, { keep: "review" });
  assert.deepEqual((({ status, error }) => [status, error?.step])(await store.requireBrand(owner, brand.id)), ["review", "analyze"]);

  await store.updateBrand(owner, brand.id, { status: "analyzing", runId: background.newRunId(), error: null, progress: background.startProgress("analyze", { counts: { was_review: 1 } }) });
  await db.pool.query("UPDATE studio_brand SET updated_at=now() - interval '1 hour' WHERE id=$1", [brand.id]);
  assert.deepEqual((({ status, error }) => [status, error?.code])(await store.brandView(owner, brand.id)), ["review", "interrupted"]);
});

// ---------- Model calls and spend ----------

async function withLiveCalls<T>(responses: (() => Promise<Response>)[], work: () => Promise<T>) {
  const saved = { fetch: globalThis.fetch, live: process.env.KELY_STUDIO_LIVE, key: process.env.OPENAI_API_KEY };
  const asked: string[] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    asked.push(JSON.parse(String(init?.body)).model);
    const next = responses.shift();
    assert.ok(next, "no more stubbed responses");
    return next();
  }) as typeof fetch;
  Object.assign(process.env, { KELY_STUDIO_LIVE: "true", OPENAI_API_KEY: "sk-test-not-a-real-key" });
  try {
    return { result: await work().then(value => ({ value }), error => ({ error })), asked };
  } finally {
    globalThis.fetch = saved.fetch;
    process.env.KELY_STUDIO_LIVE = saved.live;
    if (saved.key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = saved.key;
  }
}

async function spendRows(owner: string) {
  const { rows } = await db.pool.query<{ model: string; status: string; cost: string; worst: string }>(
    "SELECT model, status, cost_micros::text AS cost, worst_case_micros::text AS worst FROM studio_spend WHERE owner_id=$1 ORDER BY created_at, id",
    [owner],
  );
  return rows.map(row => ({ model: row.model, status: row.status, cost: Number(row.cost), worst: Number(row.worst) }));
}

const okBody = (output: unknown) => JSON.stringify({
  id: "resp_test", status: "completed",
  usage: { input_tokens: 100, output_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
  output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
});

function call(owner: string) {
  return openai.callModel({ step: "filter", model: "gpt-6-luna", fallback: "gpt-6.1-terra", effort: "low", maxOutputTokens: 100, messages: [{ role: "user", content: "Check." }], schema: z.object({ ok: z.boolean() }).strict(), ownerId: owner, canned: () => ({ ok: true }) });
}

test("a request error is booked at $0 and never moves to the fallback model", async () => {
  const owner = await user();
  const { result, asked } = await withLiveCalls([async () => new Response('{"error":{"type":"invalid_request_error"}}', { status: 400 })], () => call(owner));
  assert.equal((result as { error: { code: string } }).error.code, "model_http_error");
  assert.deepEqual(asked, ["gpt-6-luna"]);
  assert.deepEqual((await spendRows(owner)).map(row => [row.status, row.cost]), [["failed", 0]]);
});

test("no response keeps the worst case and is not repeated on the fallback model", async () => {
  const owner = await user();
  const { result, asked } = await withLiveCalls([async () => { throw new TypeError("fetch failed"); }], () => call(owner));
  assert.equal((result as { error: { code: string } }).error.code, "model_no_response");
  assert.deepEqual(asked, ["gpt-6-luna"]);
  const [row] = await spendRows(owner);
  assert.equal(row.status, "unknown");
  assert.equal(row.cost, row.worst);
});

test("a 200 without usage keeps the worst case; an unavailable model is settled at $0 and answered by the fallback", async () => {
  const owner = await user();
  const missingUsage = await withLiveCalls([async () => new Response(JSON.stringify({ id: "resp_x", status: "completed", output: [] }), { status: 200 })], () => call(owner));
  assert.equal((missingUsage.result as { error: { code: string } }).error.code, "model_invalid_output");
  const [unknown] = await spendRows(owner);
  assert.deepEqual([unknown.status, unknown.cost], ["unknown", unknown.worst]);

  const other = await user();
  const fallback = await withLiveCalls([
    async () => new Response('{"error":{"type":"server_error"}}', { status: 503 }),
    async () => new Response(okBody({ ok: true }), { status: 200 }),
  ], () => call(other));
  assert.deepEqual((fallback.result as { value: { output: unknown } }).value.output, { ok: true });
  assert.deepEqual(fallback.asked, ["gpt-6-luna", "gpt-6.1-terra"]);
  assert.deepEqual((await spendRows(other)).map(row => [row.model, row.status, row.cost > 0]), [["gpt-6-luna", "failed", false], ["gpt-6.1-terra", "settled", true]]);
});

// ---------- Router ----------

const ORIGIN = "http://localhost:3130";

async function sessionCookie() {
  const response = await auth.auth.api.signUpEmail({ body: { name: "Router test", email: `router-${randomUUID()}@kely.test`, password: randomBytes(12).toString("hex") }, asResponse: true });
  const cookie = response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  assert.ok(cookie.includes("session_token"), "sign-up returned no session cookie");
  return cookie;
}

function studioRequest(pathname: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const headers = { host: "localhost:3130", ...(init.method && init.method !== "GET" ? { origin: ORIGIN, "content-type": "application/json" } : {}), ...init.headers };
  const request = new Request(`${ORIGIN}/api/studio/${pathname}`, { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  return api.handleStudioApi(request, pathname.split("/"));
}

async function errorOf(response: Response) {
  return { status: response.status, code: ((await response.json()) as { error: { code: string } }).error.code };
}

test("the router refuses foreign hosts and origins and unsigned requests before doing anything", async () => {
  const cookie = await sessionCookie();
  assert.deepEqual(await errorOf(await studioRequest("brands", { headers: { host: "evil.example", cookie } })), { status: 403, code: "origin_denied" });
  assert.deepEqual(await errorOf(await studioRequest("brands", { method: "POST", headers: { origin: "https://evil.example", cookie }, body: {} })), { status: 403, code: "origin_denied" });
  assert.deepEqual(await errorOf(await studioRequest("brands")), { status: 401, code: "unauthenticated" });
  assert.equal((await studioRequest("brands", { headers: { cookie } })).status, 200);
});

test("a bad request is a 400 naming the fields; a stored row that no longer parses is a 500", async () => {
  const cookie = await sessionCookie();
  const refused = await studioRequest("brands", { method: "POST", headers: { cookie }, body: { name: "" } });
  assert.equal(refused.status, 400);
  const body = (await refused.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, "invalid_input");
  assert.match(body.error.message, /name/u);

  const created = await studioRequest("brands", { method: "POST", headers: { cookie }, body: { name: "Router brand", website: "https://example.com/", language: "en", examples: [] } });
  assert.equal(created.status, 200);
  const { brand } = (await created.json()) as { brand: { id: string } };
  await db.pool.query(`UPDATE studio_brand SET facts='[{"unexpected":true}]'::jsonb WHERE id=$1`, [brand.id]);
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args); };
  try {
    assert.deepEqual(await errorOf(await studioRequest(`brands/${brand.id}`, { headers: { cookie } })), { status: 500, code: "server_error" });
  } finally {
    console.error = original;
  }
  assert.equal(logged.length, 1);
});
