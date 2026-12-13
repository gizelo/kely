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

let db: typeof import("../../src/server/db");
let store: typeof import("../../src/server/studio/store");
let spend: typeof import("../../src/server/studio/spend");
let retention: typeof import("../../src/server/studio/retention");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_LIVE: "false", KELY_STUDIO_ASSET_STORE: "db" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  spend = await import("../../src/server/studio/spend");
  retention = await import("../../src/server/studio/retention");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
});

const MB = 1024 * 1024;

/** An owner holding one 1 MB brand image and one spend row. */
async function owner(anonymous: boolean, session: "live" | "expired" | "none", age = "2 days") {
  const id = randomUUID();
  await db.pool.query(`INSERT INTO "user"(id,name,email,is_anonymous,created_at) VALUES($1,'Guest',$2,$3,now()-$4::interval)`, [id, `${id}@retention.example.test`, anonymous, age]);
  if (session !== "none") {
    await db.pool.query(`INSERT INTO session(id,user_id,token,expires_at) VALUES($1,$2,$3,now()+$4::interval)`, [randomUUID(), id, randomUUID(), session === "live" ? "3 days" : "-1 hour"]);
  }
  const brand = await store.createBrand(id, { name: "Retention brand", website: "", language: "en", examples: [] });
  await store.createAsset(id, { brandId: brand.id, kind: "image", contentType: "image/png", bytes: randomBytes(MB) });
  await spend.reserveSpend({ ownerId: id, brandId: brand.id, step: "analyze", model: "gpt-6.1-terra", worstCaseMicros: 1_000 }, 100, null);
  return id;
}

async function counts(ownerId: string) {
  const { rows: [row] } = await db.pool.query<{ assets: number; blobs: number; spend: number; brands: number }>(
    `SELECT (SELECT count(*) FROM studio_asset WHERE owner_id=$1)::integer AS assets, (SELECT count(*) FROM studio_asset_blob WHERE owner_id=$1)::integer AS blobs,
            (SELECT count(*) FROM studio_spend WHERE owner_id=$1)::integer AS spend, (SELECT count(*) FROM studio_brand WHERE owner_id=$1)::integer AS brands`, [ownerId]);
  return row;
}

test("unreachable guests lose their stored bytes; live guests, registered users and every spend row stay", async () => {
  const expired = await owner(true, "expired");
  const signedOut = await owner(true, "none");
  const live = await owner(true, "live");
  const registered = await owner(false, "expired");
  const fresh = await owner(true, "none", "1 hour");

  process.env.KELY_STUDIO_TOTAL_MAX_MB = "5.5";
  try {
    await assert.rejects(store.assertAssetRoom(live, 2 * MB), { code: "storage_full" });

    assert.deepEqual(await retention.pruneUnreachableGuests(), { accounts: 2, assets: 2, bytes: 2 * MB });
    for (const gone of [expired, signedOut]) assert.deepEqual(await counts(gone), { assets: 0, blobs: 0, spend: 1, brands: 1 });
    for (const kept of [live, registered, fresh]) assert.deepEqual(await counts(kept), { assets: 1, blobs: 1, spend: 1, brands: 1 });
    const { rows: [total] } = await db.pool.query<{ n: number }>("SELECT count(*)::integer AS n FROM studio_spend");
    assert.equal(total.n, 5);

    await store.assertAssetRoom(live, 2 * MB);
    assert.deepEqual(await retention.pruneUnreachableGuests(), { accounts: 0, assets: 0, bytes: 0 });
  } finally {
    delete process.env.KELY_STUDIO_TOTAL_MAX_MB;
  }
});
