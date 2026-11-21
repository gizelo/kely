import { createHash } from "node:crypto";
import { z } from "zod";
import { pool } from "../../db";
import { appendEvent } from "../store";
import { JUDGE_IDS } from "./config";
import type { Verdict } from "./judges";

// Judgments and human labels are studio_event rows, so they need no migration and inherit owner scoping.
export const EVENT = { judged: "eval_judged", label: "human_label", caseRun: "eval_case_run" } as const;

export const textHash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

export const judgedPayloadSchema = z.object({
  variantId: z.uuid(),
  textHash: z.string(),
  judge: z.enum(JUDGE_IDS),
  version: z.string(),
  model: z.string(),
  pass: z.boolean(),
  evidence: z.string(),
  evidenceFound: z.boolean(),
  reason: z.string(),
  canned: z.boolean(),
  costUsd: z.number(),
  runId: z.string(),
});
export type JudgedPayload = z.infer<typeof judgedPayloadSchema>;

export const labelPayloadSchema = z.object({
  variantId: z.uuid(),
  textHash: z.string(),
  publishable: z.boolean(),
  critique: z.string().min(1).max(300),
  cannedVariant: z.boolean(),
});
export type LabelPayload = z.infer<typeof labelPayloadSchema>;

export type Target = { ownerId: string; postId: string; variantId: string; text: string };

export async function recordVerdict(target: Target, verdict: Verdict, runId: string) {
  const payload: JudgedPayload = {
    variantId: target.variantId, textHash: textHash(target.text), judge: verdict.judge, version: verdict.version, model: verdict.model,
    pass: verdict.pass, evidence: verdict.evidence, evidenceFound: verdict.evidenceFound, reason: verdict.reason, canned: verdict.canned, costUsd: verdict.costUsd, runId,
  };
  await appendEvent(target.ownerId, { postId: target.postId, type: EVENT.judged, payload });
}

export async function recordLabel(target: Target & { canned: boolean }, publishable: boolean, critique: string) {
  const payload = labelPayloadSchema.parse({ variantId: target.variantId, textHash: textHash(target.text), publishable, critique: critique.replace(/\s+/gu, " ").trim(), cannedVariant: target.canned });
  await appendEvent(target.ownerId, { postId: target.postId, type: EVENT.label, payload });
}

// ---------- Read-only queries ----------

type VariantRow = { id: string; owner_id: string; post_id: string; text: string; position: number; canned: boolean; superseded: boolean };

export async function findVariant(variantId: string): Promise<VariantRow | null> {
  const { rows: [row] } = await pool.query<VariantRow>(
    "SELECT id,owner_id,post_id,text,position,canned,superseded_at IS NOT NULL AS superseded FROM studio_variant WHERE id=$1",
    [variantId],
  );
  return row ?? null;
}

export async function findPostOwner(postId: string): Promise<string | null> {
  const { rows: [row] } = await pool.query<{ owner_id: string }>("SELECT owner_id FROM studio_post WHERE id=$1", [postId]);
  return row?.owner_id ?? null;
}

/** A random live variant nobody has labelled yet, so labelling stays blind to position and order. */
export async function nextUnlabelled(ownerId: string | null): Promise<VariantRow | null> {
  const { rows: [row] } = await pool.query<VariantRow>(
    `SELECT v.id,v.owner_id,v.post_id,v.text,v.position,v.canned,false AS superseded FROM studio_variant v
     WHERE NOT v.canned AND ($1::text IS NULL OR v.owner_id=$1)
       AND NOT EXISTS (SELECT 1 FROM studio_event e WHERE e.type=$2 AND e.owner_id=v.owner_id AND e.payload->>'variantId'=v.id::text)
     ORDER BY random() LIMIT 1`,
    [ownerId, EVENT.label],
  );
  return row ?? null;
}

export type Stored<T> = { postId: string; createdAt: Date; payload: T };

async function events<T>(type: string, schema: z.ZodType<T>, ownerId: string | null): Promise<Stored<T>[]> {
  const { rows } = await pool.query<{ post_id: string; created_at: Date; payload: unknown }>(
    "SELECT post_id,created_at,payload FROM studio_event WHERE type=$1 AND ($2::text IS NULL OR owner_id=$2) ORDER BY created_at",
    [type, ownerId],
  );
  return rows.flatMap(row => {
    const parsed = schema.safeParse(row.payload);
    return parsed.success ? [{ postId: row.post_id, createdAt: row.created_at, payload: parsed.data }] : [];
  });
}

export const loadVerdicts = (ownerId: string | null) => events(EVENT.judged, judgedPayloadSchema, ownerId);
export const loadLabels = (ownerId: string | null) => events(EVENT.label, labelPayloadSchema, ownerId);
