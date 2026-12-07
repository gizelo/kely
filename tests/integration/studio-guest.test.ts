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
const ORIGIN = "http://localhost:3130";

let db: typeof import("../../src/server/db");
let spend: typeof import("../../src/server/studio/spend");
let guest: typeof import("../../src/server/studio/guest");
let route: typeof import("../../src/app/api/auth/[...all]/route");
let auth: typeof import("../../src/server/auth");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local", KELY_PROVIDER_MODE: "fixture", KELY_LIVE_ENABLED: "false" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_LIVE: "false", KELY_STUDIO_SIGNUP: "false" });
  db = await import("../../src/server/db");
  spend = await import("../../src/server/studio/spend");
  guest = await import("../../src/server/studio/guest");
  route = await import("../../src/app/api/auth/[...all]/route");
  auth = await import("../../src/server/auth");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
});

async function owner() {
  const id = randomUUID();
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [id, "Guest test", `${id}@studio.example.test`]);
  return id;
}

function startGuest(ip: string, cookie?: string) {
  return route.POST(new Request(`${ORIGIN}/api/auth/sign-in/anonymous`, {
    method: "POST",
    headers: { host: "localhost:3130", origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": ip, ...(cookie ? { cookie } : {}) },
    body: "{}",
  }));
}

const sessionCookie = (response: Response) => response.headers.getSetCookie().map(line => line.split(";")[0]).join("; ");

test("guest access: closed without the flag, a cookie-bound anonymous account with it, never minted over a session", async () => {
  delete process.env.KELY_STUDIO_GUEST;
  const closed = await startGuest("203.0.113.1");
  assert.equal(closed.status, 403);
  assert.equal((await closed.json()).code, "GUEST_CLOSED");

  process.env.KELY_STUDIO_GUEST = "true";
  try {
    const started = await startGuest("203.0.113.1");
    assert.equal(started.status, 200);
    const cookie = sessionCookie(started);
    const session = await auth.auth.api.getSession({ headers: new Headers({ cookie }) });
    assert.equal(session?.user.isAnonymous, true);

    const again = await startGuest("203.0.113.1", cookie);
    assert.deepEqual(await again.json(), { existing: true });
    const { rows: [count] } = await db.pool.query<{ n: number }>('SELECT count(*)::integer AS n FROM "user" WHERE is_anonymous');
    assert.equal(count.n, 1);

    const second = await startGuest("203.0.113.2");
    const other = await auth.auth.api.getSession({ headers: new Headers({ cookie: sessionCookie(second) }) });
    assert.ok(other && other.user.id !== session!.user.id);
  } finally {
    delete process.env.KELY_STUDIO_GUEST;
  }
});

test("guest creation is limited per client and in total per hour", async () => {
  const { rows: [earlier] } = await db.pool.query<{ n: number }>("SELECT count(*)::integer AS n FROM studio_guest_grant");
  const limits = { perClient: 2, total: earlier.n + 3 };
  const a = `client-a-${randomUUID()}`;
  await guest.grantGuest(a, limits);
  await guest.grantGuest(a, limits);
  await assert.rejects(guest.grantGuest(a, limits), { code: "guest_rate_limited" });
  await guest.grantGuest(`client-b-${randomUUID()}`, limits);
  await assert.rejects(guest.grantGuest(`client-c-${randomUUID()}`, limits), { code: "guest_rate_limited" });
});

test("an owner over the owner cap is refused while another owner still spends under the global cap", async () => {
  const [heavy, light] = [await owner(), await owner()];
  const call = (ownerId: string, worstCaseMicros: number) => ({ ownerId, step: "draft", model: "gpt-6.1-terra", worstCaseMicros });
  await spend.reserveSpend(call(heavy, 900_000), 100, 1);
  await assert.rejects(spend.reserveSpend(call(heavy, 200_000), 100, 1), (error: { code?: string; message?: string }) => error.code === "owner_spend_cap_reached" && /beta budget/u.test(error.message ?? ""));
  await spend.reserveSpend(call(light, 200_000), 100, 1);
  await spend.reserveSpend(call(heavy, 200_000), 100, null);
  assert.equal((await spend.ownerSpend(heavy, 100, 1)).capReached, true);
  assert.equal((await spend.ownerSpend(light, 100, 1)).capReached, false);
});
