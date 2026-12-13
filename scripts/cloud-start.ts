import { spawnSync } from "node:child_process";
import { config } from "../src/server/config";
import { pool } from "../src/server/db";
import { pruneUnreachableGuestsLogged } from "../src/server/studio/retention";
import { assertSchemaReady } from "./lib/schema-ready";

// Startup checks for the cloud image; its start command then execs Next.js, so no launcher process stays in memory.
let startupStage = "configuration";

async function main() {
  if (!config.cloud) throw new Error("The cloud start requires KELY_RUNTIME=cloud.");
  const migrateOnStart = process.env.KELY_MIGRATE_ON_START ?? "false";
  if (migrateOnStart !== "true" && migrateOnStart !== "false") throw new Error("KELY_MIGRATE_ON_START must be true or false.");
  if (migrateOnStart === "true") {
    // For hosts without a pre-deploy command; migrate.ts applies pending files in one transaction under an advisory lock.
    startupStage = "migration";
    const migrated = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { stdio: "inherit", env: process.env });
    if (migrated.status !== 0) throw new Error("Database migration on start failed.");
  }
  startupStage = "schema readiness";
  await assertSchemaReady(pool);
  await pruneUnreachableGuestsLogged();
  const port = Number(process.env.PORT ?? 10000);
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid web port.");
  console.log("Kely cloud startup checks are complete.");
}

main().catch(error => {
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? ` (${error.code})`
    : "";
  const detail = error instanceof Error && /^Database migration (?:is missing|checksum differs): \d{3}_[a-z_]+\.sql\.$/.test(error.message)
    ? ` ${error.message}`
    : "";
  console.error(`Kely cloud startup stopped during ${startupStage}${code}.${detail} No credentials are logged.`);
  process.exitCode = 1;
}).finally(() => pool.end());
