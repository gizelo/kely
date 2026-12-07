import { createHash, randomUUID } from "node:crypto";
import { isIPv6 } from "node:net";
import { transaction } from "../db";
import { AppError } from "../errors";
import { forwardedClient } from "../rate-limit";

const GUEST_LOCK = 6381051;
export const GUESTS_PER_CLIENT_PER_HOUR = 5;
export const GUESTS_PER_HOUR = 60;

/** The client's address, hashed. An IPv6 address counts by its /64, since one host can rotate through the addresses of its prefix. */
export function guestClientKey(request: Request): string {
  // TEMP-DIAG: header shape behind the host's proxies, digests only.
  const short = (value: string) => createHash("sha256").update(value.trim().toLowerCase()).digest("hex").slice(0, 8);
  console.info("guest-diag", JSON.stringify({ xff: (request.headers.get("x-forwarded-for") ?? "").split(",").map(short), cf: short(request.headers.get("cf-connecting-ip") ?? "-"), tci: short(request.headers.get("true-client-ip") ?? "-"), real: short(request.headers.get("x-real-ip") ?? "-") }));
  const address = forwardedClient(request).toLowerCase().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/u, "");
  const identity = isIPv6(address) ? ipv6Prefix(address) : address;
  return `guest:${createHash("sha256").update(identity).digest("hex").slice(0, 32)}`;
}

function ipv6Prefix(address: string): string {
  const [head, tail = ""] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = address.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return `${groups.slice(0, 4).map(group => group.replace(/^0+(?=.)/u, "")).join(":")}::/64`;
}

/** Counts one guest account for `clientKey`, or refuses when that client or everyone together made too many in the last hour. */
export async function grantGuest(clientKey: string, limits = { perClient: GUESTS_PER_CLIENT_PER_HOUR, total: GUESTS_PER_HOUR }) {
  await transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [GUEST_LOCK]);
    const { rows: [counts] } = await client.query<{ own: number; total: number }>(
      "SELECT count(*) FILTER (WHERE client_key=$1)::integer AS own, count(*)::integer AS total FROM studio_guest_grant WHERE created_at>now()-interval '1 hour'",
      [clientKey],
    );
    if (counts.own >= limits.perClient || counts.total >= limits.total) {
      console.warn("Studio refused a guest account.", { own: counts.own, total: counts.total });
      throw new AppError("guest_rate_limited", "Too many new visitors right now. Try again in an hour.", 429);
    }
    await client.query("INSERT INTO studio_guest_grant(id,client_key) VALUES($1,$2)", [randomUUID(), clientKey]);
  });
}
