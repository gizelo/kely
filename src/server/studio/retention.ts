import { unlink } from "node:fs/promises";
import path from "node:path";
import { transaction } from "../db";
import { studioAssetRoot } from "./env";

const RETENTION_LOCK = 6381052;
const PRUNE_EVERY_MS = 60 * 60 * 1000;

export type PruneResult = { accounts: number; assets: number; bytes: number };

/**
 * Frees the stored asset bytes of guests nobody can reach any more: anonymous users older than a day with no unexpired
 * session (Better Auth pushes `expires_at` forward while a guest keeps visiting, and a guest has nothing else to sign
 * in with). Their brands, posts, variants, events and spend rows stay; the spend caps are sums over `studio_spend`.
 * Returns null when another process holds the run.
 */
export async function pruneUnreachableGuests(): Promise<PruneResult | null> {
  const outcome = await transaction(async client => {
    const { rows: [lock] } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_xact_lock($1) AS locked", [RETENTION_LOCK]);
    if (!lock.locked) return null;
    const { rows: owners } = await client.query<{ id: string }>(
      `SELECT u.id FROM "user" u
        WHERE u.is_anonymous AND u.created_at < now() - interval '1 day'
          AND NOT EXISTS (SELECT 1 FROM session s WHERE s.user_id = u.id AND s.expires_at > now())
          AND EXISTS (SELECT 1 FROM studio_asset a WHERE a.owner_id = u.id)`,
    );
    const ids = owners.map(owner => owner.id);
    if (ids.length === 0) return { result: { accounts: 0, assets: 0, bytes: 0 }, files: [] };
    const { rows: blobs } = await client.query<{ asset_id: string }>("DELETE FROM studio_asset_blob WHERE owner_id = ANY($1) RETURNING asset_id", [ids]);
    const { rows: assets } = await client.query<{ id: string; storage_key: string; size_bytes: string }>(
      "DELETE FROM studio_asset WHERE owner_id = ANY($1) RETURNING id, storage_key, size_bytes", [ids]);
    const inDb = new Set(blobs.map(blob => blob.asset_id));
    return {
      result: { accounts: ids.length, assets: assets.length, bytes: assets.reduce((sum, asset) => sum + Number(asset.size_bytes), 0) },
      files: assets.filter(asset => !inDb.has(asset.id)).map(asset => asset.storage_key),
    };
  });
  if (!outcome) return null;
  await removeFiles(outcome.files);
  return outcome.result;
}

async function removeFiles(keys: string[]) {
  if (keys.length === 0) return;
  const root = path.resolve(studioAssetRoot());
  let failed = 0;
  for (const key of keys) {
    if (path.basename(key) !== key) continue;
    await unlink(path.join(root, key)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") failed += 1; });
  }
  if (failed) console.warn("Studio could not remove some files of unreachable guests.", { failed });
}

/** Runs the prune and logs what it freed; never throws. */
export async function pruneUnreachableGuestsLogged(): Promise<void> {
  try {
    const result = await pruneUnreachableGuests();
    if (result?.accounts) console.info("Studio freed the stored bytes of unreachable guests.", result);
  } catch (error) {
    const failure = error as { name?: unknown; code?: unknown };
    console.error("Studio guest retention failed.", {
      name: typeof failure?.name === "string" ? failure.name : "UnknownError",
      code: typeof failure?.code === "string" ? failure.code : undefined,
    });
  }
}

let lastRun = 0;

/** Starts a prune in the background at most once an hour per process; the caller never waits for it. */
export function pruneUnreachableGuestsOccasionally(now = Date.now()): void {
  if (now - lastRun < PRUNE_EVERY_MS) return;
  lastRun = now;
  void pruneUnreachableGuestsLogged();
}
