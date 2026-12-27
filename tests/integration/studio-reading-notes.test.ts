import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import type { SiteReading } from "../../src/server/studio/brand/site";
import { dropStudioTestDatabase } from "./studio-teardown";

const adminUrl = process.env.KELY_STUDIO_TEST_ADMIN_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/postgres";
const database = `kely_studio_test_${randomBytes(4).toString("hex")}`;
const databaseUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const assetRoot = mkdtempSync(path.join(tmpdir(), "kely-studio-assets-"));
const admin = new Pool({ connectionString: adminUrl, max: 1 });

let store: typeof import("../../src/server/studio/store");
let analyze: typeof import("../../src/server/studio/brand/analyze");
let handlers: typeof import("../../src/server/studio/brand/handlers");
let shared: typeof import("../../src/shared/studio");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  analyze = await import("../../src/server/studio/brand/analyze");
  handlers = await import("../../src/server/studio/brand/handlers");
  shared = await import("../../src/shared/studio");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
  rmSync(assetRoot, { recursive: true, force: true });
});

const TEXT = [
  "Acme Dental in Heidelberg has treated families since 2015 with a great deal of patience.",
  "Anxious patients get a full hour with the dentist at their first appointment.",
  "Professional cleaning follows the gentle GBT protocol on every visit.",
  "Book by phone or through the form on our website at any time of day.",
].join(" ");

test("the owner sees the latest reading's notes in plain words, also after editing the brand", async () => {
  const user = { id: randomUUID(), name: "Notes test", email: "" };
  user.email = `${user.id}@studio.example.test`;
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [user.id, user.name, user.email]);
  const website = "https://acme-notes.example/";
  const brand = await store.createBrand(user.id, shared.createBrandRequestSchema.parse({ name: "Acme Dental", website }));
  assert.deepEqual((await store.brandView(user.id, brand.id)).readingNotes, []);

  await store.updateBrand(user.id, brand.id, { status: "analyzing" });
  const site: SiteReading = {
    home: website, pages: [{ url: website, title: "Acme Dental", text: TEXT, via: "static" }], probe: null, logos: [], images: [],
    identity: { lang: "en", siteName: "Acme Dental", title: "Acme Dental", companies: [] }, notes: ["Rendering /team/ failed.", "The site answered with HTTP 503."],
  };
  await analyze.runAnalysis(user.id, brand.id, { readSite: async () => site });

  const expected = ["Kely could not open some pages of your site; it read the rest."];
  assert.deepEqual((await store.brandView(user.id, brand.id)).readingNotes, expected);
  const edited = await handlers.updateBrandDetails(user, brand.id, { name: "Acme Smiles" });
  assert.deepEqual(edited.brand.readingNotes, expected);
});
