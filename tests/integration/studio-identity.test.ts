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
let kits: typeof import("../../src/server/studio/brand/kit");
let shared: typeof import("../../src/shared/studio");
let db: typeof import("../../src/server/db");

before(async () => {
  await admin.query(`CREATE DATABASE ${database}`);
  const environment = { ...process.env, KELY_DATABASE_URL: databaseUrl, KELY_RUNTIME: "local", KELY_PROVIDER_MODE: "fixture", KELY_LIVE_ENABLED: "false" };
  const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: environment, encoding: "utf8" });
  assert.equal(migrated.status, 0, migrated.stderr);
  Object.assign(process.env, environment, { KELY_STUDIO_ASSET_ROOT: assetRoot, KELY_STUDIO_LIVE: "false" });
  db = await import("../../src/server/db");
  store = await import("../../src/server/studio/store");
  analyze = await import("../../src/server/studio/brand/analyze");
  kits = await import("../../src/server/studio/brand/kit");
  shared = await import("../../src/shared/studio");
});

after(async () => {
  await dropStudioTestDatabase(admin, database, db?.pool);
  rmSync(assetRoot, { recursive: true, force: true });
});

async function owner() {
  const id = randomUUID();
  await db.pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$2,$3,false)', [id, "Identity test", `${id}@studio.example.test`]);
  return id;
}

const reading = (home: string, identity: SiteReading["identity"], text: string): SiteReading => ({
  home, pages: [{ url: home, title: identity.title, text, via: "static" }], probe: null, logos: [], images: [], identity, notes: [],
});

const GERMAN = [
  "Unsere Praxis in Heidelberg behandelt Familien seit dem Jahr 2015 mit viel Geduld.",
  "Für Angstpatienten nehmen wir uns beim ersten Termin eine ganze Stunde Zeit.",
  "Die professionelle Zahnreinigung erfolgt bei uns nach dem schonenden GBT-Protokoll.",
  "Termine vereinbaren Sie telefonisch oder bequem über das Formular auf unserer Website.",
].join(" ");

test("a re-read that finds too little leaves the name and language as they were", async () => {
  const ownerId = await owner();
  const website = "https://kaiten.example/";
  const brand = await store.createBrand(ownerId, shared.createBrandRequestSchema.parse({ name: "Кайтен", website, language: "ru" }));
  const kit = kits.buildKit({ name: "Кайтен", website, language: "ru", probe: null, logo: null });
  const brief = { audience: "Команды", positioning: [], voice: "Спокойно", phrases: [], avoid: [], constraints: [] };
  await store.updateBrand(ownerId, brand.id, { kit: { ...kit, origin: { ...kit.origin!, name: "site", language: "site" } }, brief, status: "analyzing" });

  const botCheck = reading(website, { lang: "en", siteName: "", title: "Just a moment...", logoAlt: "" }, "Checking your browser before accessing the site.");
  await assert.rejects(analyze.runAnalysis(ownerId, brand.id, { readSite: async () => botCheck }), { code: "site_too_thin" });
  const after = await store.requireBrand(ownerId, brand.id);
  assert.equal(after.name, "Кайтен");
  assert.equal(after.language, "ru");
  assert.equal(after.kit?.logo.wordmark, "Кайтен");
});

test("a name typed at creation survives the first reading of the site, which still sets the language", async () => {
  const ownerId = await owner();
  const website = "https://acme-dental.example/";
  const brand = await store.createBrand(ownerId, shared.createBrandRequestSchema.parse({ name: "Acme Dental", website }));
  await store.updateBrand(ownerId, brand.id, { status: "analyzing" });

  const site = reading(website, { lang: "de", siteName: "Acme Smiles", title: "Acme Smiles | Zahnarzt", logoAlt: "" }, GERMAN);
  await analyze.runAnalysis(ownerId, brand.id, { readSite: async () => site });
  const after = await store.requireBrand(ownerId, brand.id);
  assert.equal(after.status, "review");
  assert.equal(after.name, "Acme Dental");
  assert.equal(after.language, "de");
  assert.deepEqual([after.kit?.origin?.name, after.kit?.origin?.language], ["user", "site"]);
});

test("a reading on a full store finishes without the site's logo and says why", async () => {
  const ownerId = await owner();
  const website = "https://acme-full.example/";
  const brand = await store.createBrand(ownerId, shared.createBrandRequestSchema.parse({ name: "Acme Dental", website }));
  await store.updateBrand(ownerId, brand.id, { status: "analyzing" });
  const site = { ...reading(website, { lang: "de", siteName: "Acme", title: "Acme", logoAlt: "" }, GERMAN), logos: [{ kind: "svg" as const, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#123456"/></svg>' }] };
  process.env.KELY_STUDIO_TOTAL_MAX_MB = String(1 / 1024 / 1024);
  try {
    await analyze.runAnalysis(ownerId, brand.id, { readSite: async () => site });
  } finally {
    delete process.env.KELY_STUDIO_TOTAL_MAX_MB;
  }
  assert.equal((await store.requireBrand(ownerId, brand.id)).status, "review");
  assert.equal((await store.listAssets(ownerId, { brandId: brand.id })).length, 0);
  const analyzed = (await store.listEvents(ownerId, { brandId: brand.id })).find(event => event.type === "brand_analyzed");
  const notes = (analyzed?.payload.notes ?? []) as string[];
  assert.ok(notes.some(note => note.startsWith("Kely kept no new logo")), JSON.stringify(notes));
});
