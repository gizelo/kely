import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import sharp from "sharp";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let pages: typeof import("../../src/server/studio/brand/pages");
let net: typeof import("../../src/server/studio/brand/net");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false", KELY_STUDIO_SITE_RENDER: "false" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  pages = await import("../../src/server/studio/brand/pages");
  net = await import("../../src/server/studio/brand/net");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
  rmSync(assetRoot, { recursive: true, force: true });
});

const BOWL = "https://potter.example.com/bowl";

async function scopeFor(saved: Record<string, string | Buffer>) {
  const ownerId = randomUUID();
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [ownerId, "Pages test", `${ownerId}@studio.example.test`]);
  const brand = await store.createBrand(ownerId, { name: "Potter", website: "https://potter.example.com/", language: "en", examples: [] });
  const post = await store.createPost(ownerId, { brandId: brand.id, platform: "instagram", job: "launch", idea: "The blue bowl" });
  const fetcher = new net.SafeFetcher();
  fetcher.once = async url => {
    const found = saved[url.href];
    return { url, status: found ? 200 : 404, contentType: Buffer.isBuffer(found) ? "application/octet-stream" : "text/html", charset: "utf-8", location: null, bytes: Buffer.from(found ?? "gone") };
  };
  return { ownerId, brand, postId: post.id, fetcher };
}

const bowlPage = (offer: string) => `<html><head><title>Blue bowl</title><meta property="og:image" content="/i/blue-bowl.jpg"></head><body><h1>Blue bowl</h1><p>${"Thrown by hand. ".repeat(25)} ${offer}</p><img src="/i/red-vase.jpg" alt="Red vase"></body></html>`;

test("a page opened for a post is checked again, and a new price or a page that is gone is reported", async () => {
  const saved: Record<string, string> = { [BOWL]: bowlPage("The blue bowl costs 24 €.") };
  const scope = await scopeFor(saved);
  const { source } = await pages.openPage(scope, BOWL);
  assert.ok(source.opened && source.things.some(thing => thing.claim.includes("24 €")));
  assert.deepEqual((await pages.recheckPages(scope)).pages, []);

  saved[BOWL] = bowlPage("The blue bowl costs 29 €.");
  assert.match((await pages.recheckPages(scope, 0)).changed.join(" "), /29 €/u);
  delete saved[BOWL];
  assert.equal((await pages.recheckPages(scope, 0)).changed.length, 1);
});

test("an address inside the network is never opened", async () => {
  const scope = await scopeFor({ "http://127.0.0.1/admin": bowlPage("Secret 1 €") });
  const { source } = await pages.openPage(scope, "http://127.0.0.1/admin");
  assert.deepEqual([source.opened, source.things], [false, []]);
});

test("photos found for a post are stored once, however often they are looked for", async () => {
  const noise = (width: number, height: number, seed: number) => sharp(Buffer.from(Array.from({ length: 12 * 9 * 3 }, (_, i) => (i * 7919 * seed + i * i * seed) % 256)), { raw: { width: 12, height: 9, channels: 3 } }).resize(width, height, { fit: "fill" }).jpeg().toBuffer();
  const scope = await scopeFor({ [BOWL]: bowlPage("24 €"), "https://potter.example.com/i/blue-bowl.jpg": await noise(1200, 900, 3), "https://potter.example.com/i/red-vase.jpg": await noise(900, 900, 5) });
  const found = await pages.findPictures(scope, "Blue bowl", [BOWL]);
  assert.ok(found.length);
  assert.deepEqual((await pages.findPictures(scope, "Blue bowl", [BOWL])).map(asset => asset.id), found.map(asset => asset.id));
});
