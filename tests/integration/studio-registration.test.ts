import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const admin = new Pool({ connectionString: adminUrl, max: 1 });
const origin = "http://localhost:3130";
let db: typeof import("../../src/server/db");
let route: typeof import("../../src/app/api/auth/[...all]/route");
let auth: typeof import("../../src/server/auth");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const env = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local", KELY_STUDIO_LIVE: "false",
    KELY_STUDIO_SIGNUP: "true", KELY_STUDIO_CODES: "false", KELY_STUDIO_GUEST: "true" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, env);
  db = await import("../../src/server/db");
  route = await import("../../src/app/api/auth/[...all]/route");
  auth = await import("../../src/server/auth");
});

after(async () => dropStudioTestDatabase(admin, database, db?.pool));

function post(path: string, cookie = "", body: object = {}, from = origin) {
  return route.POST(new Request(`${origin}/api/auth/${path}`, {
    method: "POST",
    headers: { host: "localhost:3130", origin: from, "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  }));
}

const cookieOf = (response: Response) => response.headers.getSetCookie().map(line => line.split(";")[0]).join("; ");
const viewer = (cookie: string) => auth.auth.api.getSession({ headers: new Headers({ cookie }) });
const credentials = () => ({ email: `${randomUUID()}@bakery.test`, password: randomBytes(15).toString("hex") });

test("guest registration preserves the post and owner, rotates the guest cookie and supports subsequent email sign-in", async () => {
  const guest = cookieOf(await post("sign-in/anonymous"));
  const ownerId = (await viewer(guest))!.user.id;
  const brand = randomUUID();
  const postId = randomUUID();
  await db.pool.query("INSERT INTO studio_brand (id,owner_id,name,language) VALUES ($1,$2,'Bakery','en')", [brand, ownerId]);
  await db.pool.query("INSERT INTO studio_post (id,owner_id,brand_id,platform,job,idea) VALUES ($1,$2,$3,'instagram','sales','Weekend pastries')", [postId, ownerId, brand]);
  const input = credentials();
  const response = await post("upgrade-guest", guest, { ...input, email: input.email.toUpperCase() });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  const saved = cookieOf(response);
  assert.equal(await viewer(guest), null);
  const registered = (await viewer(saved))!.user;
  assert.equal(registered.id, ownerId);
  assert.equal(registered.email, input.email);
  assert.equal(registered.isAnonymous, false);
  assert.equal((await post("upgrade-guest", saved, credentials())).status, 409);
  assert.equal((await post("sign-out", saved)).status, 200);
  assert.equal(await viewer(saved), null);
  const next = cookieOf(await post("sign-in/email", "", input));
  const owner = (await viewer(next))!.user;
  assert.equal(owner.id, ownerId);
  assert.equal((await db.pool.query("SELECT idea FROM studio_post WHERE owner_id=$1 AND id=$2", [owner.id, postId])).rows[0].idea, "Weekend pastries");
});

test("email collisions keep both accounts intact and simultaneous saves create one credential", async () => {
  const input = credentials();
  const first = cookieOf(await post("sign-up/email", "", { ...input, name: "Owner" }));
  const guest = cookieOf(await post("sign-in/anonymous"));
  const ownerId = (await viewer(guest))!.user.id;
  const collision = await post("upgrade-guest", guest, input);
  assert.equal(collision.status, 409);
  assert.equal((await collision.json()).code, "EMAIL_ALREADY_EXISTS");
  assert.notEqual((await viewer(first))!.user.id, ownerId);
  assert.equal((await viewer(guest))!.user.isAnonymous, true);
  assert.equal((await post("sign-in/email", guest, input)).status, 409);
  const left = await post("sign-in/email", guest, { ...input, leaveGuest: true });
  assert.equal((await viewer(cookieOf(left)))!.user.id, (await viewer(first))!.user.id);
  assert.equal((await post("sign-up/email", guest, { ...credentials(), name: "Buyer" })).status, 409);
  const saves = await Promise.all([post("upgrade-guest", guest, credentials()), post("upgrade-guest", guest, credentials())]);
  assert.equal(saves.filter(result => result.ok).length, 1);
  assert.equal((await db.pool.query("SELECT id FROM account WHERE user_id=$1", [ownerId])).rowCount, 1);
  assert.equal((await viewer(cookieOf(saves.find(result => result.ok)!)))!.user.id, ownerId);
});

test("registration requires a valid guest, a trusted origin, an eligible server and valid credentials", async () => {
  const input = credentials();
  assert.equal((await post("upgrade-guest", "", input)).status, 401);
  const guest = cookieOf(await post("sign-in/anonymous"));
  assert.equal((await post("upgrade-guest", guest, input, "https://other.example")).status, 403);
  assert.equal((await post("upgrade-guest", guest, { ...input, password: "tiny" })).status, 400);
  assert.equal((await post("upgrade-guest", guest, { ...input, ownerId: "untrusted" })).status, 400);
  assert.equal((await post("upgrade-guest", guest, { ...input, password: "a".repeat(9000) })).status, 413);
  for (const [key, value] of Object.entries({ KELY_STUDIO_GUEST: "false", KELY_STUDIO_CODES: "true", KELY_RUNTIME: "cloud", KELY_STUDIO_SIGNUP: "false" })) {
    const original = process.env[key];
    try {
      process.env[key] = value;
      assert.equal((await post("upgrade-guest", guest, input)).status, 403);
    } finally { process.env[key] = original; }
  }
  assert.equal((await viewer(guest))!.user.isAnonymous, true);
});
