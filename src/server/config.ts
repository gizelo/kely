import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runtimeSettings } from "./runtime-settings";

const settings = runtimeSettings(process.env);
export const config = {
  databaseUrl: process.env.KELY_DATABASE_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/kely",
  baseUrl: settings.baseUrl,
  cloud: settings.cloud,
  origins: settings.origins,
};

/** In the cloud the secret is KELY_AUTH_SECRET; locally one is generated once and kept under .local/runtime. */
export function localAuthSecret() {
  if (config.cloud) return process.env.KELY_AUTH_SECRET!;
  const root = path.resolve(".local/runtime");
  const filename = path.join(root, "auth-secret");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(filename, randomBytes(48).toString("base64url"), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return readFileSync(filename, "utf8");
}
