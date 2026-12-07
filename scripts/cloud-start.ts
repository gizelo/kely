import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { config, generationMode } from "../src/server/config";
import { CloudBudgetStore } from "../src/server/budget/cloud-store";
import { pool } from "../src/server/db";
import { assertSchemaReady } from "./lib/schema-ready";
import { reconcileInterruptedResearchRuns } from "../src/server/research-recovery";
import { startWorker } from "../src/server/worker";
import { reconcilePrivateStorage } from "../src/server/private-storage";

const children: ChildProcess[] = [];
let stopping = false;
let startupStage = "configuration";
let stopWorker: (() => Promise<void>) | undefined;
let stopPromise: Promise<void> | undefined;

function stop() {
  if (stopPromise) return stopPromise;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  const deadline = setTimeout(() => { for (const child of children) child.kill("SIGKILL"); }, 15_000);
  deadline.unref();
  stopPromise = (async () => {
    try { await stopWorker?.(); }
    finally { await pool.end(); }
  })();
  return stopPromise;
}

async function main() {
  if (!config.cloud) throw new Error("The hosted launcher requires cloud configuration.");
  process.on("SIGTERM", () => { void stop().catch(() => console.error("Kely cloud cleanup did not finish cleanly.")); });
  process.on("SIGINT", () => { void stop().catch(() => console.error("Kely cloud cleanup did not finish cleanly.")); });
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
  console.log("Kely cloud schema is ready.");
  startupStage = "private storage reconciliation";
  await reconcilePrivateStorage(pool);
  console.log("Kely private storage is ready.");
  if (generationMode() === "openai") {
    startupStage = "budget readiness";
    const budget = new CloudBudgetStore(pool, process.env.KELY_BUDGET_DESTINATION ?? "");
    await budget.reconcileInterruptedDispatch();
    await reconcileInterruptedResearchRuns(pool, budget);
    console.log("Kely cloud budget is ready.");
  }
  startupStage = "process launch";
  const worker = process.env.KELY_WORKER_ENABLED ?? "true";
  if (worker !== "true" && worker !== "false") throw new Error("KELY_WORKER_ENABLED must be true or false.");
  // Studio runs its steps inside the web process; only the September pipeline needs pg-boss, whose polling keeps Neon awake.
  if (worker === "true" && process.argv.includes("--checks-only")) throw new Error("The worker needs the full launcher.");
  if (worker === "true") stopWorker = await startWorker();
  else console.log("Kely September worker is off.");
  const port = Number(process.env.PORT ?? 10000);
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid web port.");
  console.log("Kely cloud startup checks are complete.");
  // The image's start command then execs Next.js directly, so no launcher process holds memory beside it.
  if (process.argv.includes("--checks-only")) return stop();
  const commands = [
    ["node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", String(port)],
  ];
  await Promise.all(commands.map(args => new Promise<void>(resolve => {
    const child = spawn(process.execPath, args, { stdio: "inherit", env: process.env });
    children.push(child);
    child.once("error", () => { process.exitCode = 1; stop(); resolve(); });
    child.once("exit", code => { if (!stopping) { process.exitCode = code || 1; stop(); } resolve(); });
  })));
  await stop();
}

main().catch(async error => {
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? ` (${error.code})`
    : "";
  const detail = error instanceof Error && /^Database migration (?:is missing|checksum differs): \d{3}_[a-z_]+\.sql\.$/.test(error.message)
    ? ` ${error.message}`
    : "";
  console.error(`Kely cloud startup stopped during ${startupStage}${code}.${detail} No credentials are logged.`);
  process.exitCode = 1;
  await stop().catch(() => console.error("Kely cloud cleanup did not finish cleanly."));
});
