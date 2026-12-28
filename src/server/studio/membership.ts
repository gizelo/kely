import { pool } from "../db";
import { AppError } from "../errors";
import type { StudioUser } from "./background";
import { appendEvent } from "./store";

/** POST /api/studio/membership. Puts the account on the waitlist, once. A guest has no address to write to, so they register first. */
export async function requestMembership(user: StudioUser): Promise<{ requested: true }> {
  if (user.email.endsWith(".invalid")) throw new AppError("account_required", "Create a free account first, so there is an email to write to.", 409);
  const { rowCount } = await pool.query("SELECT 1 FROM studio_event WHERE owner_id=$1 AND type='membership_requested' LIMIT 1", [user.id]);
  if (!rowCount) await appendEvent(user.id, { type: "membership_requested" });
  return { requested: true };
}
