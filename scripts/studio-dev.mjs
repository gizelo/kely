import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.some((arg) => !["--live", "--images", "--guest", "--codes"].includes(arg))) throw new Error("Only --live, --images, --guest and --codes are supported.");
const live = args.includes("--live");
const guest = args.includes("--guest");
const codes = args.includes("--codes");
const images = args.includes("--images");
if (images && !live) throw new Error("--images needs --live: image calls are paid and only run beside live text calls.");

// Next does not overwrite variables that are already set, so these win over .env.local.
const environment = {
  ...process.env,
  KELY_RUNTIME: "local",
  KELY_DATABASE_URL: "postgresql://kely:kely_local_only@127.0.0.1:55432/kely",
  KELY_STUDIO_SIGNUP: codes ? "false" : "true",
  KELY_STUDIO_GUEST: guest ? "true" : "false",
  KELY_STUDIO_CODES: codes ? "true" : "false",
  KELY_STUDIO_TRIAL: guest ? "true" : "false",
  KELY_STUDIO_LIVE: live ? "true" : "false",
  KELY_STUDIO_IMAGES_LIVE: images ? "true" : "false",
  NEXT_TELEMETRY_DISABLED: "1",
  WATCHPACK_POLLING: "1000",
};

const next = spawn(process.execPath, [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "3130"], { stdio: "inherit", env: environment });

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  next.kill("SIGTERM");
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
next.on("exit", (code) => { process.exitCode = stopping ? 0 : code ?? 1; });
console.log(`Kely Studio: http://localhost:3130/studio (database kely, ${codes ? "personal codes on, sign-up off" : "sign-up on"}, guest access ${guest ? "ON: the landing's site field starts a guest account, with the free allowance" : "off"}, live model calls ${live ? "ON, spend capped by KELY_STUDIO_SPEND_CAP_USD (default $7)" : "OFF, canned output only"}, generated illustrations ${images ? "LIVE (about $0.035 each)" : "placeholders"}).`);
