import { createHash } from "node:crypto";
import { transaction } from "./db";
import { requireCondition } from "./errors";

function digest(value: string) { return createHash("sha256").update(value).digest("hex"); }

/** Keys hold a digest, never the email or address itself. */
export function accessRateKey(kind: string, identity: string) { return `${kind}:${digest(identity.trim().toLowerCase()).slice(0, 32)}`; }

/**
 * The client's address as the outermost trusted proxy saw it. Every proxy appends the address it received the request
 * from, so behind KELY_TRUSTED_PROXY_HOPS further proxies the client sits that many entries before the last one.
 * Entries to its left are client-supplied and never read.
 */
export function forwardedClient(request: Request): string {
  const hops = Number(process.env.KELY_TRUSTED_PROXY_HOPS ?? 0);
  const entries = request.headers.get("x-forwarded-for")?.split(",").map(entry => entry.trim()).filter(Boolean) ?? [];
  const forwarded = entries.at(-1 - (Number.isInteger(hops) && hops > 0 ? hops : 0));
  return (forwarded || request.headers.get("x-real-ip")?.trim() || "unknown-client").slice(0, 100);
}

export function clientRateKey(kind: string, request: Request) {
  return accessRateKey(`${kind}-client`, forwardedClient(request));
}

/** Counts requests per key in fixed one-minute windows; above `limit` the request is refused with 429. */
export async function enforceRateLimit(key: string, limit: number, now = Date.now()) {
  const window = Math.floor(now / 60_000);
  const count = await transaction(async client => {
    await client.query("DELETE FROM beta_rate_limit WHERE window_minute < $1", [window - 2]);
    const { rows: [row] } = await client.query<{ count: number }>("INSERT INTO beta_rate_limit(key,window_minute,count) VALUES($1,$2,1) ON CONFLICT(key,window_minute) DO UPDATE SET count=beta_rate_limit.count+1 RETURNING count", [key, window]);
    return row.count;
  });
  requireCondition(count <= limit, "rate_limited", "Please wait a minute before trying again.", 429);
}
