import { randomUUID } from "node:crypto";
import { pool, transaction } from "../db";
import { AppError } from "../errors";
import type { OwnerSpend, SpendSummary } from "../../shared/studio";
import { studioLive, studioOwnerCapUsd, studioSpendCapUsd } from "./env";
import { microsToUsd, usdToMicros, type Usage } from "./pricing";

const SPEND_LOCK = 6381050;

export type SpendReservation = {
  ownerId: string | null;
  postId?: string | null;
  brandId?: string | null;
  step: string;
  model: string;
  worstCaseMicros: number;
};

async function totals(query: (sql: string, values?: unknown[]) => Promise<{ rows: { committed: string; pending: string }[] }>) {
  const { rows: [row] } = await query("SELECT coalesce(sum(cost_micros) FILTER (WHERE status<>'pending'),0)::text AS committed, coalesce(sum(worst_case_micros) FILTER (WHERE status='pending'),0)::text AS pending FROM studio_spend");
  return { committed: Number(row.committed), pending: Number(row.pending) };
}

/** Codes of the errors that stop a step because money ran out: the studio cap, one owner's cap, the provider balance. */
export const BUDGET_STOP_CODES = ["spend_cap_reached", "owner_spend_cap_reached", "provider_quota"] as const;
export const isBudgetStop = (error: unknown) => error instanceof AppError && (BUDGET_STOP_CODES as readonly string[]).includes(error.code);

const KEPT = "Nothing was charged, and your work so far is kept.";

type Query = (sql: string, values?: unknown[]) => Promise<{ rows: any[] }>;

async function assertRoom(input: Pick<SpendReservation, "ownerId" | "step" | "worstCaseMicros"> & { model?: string }, capUsd: number, ownerCapUsd: number | null, query: Query) {
  const { committed, pending } = await totals(query);
  if (committed + pending + input.worstCaseMicros > usdToMicros(capUsd)) {
    console.warn("Studio spend cap refused a call.", { step: input.step, model: input.model, committedUsd: microsToUsd(committed), pendingUsd: microsToUsd(pending), worstCaseUsd: microsToUsd(input.worstCaseMicros), capUsd });
    throw new AppError("spend_cap_reached", `Kely's beta budget is used up for now, so this step was not started. ${KEPT}`, 409);
  }
  if (ownerCapUsd === null || input.ownerId === null) return;
  const own = await ownerTotal(input.ownerId, query);
  if (own + input.worstCaseMicros > usdToMicros(ownerCapUsd)) {
    console.warn("Studio owner spend cap refused a call.", { ownerId: input.ownerId, step: input.step, model: input.model, ownerUsd: microsToUsd(own), worstCaseUsd: microsToUsd(input.worstCaseMicros), ownerCapUsd });
    throw new AppError("owner_spend_cap_reached", `You've used your share of Kely's beta budget, so this step was not started. ${KEPT}`, 409);
  }
}

/**
 * What has to be free before a post is begun: its text at its usual cost and the largest reservation after the text,
 * which is the picture plan or the design. Without it the text is paid for and the picture then refused.
 */
const POST_ROOM_USD = { painted: 0.5, designed: 0.8 };

/** Refuses a post that the caps would stop halfway. Reserves nothing; every call still makes its own reservation. */
export async function assertRoomForPost(ownerId: string, slides: keyof typeof POST_ROOM_USD, capUsd = studioSpendCapUsd(), ownerCapUsd = studioOwnerCapUsd()): Promise<void> {
  // A share too small for that room twice over is a trial share: half of it is asked for, or nobody could begin.
  const room = Math.min(POST_ROOM_USD[slides], (ownerCapUsd ?? Infinity) / 2);
  if (studioLive()) await assertRoom({ ownerId, step: "post", worstCaseMicros: usdToMicros(room) }, capUsd, ownerCapUsd, (sql, values) => pool.query(sql, values));
}

