import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const admin = new Pool({ connectionString: adminUrl, max: 1 });
const ORIGIN = "http://localhost:3130";

let db: typeof import("../../src/server/db");
let codes: typeof import("../../src/server/studio/access-code");
let route: typeof import("../../src/app/api/auth/[...all]/route");
let auth: typeof import("../../src/server/auth");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_LIVE: "false", KELY_STUDIO_CODES: "true" });
  db = await import("../../src/server/db");
  codes = await import("../../src/server/studio/access-code");
  route = await import("../../src/app/api/auth/[...all]/route");
  auth = await import("../../src/server/auth");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
});

function enter(code: string, ip: string) {
  return route.POST(new Request(`${ORIGIN}/api/auth/sign-in/code`, {
    method: "POST",
    headers: { host: "localhost:3130", origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ code }),
  }));
}

async function viewer(response: Response) {
  const cookie = response.headers.getSetCookie().map(line => line.split(";")[0]).join("; ");
  return (await auth.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user ?? null;
}

test("a code opens the same account on every device, another code another one, and a closed code signs its holder out", async () => {
  const anna = await codes.createAccessCode("Anna");
  const ben = await codes.createAccessCode("Ben");
  const laptop = await enter(anna.code, "203.0.113.1");
  assert.equal(laptop.status, 200);
  const first = await viewer(laptop);
  const second = await viewer(await enter(` ${anna.code.toLowerCase().replaceAll("-", " ")} `, "203.0.113.2"));
  assert.ok(first && second && first.id === second.id);
  assert.deepEqual([first.name, Boolean(first.isAnonymous)], ["Anna", false]);
  assert.notEqual((await viewer(await enter(ben.code, "203.0.113.3")))?.id, first.id);

  assert.equal(await codes.disableAccessCode(anna.id), true);
  assert.equal(await viewer(laptop), null);
  assert.equal((await enter(anna.code, "203.0.113.1")).status, 401);
});

test("an unknown code is refused, guessing is limited per client, and the flag closes codes", async () => {
  const wrong = await enter("KELY-22222-22222", "203.0.113.9");
  assert.deepEqual([wrong.status, (await wrong.json()).code], [401, "CODE_INVALID"]);
  assert.equal(wrong.headers.getSetCookie().length, 0);
  let limited = 0;
  // Two windows' worth, so a minute boundary in the middle cannot hide the limit.
  for (let index = 0; index < 21; index += 1) if ((await enter("KELY-22222-22222", "203.0.113.9")).status === 429) limited += 1;
  assert.ok(limited > 0);

  process.env.KELY_STUDIO_CODES = "false";
  try {
    assert.equal((await enter("KELY-22222-22222", "203.0.113.10")).status, 403);
  } finally {
    process.env.KELY_STUDIO_CODES = "true";
  }
});
