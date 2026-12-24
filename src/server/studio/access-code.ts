import { createHash, randomInt, randomUUID } from "node:crypto";
import { pool, transaction } from "../db";
import { microsToUsd } from "./pricing";

// No 0/O, 1/I/L: a code is read aloud and typed by hand. Ten characters give about 49 bits, and tries are rate-limited.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const LENGTH = 10;
const PREFIX = "KELY";

/** The ten characters that count, or null when the text cannot be a code. Case, spaces, dashes and the prefix are ignored. */
export function normaliseCode(value: string): string | null {
  const letters = value.toUpperCase().replace(/[^A-Z0-9]/gu, "");
  const code = letters.length === PREFIX.length + LENGTH && letters.startsWith(PREFIX) ? letters.slice(PREFIX.length) : letters;
  return code.length === LENGTH && [...code].every(letter => ALPHABET.includes(letter)) ? code : null;
}

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");

/** Makes an account and the code that opens it. The code is returned once and cannot be read back. */
export async function createAccessCode(name: string): Promise<{ id: string; code: string }> {
  const code = Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  const id = randomUUID();
  const userId = randomUUID();
  await transaction(async client => {
    await client.query('INSERT INTO "user"(id,name,email) VALUES($1,$2,$3)', [userId, name.trim().slice(0, 100) || "Guest", `${id}@code.kely.invalid`]);
    await client.query("INSERT INTO studio_access_code(id,code_hash,user_id) VALUES($1,$2,$3)", [id, hashOf(code), userId]);
  });
  return { id, code: `${PREFIX}-${code.slice(0, 5)}-${code.slice(5)}` };
}

/** The account a working code opens, or null for an unknown or disabled one. */
export async function redeemAccessCode(value: string): Promise<string | null> {
  const code = normaliseCode(value);
  if (!code) return null;
  const { rows: [row] } = await pool.query<{ user_id: string }>("UPDATE studio_access_code SET last_used_at=now() WHERE code_hash=$1 AND disabled_at IS NULL RETURNING user_id", [hashOf(code)]);
  return row?.user_id ?? null;
}

/** Closes a code and signs its holder out everywhere. The account's work stays. */
export async function disableAccessCode(id: string): Promise<boolean> {
  return transaction(async client => {
    const { rows: [row] } = await client.query<{ user_id: string }>("UPDATE studio_access_code SET disabled_at=now() WHERE id=$1 AND disabled_at IS NULL RETURNING user_id", [id]);
    if (row) await client.query("DELETE FROM session WHERE user_id=$1", [row.user_id]);
    return Boolean(row);
  });
}

export type AccessCodeRow = { id: string; name: string; posts: number; spentUsd: number; lastUsedAt: Date | null; disabled: boolean };

export async function listAccessCodes(): Promise<AccessCodeRow[]> {
  const { rows } = await pool.query<{ id: string; name: string; posts: number; spent: string; last_used_at: Date | null; disabled: boolean }>(
    `SELECT c.id, u.name, c.last_used_at, c.disabled_at IS NOT NULL AS disabled,
            (SELECT count(*)::integer FROM studio_post p WHERE p.owner_id=c.user_id) AS posts,
            (SELECT coalesce(sum(CASE WHEN s.status='pending' THEN s.worst_case_micros ELSE s.cost_micros END),0)::text FROM studio_spend s WHERE s.owner_id=c.user_id) AS spent
       FROM studio_access_code c JOIN "user" u ON u.id=c.user_id ORDER BY c.created_at`,
  );
  return rows.map(row => ({ id: row.id, name: row.name, posts: row.posts, spentUsd: microsToUsd(Number(row.spent)), lastUsedAt: row.last_used_at, disabled: row.disabled }));
}