// The advisory lock serialises every check-then-insert, so parallel calls cannot jointly pass the cap on a stale total.
export async function reserveSpend(input: SpendReservation, capUsd = studioSpendCapUsd(), ownerCapUsd = studioOwnerCapUsd()): Promise<string> {
  if (!Number.isSafeInteger(input.worstCaseMicros) || input.worstCaseMicros < 0) throw new Error("Invalid worst-case cost.");
  return transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [SPEND_LOCK]);
    await assertRoom(input, capUsd, ownerCapUsd, (sql, values) => client.query(sql, values));
    const id = randomUUID();
    await client.query("INSERT INTO studio_spend(id,owner_id,post_id,brand_id,step,model,status,worst_case_micros) VALUES($1,$2,$3,$4,$5,$6,'pending',$7)", [id, input.ownerId, input.postId ?? null, input.brandId ?? null, input.step, input.model, input.worstCaseMicros]);
    return id;
  });
}

/** Settled cost plus the worst case of pending calls, for one owner. */
async function ownerTotal(ownerId: string, query: (sql: string, values?: unknown[]) => Promise<{ rows: { total: string }[] }>) {
  const { rows: [row] } = await query("SELECT coalesce(sum(CASE WHEN status='pending' THEN worst_case_micros ELSE cost_micros END),0)::text AS total FROM studio_spend WHERE owner_id=$1", [ownerId]);
  return Number(row.total);
}

export async function settleSpend(id: string, outcome: { usage: Usage; costMicros: number; httpStatus: number; responseId: string | null; note?: string }) {
  await pool.query(
    "UPDATE studio_spend SET status='settled',cost_micros=$2,input_tokens=$3,cached_tokens=$4,cache_write_tokens=$5,output_tokens=$6,reasoning_tokens=$7,http_status=$8,response_id=$9,note=$10,settled_at=now() WHERE id=$1 AND status='pending'",
    [id, outcome.costMicros, outcome.usage.input_tokens, outcome.usage.cached_tokens, outcome.usage.cache_write_tokens, outcome.usage.output_tokens, outcome.usage.reasoning_tokens, outcome.httpStatus, outcome.responseId?.slice(0, 200) ?? null, (outcome.note ?? "").slice(0, 2000)],
  );
}

export async function failSpend(id: string, outcome: { httpStatus: number | null; note: string }) {
  await pool.query("UPDATE studio_spend SET status='failed',cost_micros=0,http_status=$2,note=$3,settled_at=now() WHERE id=$1 AND status='pending'", [id, outcome.httpStatus, outcome.note.slice(0, 2000)]);
}

export async function markSpendUnknown(id: string, outcome: { httpStatus: number | null; responseId?: string | null; note: string }) {
  await pool.query("UPDATE studio_spend SET status='unknown',cost_micros=worst_case_micros,http_status=$2,response_id=$3,note=$4,settled_at=now() WHERE id=$1 AND status='pending'", [id, outcome.httpStatus, outcome.responseId?.slice(0, 200) ?? null, outcome.note.slice(0, 2000)]);
}

export async function ownerSpend(ownerId: string, capUsd = studioSpendCapUsd(), ownerCapUsd = studioOwnerCapUsd()): Promise<OwnerSpend> {
  const { live, ownerUsd, recent, remainingUsd } = await spendSummary(ownerId, capUsd);
  return { live, capUsd, ownerUsd, recent, capReached: remainingUsd <= 0 || (ownerCapUsd !== null && ownerUsd >= ownerCapUsd) };
}

/** Totals across every owner; never sent to a client. */
export async function spendSummary(ownerId: string, capUsd = studioSpendCapUsd()): Promise<SpendSummary> {
  const { committed, pending } = await totals((sql, values) => pool.query(sql, values));
  const own = await ownerTotal(ownerId, (sql, values) => pool.query(sql, values));
  const { rows } = await pool.query<{ step: string; model: string; status: SpendSummary["recent"][number]["status"]; cost: string; created_at: Date }>(
    "SELECT step,model,status,(CASE WHEN status='pending' THEN worst_case_micros ELSE cost_micros END)::text AS cost,created_at FROM studio_spend WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 50",
    [ownerId],
  );
  return {
    live: studioLive(),
    capUsd,
    committedUsd: microsToUsd(committed),
    pendingUsd: microsToUsd(pending),
    remainingUsd: capUsd - microsToUsd(committed + pending),
    ownerUsd: microsToUsd(own),
    recent: rows.map(row => ({ step: row.step, model: row.model, status: row.status, costUsd: microsToUsd(Number(row.cost)), createdAt: row.created_at.toISOString() })),
  };
}
