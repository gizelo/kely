import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PoolClient } from "pg";
import { pool, transaction } from "../db";
import { config } from "../config";
import { studioAssetRoot, studioAssetStore, studioOwnerBytesCap, studioTotalBytesCap, studioTrialEnabled } from "./env";
import { AppError } from "../errors";
import {
  angleSchema, answerSchema, assetMetaSchema, assetSchema, brandBriefSchema, brandExampleSchema, brandFactSchema, brandKitSchema, brandSchema,
  critiqueSpanSchema, draftSchema, eventSchema, languageSchema, postSchema, postSlidesSchema, questionSchema, stepErrorSchema, stepProgressSchema, variantSchema,
  isDesign, isPoster, POST_IN_PROGRESS, MAX_CAPTION_WORD_EDITS, MAX_SLIDE_REDESIGNS, MAX_SLIDE_WORD_EDITS, TRIAL_EDITS, TRIAL_POSTS,
  type Angle, type Answer, type Asset, type AssetContentType, type AssetKind, type AssetMeta, type Brand, type BrandBrief,
  type BrandExample, type BrandFact, type BrandKit, type BrandStatus, type BrandStyle, type BrandView, type CritiqueSpan, type Draft, type Language, type ListedPost, type Platform,
  type Post, type PostChange, type PostJob, type PostSlides, type PostSlidesView, type PostStatus, type PostView, type Question, type StepError, type StepProgress, type StudioEvent, type Trial, type Variant,
} from "../../shared/studio";
import { isThinking, listMessages, listSources, listVersions, TURN_LOST_AFTER_SECONDS } from "./conversation-store";
import { slideTexts } from "./visual/sanitize";

type Row = Record<string, unknown>;
type Queryable = Pick<PoolClient, "query">;

const iso = (value: unknown) => (value as Date).toISOString();
const notFound = () => new AppError("not_found", "That item does not exist.", 404);
const invalidState = (status: string) => new AppError("invalid_state", `This step is not available while the item is ${status.replaceAll("_", " ")}.`, 409);

/** A background step whose run was taken over (by a retry after the interrupted sweep) or ended; it must stop writing. */
export class StaleRun extends AppError {
  constructor() {
    super("stale_run", "A newer run of this step has taken over.", 409);
  }
}

const INTERRUPTED_AFTER_SECONDS = 600;

// ---------- Brands ----------

/** A row may hold a language that is no longer offered; such a brand reads as English and its stored value stays. */
const storedLanguage = languageSchema.catch("en");

function brandFromRow(row: Row): Brand {
  return brandSchema.parse({
    id: row.id, name: row.name, website: row.website, language: storedLanguage.parse(row.language), facts: row.facts, examples: row.examples,
    brief: row.brief, kit: row.kit, status: row.status, error: row.error, canned: row.canned, progress: row.progress ?? null,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  });
}

export type NewBrand = { name: string; website: string; language: Language; examples: BrandExample[] };

export async function createBrand(ownerId: string, input: NewBrand): Promise<Brand> {
  const examples = brandExampleSchema.array().parse(input.examples);
  const { rows: [row] } = await pool.query(
    "INSERT INTO studio_brand(id,owner_id,name,website,language,examples) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
    [randomUUID(), ownerId, input.name, input.website, input.language, JSON.stringify(examples)],
  );
  return brandFromRow(row);
}

/** The owner's brands, the one used last first. */
export async function listBrands(ownerId: string): Promise<Brand[]> {
  await failInterruptedBrands(ownerId);
  const { rows } = await pool.query("SELECT * FROM studio_brand WHERE owner_id=$1 ORDER BY opened_at DESC, created_at DESC", [ownerId]);
  return rows.map(brandFromRow);
}

/** Remembers the brand as the one used last. `updated_at` stays: it tells a live reading from a lost one. */
export async function openBrand(ownerId: string, brandId: string): Promise<void> {
  await pool.query("UPDATE studio_brand SET opened_at=now() WHERE id=$1 AND owner_id=$2", [brandId, ownerId]);
}

/** The brand the interface opens: the ready one used last, or any while none is ready. `brands` as `listBrands` gives them. */
export const currentBrand = (brands: Brand[]): Brand | undefined => brands.find(brand => brand.status === "ready") ?? brands[0];

export async function getBrand(ownerId: string, brandId: string): Promise<Brand | null> {
  const { rows: [row] } = await pool.query("SELECT * FROM studio_brand WHERE id=$1 AND owner_id=$2", [brandId, ownerId]);
  return row ? brandFromRow(row) : null;
}

export async function requireBrand(ownerId: string, brandId: string): Promise<Brand> {
  const brand = await getBrand(ownerId, brandId);
  if (!brand) throw notFound();
  return brand;
}

export type BrandPatch = Partial<{
  name: string; website: string; language: Language; facts: BrandFact[]; examples: BrandExample[];
  brief: BrandBrief | null; kit: BrandKit | null; status: BrandStatus; error: StepError | null; canned: boolean; runId: string; progress: StepProgress | null;
}>;

const brandColumns = {
  name: (value: unknown) => value,
  website: (value: unknown) => value,
  language: (value: unknown) => value,
  facts: (value: unknown) => JSON.stringify(brandFactSchema.array().parse(value)),
  examples: (value: unknown) => JSON.stringify(brandExampleSchema.array().parse(value)),
  brief: (value: unknown) => (value === null ? null : JSON.stringify(brandBriefSchema.parse(value))),
  kit: (value: unknown) => (value === null ? null : JSON.stringify(brandKitSchema.parse(value))),
  status: (value: unknown) => value,
  error: (value: unknown) => (value === null ? null : JSON.stringify(stepErrorSchema.parse(value))),
  canned: (value: unknown) => value,
  runId: (value: unknown) => value,
  progress: (value: unknown) => (value === null ? null : JSON.stringify(stepProgressSchema.parse(value))),
} as const;
const runColumn = { runId: "run_id" };

function assignments(patch: Record<string, unknown>, columns: Record<string, (value: unknown) => unknown>, rename: Record<string, string> = {}) {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const encode = columns[key];
    if (!encode) throw new Error(`Unknown studio column ${key}.`);
    values.push(encode(value));
    sets.push(`${rename[key] ?? key}=$${values.length + 2}`);
  }
  return { sets, values };
}

function guards(values: unknown[], from?: readonly string[], runId?: string) {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (from) { params.push(from); clauses.push(`status = ANY($${values.length + 2 + params.length}::text[])`); }
  if (runId) { params.push(runId); clauses.push(`run_id = $${values.length + 2 + params.length}`); }
  return { sql: clauses.map(clause => ` AND ${clause}`).join(""), params };
}

/**
 * Applies the patch only while the brand is in one of `from` and, for a background step, still belongs to `runId`.
 * Otherwise throws invalid_state, StaleRun for a superseded run, or not_found for another owner's row.
 */
export async function updateBrand(ownerId: string, brandId: string, patch: BrandPatch, from?: readonly BrandStatus[], runId?: string, client: Queryable = pool): Promise<Brand> {
  const { sets, values } = assignments(patch, brandColumns, runColumn);
  const guard = guards(values, from, runId);
  const { rows: [row] } = await client.query(
    `UPDATE studio_brand SET ${[...sets, "updated_at=now()"].join(",")} WHERE id=$1 AND owner_id=$2${guard.sql} RETURNING *`,
    [brandId, ownerId, ...values, ...guard.params],
  );
  if (row) return brandFromRow(row);
  const current = await requireBrand(ownerId, brandId);
  if (runId) throw new StaleRun();
  throw invalidState(current.status);
}

/** What Kely knows about a business and how it writes for it: the part of a brand a sentence from the owner can change. */
export type Profile = Pick<Brand, "name" | "language" | "facts" | "brief"> & { style?: BrandStyle };
type Source = Pick<Brand, "name" | "language" | "facts" | "brief" | "kit">;

export const profileOf = ({ name, language, facts, brief, kit }: Source): Profile => ({ name, language, facts, brief, ...(kit?.style ? { style: kit.style } : {}) });
/** Tells whether a profile is still the one a change left behind. */
export const profileDigest = (brand: Source) => createHash("sha256").update(JSON.stringify(profileOf(brand))).digest("hex");

/** The patch that puts a stored profile back. Name and language stay marked as the owner's. */
const profileBack = ({ kit }: Brand, { style, ...profile }: Profile): BrandPatch => {
  if (!kit) return profile;
  const { style: _style, ...rest } = kit;
  return { ...profile, kit: { ...rest, ...(style ? { style } : {}) } };
};

/**
 * Deletes a brand for good with everything made for it. Its `studio_spend` rows stay, and a `brand_deleted` event keeps
 * how much of the free allowance it had used, so deleting gives none of it back. A step still running for it finds its
 * row gone and stops.
 */
export async function deleteBrand(ownerId: string, brandId: string): Promise<void> {
  const remove = () => transaction(async client => {
    await lockTrial(client, ownerId);
    await lockBrand(client, ownerId, brandId);
    const { rows } = await client.query<{ id: string }>("SELECT id FROM studio_post WHERE owner_id=$1 AND brand_id=$2 FOR UPDATE", [ownerId, brandId]);
    const posts = rows.map(row => row.id);
    const { rows: [used] } = await client.query<{ edits: number }>(`SELECT count(*)::int AS edits FROM studio_event WHERE owner_id=$1 AND post_id=ANY($2) AND ${TRIAL_EDIT}`, [ownerId, posts]);
    await appendEvent(ownerId, { type: "brand_deleted", payload: { posts: posts.length, edits: used.edits } }, client);

    const both = [ownerId, brandId, posts];
    const ofBrand = "owner_id=$1 AND (brand_id=$2 OR post_id=ANY($3))";
    await client.query("SELECT set_config('kely.deleting_business','on',true)");
    await client.query(`DELETE FROM studio_event WHERE ${ofBrand}`, both);
    await client.query("DELETE FROM studio_message WHERE owner_id=$1 AND post_id=ANY($2)", [ownerId, posts]);
    await client.query(`DELETE FROM studio_source WHERE ${ofBrand}`, both);
    const blobs = await client.query<{ asset_id: string }>(`DELETE FROM studio_asset_blob WHERE owner_id=$1 AND asset_id IN (SELECT id FROM studio_asset WHERE ${ofBrand}) RETURNING asset_id`, both);
    const assets = await client.query<{ id: string; storage_key: string }>(`DELETE FROM studio_asset WHERE ${ofBrand} RETURNING id, storage_key`, both);
    await client.query("UPDATE studio_post SET chosen_variant_id=NULL WHERE owner_id=$1 AND id=ANY($2)", [ownerId, posts]);
    await client.query("DELETE FROM studio_variant WHERE owner_id=$1 AND post_id=ANY($2)", [ownerId, posts]);
    await client.query("DELETE FROM studio_post WHERE owner_id=$1 AND id=ANY($2)", [ownerId, posts]);
    await client.query("DELETE FROM studio_brand WHERE owner_id=$1 AND id=$2", [ownerId, brandId]);
    const inDb = new Set(blobs.rows.map(row => row.asset_id));
    return assets.rows.filter(row => !inDb.has(row.id)).map(row => row.storage_key);
  });
  // Work on a post locks the post first and the brand second, so the two can deadlock; Postgres then undoes one whole.
  const files = await remove().catch((error: { code?: string }) => { if (error.code === "40P01") return remove(); throw error; });
  await removeAssetFiles(files);
}

// ---------- Posts ----------

function postFromRow(row: Row): Post {
  return postSchema.parse({
    id: row.id, brandId: row.brand_id, platform: row.platform, job: row.job, idea: row.idea, status: row.status,
    questions: row.questions, answers: row.answers, angles: row.angles, chosenVariantId: row.chosen_variant_id,
    finalText: row.final_text, slides: row.slides, error: row.error, canned: row.canned, withPictures: row.with_pictures ?? true,
    title: row.title ?? null, jobInferred: row.job_inferred ?? false, progress: row.progress ?? null, versionOf: row.version_of ?? null,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  });
}

const lockTrial = (client: PoolClient, ownerId: string) => client.query("SELECT pg_advisory_xact_lock(hashtextextended('studio_trial:' || $1, 0))", [ownerId]);

/** Refuses work past the free allowance. The lock keeps two parallel requests from both taking the last of it. */
async function assertTrial(client: PoolClient, ownerId: string, kind: keyof Trial) {
  await lockTrial(client, ownerId);
  if ((await trialLeft(ownerId, client))?.[kind] === 0) throw trialExhausted();
}

export type NewPost = { brandId: string; platform: Platform; job: PostJob; jobInferred?: boolean; idea: string; withPictures?: boolean };

export async function createPost(ownerId: string, input: NewPost): Promise<Post> {
  await requireBrand(ownerId, input.brandId);
  return transaction(async client => {
    if (studioTrialEnabled()) await assertTrial(client, ownerId, "postsLeft");
    const { rows: [row] } = await client.query(
      "INSERT INTO studio_post(id,owner_id,brand_id,platform,job,job_inferred,idea,with_pictures) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
      [randomUUID(), ownerId, input.brandId, input.platform, input.job, input.jobInferred ?? false, input.idea, input.withPictures ?? true],
    );
    return postFromRow(row);
  });
}

/**
 * A new draft of a finished post for another network, or the one its family already has for it. The lock on the
 * original keeps two parallel requests from making it twice. `fill` stores what it is made from, with it or not at all.
 */
export async function createVersion(ownerId: string, original: Post, platform: Platform, fill: (client: PoolClient, post: Post) => Promise<unknown>): Promise<{ post: Post; made: boolean }> {
  const rootId = original.versionOf ?? original.id;
  return transaction(async client => {
    await lockPost(client, ownerId, rootId);
    const { rows } = await client.query("SELECT * FROM studio_post WHERE owner_id=$1 AND (id=$2 OR version_of=$2)", [ownerId, rootId]);
    const family = rows.map(postFromRow);
    const existing = family.find(post => post.platform === platform);
    if (existing) return { post: existing, made: false };
    if (family.some(post => POST_IN_PROGRESS.includes(post.status))) throw new AppError("version_in_progress", "I'm still making another version of this post. When it's done, I'll make the next one.", 409);
    if (studioTrialEnabled()) await assertTrial(client, ownerId, "postsLeft");
    const { rows: [row] } = await client.query(
      "INSERT INTO studio_post(id,owner_id,brand_id,platform,job,job_inferred,idea,title,with_pictures,version_of) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
      [randomUUID(), ownerId, original.brandId, platform, original.job, original.jobInferred, original.idea, original.title, original.withPictures, rootId],
    );
    await client.query("INSERT INTO studio_source(id,owner_id,brand_id,post_id,url,title,opened,things,checked_at) SELECT gen_random_uuid(),owner_id,brand_id,$3,url,title,opened,things,checked_at FROM studio_source WHERE owner_id=$1 AND post_id=$2", [ownerId, original.id, row.id]);
    const post = postFromRow(row);
    await fill(client, post);
    return { post, made: true };
  });
}

/** The platform of the owner's most recent post for this brand, so a new post starts where the last one went. */
export async function lastPlatform(ownerId: string, brandId: string): Promise<Platform | null> {
  const { rows: [row] } = await pool.query("SELECT platform FROM studio_post WHERE owner_id=$1 AND brand_id=$2 ORDER BY created_at DESC LIMIT 1", [ownerId, brandId]);
  return row ? (row.platform as Platform) : null;
}

export async function countPosts(ownerId: string, brandId: string): Promise<number> {
  const { rows: [row] } = await pool.query<{ posts: number }>("SELECT count(*)::int AS posts FROM studio_post WHERE owner_id=$1 AND brand_id=$2", [ownerId, brandId]);
  return row.posts;
}

export async function listPosts(ownerId: string, brandId?: string): Promise<ListedPost[]> {
  await failInterruptedPosts(ownerId);
  const { rows } = brandId
    ? await pool.query("SELECT * FROM studio_post WHERE owner_id=$1 AND brand_id=$2 ORDER BY updated_at DESC LIMIT 200", [ownerId, brandId])
    : await pool.query("SELECT * FROM studio_post WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 200", [ownerId]);
  return rows.map(row => listedPost(postFromRow(row)));
}

/** The slides on show of the brand's most recent other post that Kely designed and a model really made; [] when there is none. */
export async function lastDrawnSlides(ownerId: string, brandId: string, exceptPostId: string): Promise<string[]> {
  const { rows: [row] } = await pool.query<{ ids: string[] }>("SELECT slides->'assetIds' AS ids FROM studio_post WHERE owner_id=$1 AND brand_id=$2 AND id<>$3 AND status='ready' AND NOT canned AND slides->>'kind' IN ('design','poster') AND jsonb_array_length(slides->'assetIds')>0 ORDER BY updated_at DESC LIMIT 1", [ownerId, brandId, exceptPostId]);
  return row?.ids ?? [];
}

export async function getPost(ownerId: string, postId: string): Promise<Post | null> {
  const { rows: [row] } = await pool.query("SELECT * FROM studio_post WHERE id=$1 AND owner_id=$2", [postId, ownerId]);
  return row ? postFromRow(row) : null;
}

export async function requirePost(ownerId: string, postId: string): Promise<Post> {
  const post = await getPost(ownerId, postId);
  if (!post) throw notFound();
  return post;
}

export type PostPatch = Partial<{
  status: PostStatus; questions: Question[]; answers: Answer[]; angles: Angle[]; chosenVariantId: string | null;
  finalText: string | null; slides: PostSlides | null; error: StepError | null; canned: boolean; withPictures: boolean; runId: string;
  job: PostJob; jobInferred: boolean; title: string | null; progress: StepProgress | null; platform: Platform; idea: string;
}>;

const postColumns = {
  status: (value: unknown) => value,
  questions: (value: unknown) => JSON.stringify(questionSchema.array().parse(value)),
  answers: (value: unknown) => JSON.stringify(answerSchema.array().parse(value)),
  angles: (value: unknown) => JSON.stringify(angleSchema.array().parse(value)),
  chosenVariantId: (value: unknown) => value,
  finalText: (value: unknown) => value,
  slides: (value: unknown) => (value === null ? null : JSON.stringify(postSlidesSchema.parse(value))),
  error: (value: unknown) => (value === null ? null : JSON.stringify(stepErrorSchema.parse(value))),
  canned: (value: unknown) => value,
  withPictures: (value: unknown) => Boolean(value),
  runId: (value: unknown) => value,
  job: (value: unknown) => value,
  jobInferred: (value: unknown) => Boolean(value),
  title: (value: unknown) => value,
  platform: (value: unknown) => value,
  idea: (value: unknown) => value,
  progress: (value: unknown) => (value === null ? null : JSON.stringify(stepProgressSchema.parse(value))),
} as const;
const postColumnNames = { chosenVariantId: "chosen_variant_id", finalText: "final_text", withPictures: "with_pictures", jobInferred: "job_inferred", ...runColumn };

/**
 * Applies the patch only while the post is in one of `from` and, for a background step, still belongs to `runId`.
 * Otherwise throws invalid_state, StaleRun for a superseded run, or not_found for another owner's row.
 */
export async function updatePost(ownerId: string, postId: string, patch: PostPatch, from?: readonly PostStatus[], runId?: string, client: Queryable = pool): Promise<Post> {
  const { sets, values } = assignments(patch, postColumns, postColumnNames);
  const guard = guards(values, from, runId);
  const { rows: [row] } = await client.query(
    `UPDATE studio_post SET ${[...sets, "updated_at=now()"].join(",")} WHERE id=$1 AND owner_id=$2${guard.sql} RETURNING *`,
    [postId, ownerId, ...values, ...guard.params],
  );
  if (row) return postFromRow(row);
  const current = await requirePost(ownerId, postId);
  if (runId) throw new StaleRun();
  throw invalidState(current.status);
}

/** Marks a background step as alive; throws StaleRun once the run no longer owns the item in its running status. */
export async function touchPostRun(ownerId: string, postId: string, runId: string, status: "generating" | "rendering") {
  const { rowCount } = await pool.query("UPDATE studio_post SET updated_at=now() WHERE id=$1 AND owner_id=$2 AND run_id=$3 AND status=$4", [postId, ownerId, runId, status]);
  if (!rowCount) throw new StaleRun();
}

export async function touchBrandRun(ownerId: string, brandId: string, runId: string) {
  const { rowCount } = await pool.query("UPDATE studio_brand SET updated_at=now() WHERE id=$1 AND owner_id=$2 AND run_id=$3 AND status='analyzing'", [brandId, ownerId, runId]);
  if (!rowCount) throw new StaleRun();
}

/**
 * Records where a running step is. Written only while `runId` still owns the item in its running status, and never
 * fails the step: a progress line is a courtesy to the owner, not part of the result.
 */
export async function setStepProgress(ownerId: string, target: { postId: string } | { brandId: string }, runId: string, progress: StepProgress): Promise<void> {
  const value = JSON.stringify(stepProgressSchema.parse(progress));
  if ("postId" in target) await pool.query("UPDATE studio_post SET progress=$4, updated_at=now() WHERE id=$1 AND owner_id=$2 AND run_id=$3 AND status IN ('generating','rendering')", [target.postId, ownerId, runId, value]);
  else await pool.query("UPDATE studio_brand SET progress=$4, updated_at=now() WHERE id=$1 AND owner_id=$2 AND run_id=$3 AND status='analyzing'", [target.brandId, ownerId, runId, value]);
}

const IN_CONVERSATION = "EXISTS(SELECT 1 FROM studio_message m WHERE m.owner_id=studio_post.owner_id AND m.post_id=studio_post.id)";
// Another version, or one written again, leaves the finished versions intact, so the post returns to them; a change to drawn slides leaves those.
const POST_INTERRUPTED = `status=CASE WHEN status='generating' AND coalesce((progress->'counts'->>'version')::int, 1) > 1 THEN 'variants_ready' WHEN status='rendering' AND slides->'stale' IS NULL AND slides->'todo' IS NULL AND jsonb_array_length(coalesce(slides->'assetIds','[]'::jsonb)) > 0 AND ${IN_CONVERSATION} THEN 'ready' ELSE 'failed' END, error=jsonb_build_object('step', CASE status WHEN 'rendering' THEN 'render' ELSE 'generate' END, 'code', 'interrupted', 'message', 'This step stopped before it finished. Start it again.'), progress=NULL, updated_at=now()`;
const STOPPED = "I was interrupted before I finished. Nothing you wrote is lost; press Try again and I'll go on.";

/** Fails the matching steps and lost turns, and says so in their conversations, so that nothing there waits for a process that is gone. */
async function failInterrupted(steps: string, turns: string, params: unknown[]): Promise<number> {
  return transaction(async client => {
    const failed = await client.query(`UPDATE studio_post SET ${POST_INTERRUPTED} WHERE status IN ('generating','rendering') AND ${steps} RETURNING id, owner_id`, params);
    const lost = await client.query(`UPDATE studio_post SET turn_id=NULL, turn_at=NULL WHERE turn_id IS NOT NULL AND ${turns} RETURNING id, owner_id`, params);
    const open = lost.rowCount ? await client.query("UPDATE studio_message m SET handled_at=now() FROM unnest($1::uuid[], $2::text[]) AS lost(id, owner_id) WHERE m.post_id=lost.id AND m.owner_id=lost.owner_id AND m.author='owner' AND m.handled_at IS NULL RETURNING m.post_id", [lost.rows.map(row => row.id), lost.rows.map(row => row.owner_id)]) : { rows: [] };
    const waiting = new Set([...failed.rows.map(row => row.id), ...open.rows.map(row => row.post_id)]);
    for (const { id, owner_id } of new Map([...failed.rows, ...lost.rows].filter(row => waiting.has(row.id)).map(row => [row.id, row])).values()) {
      await client.query("INSERT INTO studio_message(id,owner_id,post_id,author,text,card) SELECT $1,$2,$3,'kely',$4,$5 WHERE EXISTS(SELECT 1 FROM studio_message WHERE owner_id=$2 AND post_id=$3)", [randomUUID(), owner_id, id, STOPPED, JSON.stringify({ kind: "failed", code: "interrupted" })]);
    }
    return failed.rowCount ?? 0;
  });
}

// A re-read carries counts.was_ready in its progress, so an interrupted one returns to ready.
const BRAND_INTERRUPTED = `status=CASE WHEN progress->'counts'->>'was_ready' = '1' THEN 'ready' ELSE 'failed' END, progress=NULL, error=jsonb_build_object('step','analyze','code','interrupted','message','The analysis stopped before it finished. Start it again.'), updated_at=now()`;

/** Posts of this owner (or this one post) left generating or rendering by a stopped server become failed, so the step can be started again. */
export async function failInterruptedPosts(ownerId: string, postId?: string, olderThanSeconds = INTERRUPTED_AFTER_SECONDS) {
  const mine = "owner_id=$1 AND ($2::uuid IS NULL OR id=$2)";
  await failInterrupted(`${mine} AND updated_at < now() - make_interval(secs => $3)`, `${mine} AND turn_at < now() - make_interval(secs => least($3, ${TURN_LOST_AFTER_SECONDS}))`, [ownerId, postId ?? null, olderThanSeconds]);
}

export async function failInterruptedBrands(ownerId: string, brandId?: string, olderThanSeconds = INTERRUPTED_AFTER_SECONDS) {
  await pool.query(
    `UPDATE studio_brand SET ${BRAND_INTERRUPTED} WHERE owner_id=$1 AND ($2::uuid IS NULL OR id=$2) AND status='analyzing' AND updated_at < now() - make_interval(secs => $3)`,
    [ownerId, brandId ?? null, olderThanSeconds],
  );
}

/**
 * Every owner's steps that were running before `startedAt` (this process's start) cannot finish: their process is gone.
 * Steps of this process always touch the row after it started, so they are never matched.
 */
export async function failStepsInterruptedBefore(startedAt: Date) {
  const posts = await failInterrupted("updated_at < $1", "turn_at < $1", [startedAt]);
  const brands = await pool.query(`UPDATE studio_brand SET ${BRAND_INTERRUPTED} WHERE status='analyzing' AND updated_at < $1`, [startedAt]);
  return { posts, brands: brands.rowCount ?? 0 };
}

// ---------- Variants ----------

function variantFromRow(row: Row): Variant {
  return variantSchema.parse({
    id: row.id, postId: row.post_id, position: row.position, angle: row.angle, draft: row.draft, spans: row.spans,
    text: row.text, canned: row.canned, createdAt: iso(row.created_at),
  });
}

export type NewVariant = { angle: Angle; draft: Draft; spans: CritiqueSpan[]; text: string; canned: boolean };

async function insertVariant(client: PoolClient, ownerId: string, postId: string, position: number, variant: NewVariant): Promise<Variant> {
  const { rows: [row] } = await client.query(
    "INSERT INTO studio_variant(id,owner_id,post_id,position,angle,draft,spans,text,canned) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",
    [randomUUID(), ownerId, postId, position, JSON.stringify(angleSchema.parse(variant.angle)), JSON.stringify(draftSchema.parse(variant.draft)), JSON.stringify(critiqueSpanSchema.array().parse(variant.spans)), variant.text, variant.canned],
  );
  return variantFromRow(row);
}

async function lockGeneratingPost(client: PoolClient, ownerId: string, postId: string, runId: string): Promise<void> {
  const { rowCount } = await client.query("SELECT 1 FROM studio_post WHERE id=$1 AND owner_id=$2 AND run_id=$3 AND status='generating' FOR UPDATE", [postId, ownerId, runId]);
  if (rowCount) return;
  if (await getPost(ownerId, postId)) throw new StaleRun();
  throw notFound();
}

/** Supersedes the post's current variants and stores the new set in one transaction; with `runId`, only while that generation run owns the post. */
export async function replaceVariants(ownerId: string, postId: string, variants: NewVariant[], runId?: string): Promise<Variant[]> {
  return transaction(async client => {
    const { rowCount } = runId
      ? await client.query("SELECT 1 FROM studio_post WHERE id=$1 AND owner_id=$2 AND run_id=$3 AND status='generating' FOR UPDATE", [postId, ownerId, runId])
      : await client.query("SELECT 1 FROM studio_post WHERE id=$1 AND owner_id=$2 FOR UPDATE", [postId, ownerId]);
    if (!rowCount) {
      if (runId && (await getPost(ownerId, postId))) throw new StaleRun();
      throw notFound();
    }
    await client.query("UPDATE studio_variant SET superseded_at=now() WHERE post_id=$1 AND owner_id=$2 AND superseded_at IS NULL", [postId, ownerId]);
    const stored: Variant[] = [];
    for (const [position, variant] of variants.entries()) stored.push(await insertVariant(client, ownerId, postId, position, variant));
    return stored;
  });
}

/** Stores one more variant after the current ones, while the generation run owns the post. */
export async function addVariant(ownerId: string, postId: string, variant: NewVariant, runId: string): Promise<Variant> {
  return transaction(async client => {
    await lockGeneratingPost(client, ownerId, postId, runId);
    const { rows: [{ next }] } = await client.query<{ next: number }>("SELECT coalesce(max(position)+1,0) AS next FROM studio_variant WHERE post_id=$1 AND owner_id=$2 AND superseded_at IS NULL", [postId, ownerId]);
    return insertVariant(client, ownerId, postId, next, variant);
  });
}

export async function listVariants(ownerId: string, postId: string): Promise<Variant[]> {
  const { rows } = await pool.query("SELECT * FROM studio_variant WHERE owner_id=$1 AND post_id=$2 AND superseded_at IS NULL ORDER BY position", [ownerId, postId]);
  return rows.map(variantFromRow);
}

/** Returns a current (not superseded) variant of the given post, or null. */
export async function getVariant(ownerId: string, postId: string, variantId: string): Promise<Variant | null> {
  const { rows: [row] } = await pool.query("SELECT * FROM studio_variant WHERE id=$1 AND owner_id=$2 AND post_id=$3 AND superseded_at IS NULL", [variantId, ownerId, postId]);
  return row ? variantFromRow(row) : null;
}

// ---------- Assets ----------

const EXTENSIONS: Record<AssetContentType, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg",
  "application/pdf": "pdf", "application/zip": "zip", "text/plain; charset=utf-8": "txt", "font/ttf": "ttf",
};
const STORAGE_KEY = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(png|jpg|webp|svg|pdf|zip|txt|ttf)$/u;

const assetRoot = () => path.resolve(studioAssetRoot());

function assetFromRow(row: Row): Asset {
  return assetSchema.parse({
    id: row.id, postId: row.post_id ?? null, brandId: row.brand_id ?? null, kind: row.kind, contentType: row.content_type,
    sizeBytes: Number(row.size_bytes), meta: row.meta, url: `/api/studio/assets/${row.id}`, createdAt: iso(row.created_at),
  });
}

export type NewAsset = { postId?: string | null; brandId?: string | null; kind: AssetKind; contentType: AssetContentType; bytes: Buffer; meta?: AssetMeta };

export async function createAsset(ownerId: string, input: NewAsset): Promise<Asset> {
  return (await createAssets(ownerId, [input]))[0];
}

/** Stores several assets in one transaction, checked against the byte ceilings as one sum: all of them or none. */
export async function createAssets(ownerId: string, inputs: NewAsset[]): Promise<Asset[]> {
  for (const input of inputs) {
    if (input.bytes.byteLength === 0) throw new Error("An asset needs content.");
    if (!input.postId && !input.brandId) throw new Error("An asset belongs to a post or a brand.");
    if (input.postId) await requirePost(ownerId, input.postId);
    if (input.brandId) await requireBrand(ownerId, input.brandId);
  }
  return transaction(client => insertAssets(client, ownerId, inputs));
}

/** createAssets inside the caller's transaction, for a post or brand known to be the owner's. */
export async function insertAssets(client: PoolClient, ownerId: string, inputs: NewAsset[]): Promise<Asset[]> {
  const inDb = studioAssetStore() === "db";
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('studio_asset_bytes',0))");
  await assertRoom(client, ownerId, inputs.reduce((sum, input) => sum + input.bytes.byteLength, 0));
  const assets: Asset[] = [];
  const files: string[] = [];
  for (const input of inputs) {
    const id = randomUUID();
    const storageKey = `${id}.${EXTENSIONS[input.contentType]}`;
    if (!inDb) {
      const root = assetRoot();
      await mkdir(root, { recursive: true, mode: 0o700 });
      await writeFile(path.join(root, storageKey), input.bytes, { flag: "wx", mode: 0o600 });
      files.push(storageKey);
    }
    const { rows: [row] } = await client.query(
      "INSERT INTO studio_asset(id,owner_id,post_id,brand_id,kind,content_type,storage_key,size_bytes,sha256,meta) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
      [id, ownerId, input.postId ?? null, input.brandId ?? null, input.kind, input.contentType, storageKey, input.bytes.byteLength, createHash("sha256").update(input.bytes).digest("hex"), JSON.stringify(assetMetaSchema.parse(input.meta ?? {}))],
    ).catch(async error => {
      await removeAssetFiles(files);
      throw error;
    });
    if (inDb) await client.query("INSERT INTO studio_asset_blob(asset_id,owner_id,bytes) VALUES($1,$2,$3)", [id, ownerId, input.bytes]);
    assets.push(assetFromRow(row));
  }
  return assets;
}

/**
 * Whether `incoming` more bytes fit under both byte ceilings. Writes call it under the asset lock, so parallel writes
 * cannot jointly pass; callers call it without the lock to stop before paid or wasted work. Nothing is removed to make
 * room: bytes come free when an owner deletes a business, or in `retention.ts` for guests whose session has expired.
 */
async function assertRoom(client: Queryable, ownerId: string, incoming: number) {
  const ownerCap = studioOwnerBytesCap();
  const { rows: [used] } = await client.query<{ owner: string; total: string }>(
    "SELECT coalesce(sum(size_bytes) FILTER (WHERE owner_id=$1),0)::text AS owner, coalesce(sum(size_bytes),0)::text AS total FROM studio_asset", [ownerId]);
  if (Number(used.total) + incoming > studioTotalBytesCap()) {
    throw new AppError("storage_full", "The Kely beta has no room for new images or slides right now. Your brands, posts and slides so far are kept.", 507);
  }
  if (ownerCap !== null && Number(used.owner) + incoming > ownerCap) {
    throw new AppError("owner_storage_full", `This account has used all ${Math.round(ownerCap / 1024 / 1024)} MB it has for images and slides, so Kely cannot store new ones. Everything made so far is kept.`, 409);
  }
}

export const isStorageFull = (error: unknown): error is AppError => error instanceof AppError && (error.code === "storage_full" || error.code === "owner_storage_full");

export const assertAssetRoom = (ownerId: string, incoming: number) => assertRoom(pool, ownerId, incoming);

export async function listAssets(ownerId: string, scope: { postId: string } | { brandId: string }): Promise<Asset[]> {
  const { rows } = "postId" in scope
    ? await pool.query("SELECT * FROM studio_asset WHERE owner_id=$1 AND post_id=$2 ORDER BY created_at, id", [ownerId, scope.postId])
    : await pool.query("SELECT * FROM studio_asset WHERE owner_id=$1 AND brand_id=$2 ORDER BY created_at, id", [ownerId, scope.brandId]);
  return rows.map(assetFromRow);
}

/** Bytes of every image the owner uploaded, hidden ones included. */
export async function uploadedBytes(ownerId: string): Promise<number> {
  const { rows: [row] } = await pool.query<{ total: string }>("SELECT coalesce(sum(size_bytes),0)::text AS total FROM studio_asset WHERE owner_id=$1 AND meta->>'source'='upload'", [ownerId]);
  return Number(row.total);
}

/** Merges into the asset's meta; the stored bytes never change. */
export async function updateAssetMeta(ownerId: string, assetId: string, patch: AssetMeta): Promise<Asset> {
  const current = await getAsset(ownerId, assetId);
  if (!current) throw notFound();
  const meta = assetMetaSchema.parse({ ...current.meta, ...patch });
  const { rows: [row] } = await pool.query("UPDATE studio_asset SET meta=$3 WHERE id=$1 AND owner_id=$2 RETURNING *", [assetId, ownerId, JSON.stringify(meta)]);
  if (!row) throw notFound();
  return assetFromRow(row);
}

export async function getAsset(ownerId: string, assetId: string): Promise<Asset | null> {
  const { rows: [row] } = await pool.query("SELECT * FROM studio_asset WHERE id=$1 AND owner_id=$2", [assetId, ownerId]);
  return row ? assetFromRow(row) : null;
}

/** Removes the files of assets whose rows are gone. */
export async function removeAssetFiles(keys: string[]): Promise<void> {
  let failed = 0;
  for (const key of keys) {
    if (!STORAGE_KEY.test(key)) continue;
    await unlink(path.join(assetRoot(), key)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") failed += 1; });
  }
  if (failed) console.warn("Studio could not remove some files of deleted assets.", { failed });
}

/** Bytes stored in Postgres win; otherwise they are read from disk, so assets written under either store stay readable. */
export async function readAssetBytes(ownerId: string, assetId: string): Promise<{ asset: Asset; bytes: Buffer }> {
  const { rows: [row] } = await pool.query("SELECT a.*, b.bytes AS blob FROM studio_asset a LEFT JOIN studio_asset_blob b ON b.asset_id=a.id AND b.owner_id=a.owner_id WHERE a.id=$1 AND a.owner_id=$2", [assetId, ownerId]);
  if (!row) throw notFound();
  const key = row.storage_key as string;
  if (!STORAGE_KEY.test(key)) throw new Error("Invalid studio storage key.");
  const bytes: Buffer = row.blob ?? await readFile(path.join(assetRoot(), key));
  if (bytes.byteLength !== Number(row.size_bytes) || createHash("sha256").update(bytes).digest("hex") !== row.sha256) throw new Error("A studio asset does not match its record.");
  return { asset: assetFromRow(row), bytes };
}

// ---------- Events ----------

export type NewEvent = { postId?: string | null; brandId?: string | null; type: string; payload?: Record<string, unknown> };

export async function appendEvent(ownerId: string, input: NewEvent, client: Queryable = pool): Promise<StudioEvent> {
  const { rows: [row] } = await client.query(
    "INSERT INTO studio_event(id,owner_id,post_id,brand_id,type,payload) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
    [randomUUID(), ownerId, input.postId ?? null, input.brandId ?? null, input.type, JSON.stringify(input.payload ?? {})],
  );
  return eventFromRow(row);
}

export async function latestBrandEvent(ownerId: string, brandId: string, type: string): Promise<StudioEvent | null> {
  const { rows: [row] } = await pool.query("SELECT * FROM studio_event WHERE owner_id=$1 AND brand_id=$2 AND type=$3 ORDER BY created_at DESC LIMIT 1", [ownerId, brandId, type]);
  return row ? eventFromRow(row) : null;
}

export async function latestPostEvent(ownerId: string, postId: string, type: string): Promise<StudioEvent | null> {
  const { rows: [row] } = await pool.query("SELECT * FROM studio_event WHERE owner_id=$1 AND post_id=$2 AND type=$3 ORDER BY created_at DESC LIMIT 1", [ownerId, postId, type]);
  return row ? eventFromRow(row) : null;
}

/** The slides of a post as they were before their first change; null while they never changed. */
export async function firstSlides(ownerId: string, postId: string): Promise<PostSlides | null> {
  const { rows: [row] } = await pool.query("SELECT payload->'before'->'slides' AS slides FROM studio_event WHERE owner_id=$1 AND post_id=$2 AND type='post_changed' AND payload->'before' ? 'slides' ORDER BY created_at, id LIMIT 1", [ownerId, postId]);
  return row?.slides ?? null;
}

export async function postEvent(ownerId: string, eventId: string): Promise<StudioEvent | null> {
  const { rows: [row] } = await pool.query("SELECT * FROM studio_event WHERE owner_id=$1 AND id=$2", [ownerId, eventId]);
  return row ? eventFromRow(row) : null;
}

/** Changes asked for while the post was being made, oldest first, without those already taken up. */
export async function keptChanges(ownerId: string, postId: string): Promise<StudioEvent[]> {
  const { rows } = await pool.query(
    "SELECT * FROM studio_event kept WHERE owner_id=$1 AND post_id=$2 AND type='change_kept' AND NOT EXISTS (SELECT 1 FROM studio_event taken WHERE taken.owner_id=$1 AND taken.post_id=$2 AND taken.type='change_taken' AND taken.payload->>'kept'=kept.id::text) ORDER BY created_at, id", [ownerId, postId]);
  return rows.map(eventFromRow);
}

function eventFromRow(row: Row): StudioEvent {
  return eventSchema.parse({ id: row.id, postId: row.post_id ?? null, brandId: row.brand_id ?? null, type: row.type, payload: row.payload, createdAt: iso(row.created_at) });
}

export async function listEvents(ownerId: string, scope: { postId: string } | { brandId: string }): Promise<StudioEvent[]> {
  const { rows } = "postId" in scope
    ? await pool.query("SELECT * FROM studio_event WHERE owner_id=$1 AND post_id=$2 ORDER BY created_at, id", [ownerId, scope.postId])
    : await pool.query("SELECT * FROM studio_event WHERE owner_id=$1 AND brand_id=$2 ORDER BY created_at, id", [ownerId, scope.brandId]);
  return rows.map(eventFromRow);
}

/** Only a free allowance and the cloud's shared budget limit how often one post can be changed. */
const changesLimited = () => config.cloud || studioTrialEnabled();

/** Slide changes a post may still make. Its first design is not a redesign, and one that could not be drawn (void) does not count. */
export async function slideChangesLeft(ownerId: string, postId: string): Promise<{ redesigns: number; wordEdits: number; designed: boolean }> {
  const { rows: [row] } = await pool.query<{ designs: number; edits: number }>(
    "SELECT (count(*) FILTER (WHERE type='slide_design_used') - count(*) FILTER (WHERE type='slide_design_void'))::int AS designs, count(*) FILTER (WHERE type='slide_words_used')::int AS edits FROM studio_event WHERE owner_id=$1 AND post_id=$2",
    [ownerId, postId],
  );
  if (!changesLimited()) return { redesigns: MAX_SLIDE_REDESIGNS, wordEdits: MAX_SLIDE_WORD_EDITS, designed: row.designs > 0 };
  return { redesigns: Math.max(0, MAX_SLIDE_REDESIGNS - Math.max(0, row.designs - 1)), wordEdits: Math.max(0, MAX_SLIDE_WORD_EDITS - row.edits), designed: row.designs > 0 };
}

// ---------- Changes asked for in the conversation ----------

type Surface = { finalText: string } | { slides: PostSlides };
/** What a change to the business itself replaced, and the digest of the profile it left. */
type BrandSurface = { brand: Profile };
/**
 * `before` and `after` are absent when Kely only answered, for example with a question. `part`: the caption half of a
 * request that also changes the slides; the allowance counts such a request once. `joins`: the slide half, taken back
 * together with the caption half.
 */
type StoredChange = { request: string; result: string; assetIds?: string[]; part?: true; joins?: true; before?: Surface | BrandSurface; after?: { finalText: string } | { assetIds: string[] } | { brand: string } };

/** Records a request and a reply that changed nothing. */
export const recordReply = (ownerId: string, postId: string, change: Pick<StoredChange, "request" | "result" | "assetIds">) => appendEvent(ownerId, { postId, type: "post_changed", payload: change });

async function lockPost(client: PoolClient, ownerId: string, postId: string): Promise<Post> {
  const { rows: [row] } = await client.query("SELECT * FROM studio_post WHERE id=$1 AND owner_id=$2 FOR UPDATE", [postId, ownerId]);
  if (!row) throw new AppError("not_found", "That item does not exist.", 404);
  return postFromRow(row);
}

const sameSurface = (post: Pick<Post, "finalText" | "slides">, surface: Surface) => ("finalText" in surface ? surface.finalText === post.finalText : sameList(surface.slides.assetIds, post.slides?.assetIds ?? []));

/** Stores a change together with its reply and what undo needs, unless the post no longer shows what the change was made from. `also` is stored with it or not at all. Returns the id undo knows it by. */
export async function applyChange(ownerId: string, postId: string, patch: PostPatch, change: StoredChange & { before: Surface; after: { finalText: string } | { assetIds: string[] } }, from: readonly PostStatus[], runId?: string, also?: (client: PoolClient, changeId: string) => Promise<unknown>): Promise<string> {
  return transaction(async client => {
    if (studioTrialEnabled()) await assertTrial(client, ownerId, "editsLeft");
    if (!sameSurface(await lockPost(client, ownerId, postId), change.before)) throw new AppError("post_changed", "This post changed while I was working. Check it and ask again.", 409);
    await updatePost(ownerId, postId, patch, from, runId, client);
    const { id } = await appendEvent(ownerId, { postId, type: "post_changed", payload: change }, client);
    await also?.(client, id);
    return id;
  });
}

async function lockBrand(client: PoolClient, ownerId: string, brandId: string): Promise<Brand> {
  const { rows: [row] } = await client.query("SELECT * FROM studio_brand WHERE id=$1 AND owner_id=$2 FOR UPDATE", [brandId, ownerId]);
  if (!row) throw notFound();
  return brandFromRow(row);
}

/** Stores what the owner said about the business in the conversation with a post, unless the profile changed meanwhile. */
export async function applyKnowledge(ownerId: string, postId: string, brand: Brand, patch: BrandPatch, said: Pick<StoredChange, "request" | "result">): Promise<string> {
  return transaction(async client => {
    const current = await lockBrand(client, ownerId, brand.id);
    if (profileDigest(current) !== profileDigest(brand)) throw new AppError("brand_changed", "The business details changed while I was working. Check them and ask again.", 409);
    const changed = await updateBrand(ownerId, brand.id, patch, ["ready"], undefined, client);
    return (await appendEvent(ownerId, { postId, type: "post_changed", payload: { ...said, before: { brand: profileOf(current) }, after: { brand: profileDigest(changed) } } satisfies StoredChange }, client)).id;
  });
}

/** Takes back the latest change and returns what it took back. With `changeId`, only if that is the latest: pressing Undo on an older one must not undo another. */
export async function undoLatestChange(ownerId: string, postId: string, changeId?: string): Promise<string[]> {
  return transaction(async client => {
    const post = await lockPost(client, ownerId, postId);
    const { undo } = await postChanges(ownerId, post, client);
    if (!undo.length) throw new AppError("nothing_to_undo", "There is no change to take back.", 409);
    if (changeId && !undo.includes(changeId)) throw new AppError("not_latest_change", "Something was changed after this. Only the latest change can be taken back.", 409);
    for (const id of undo) {
      const { rows: [{ before }] } = await client.query<{ before: Surface | BrandSurface }>("SELECT payload->'before' AS before FROM studio_event WHERE id=$1 AND owner_id=$2", [id, ownerId]);
      if ("brand" in before) await updateBrand(ownerId, post.brandId, profileBack(await lockBrand(client, ownerId, post.brandId), before.brand), ["ready"], undefined, client);
      else await updatePost(ownerId, postId, before, ["ready"], undefined, client);
      await appendEvent(ownerId, { postId, type: "post_change_undone", payload: { changeId: id } }, client);
    }
    return undo;
  });
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/** The post's changes in order, and the events of the latest one that can be taken back: nothing later has touched what it changed. */
export async function postChanges(ownerId: string, post: Pick<Post, "id" | "brandId" | "status" | "finalText" | "slides">, client: Queryable = pool): Promise<{ changes: PostChange[]; undo: string[] }> {
  // `before` holds whole designs, and this runs on every poll.
  const { rows } = await client.query<{ id: string; type: string; payload: Omit<StoredChange, "before"> & { changeId?: string; assetId?: string } }>(
    "SELECT id, type, payload - 'before' AS payload FROM studio_event WHERE owner_id=$1 AND post_id=$2 AND type IN ('post_changed','post_change_undone') ORDER BY created_at, id", [ownerId, post.id]);
  const undone = new Set(rows.flatMap(row => row.payload.changeId ?? []));
  const made = rows.filter(row => row.type === "post_changed");
  const known = made.some(row => row.payload.after && "brand" in row.payload.after) ? await client.query("SELECT * FROM studio_brand WHERE id=$1 AND owner_id=$2", [post.brandId, ownerId]) : null;
  const profile = known?.rows[0] ? profileDigest(brandFromRow(known.rows[0])) : "";
  // What was learned and has been edited since cannot be taken back, and must not stand in the way of an earlier change.
  const open = made.filter(({ id, payload: { after } }) => after && !undone.has(id) && !("brand" in after && after.brand !== profile));
  const untouched = ({ payload: { after } }: (typeof made)[number]) => post.status === "ready" && after !== undefined && ("brand" in after ? after.brand === profile : "finalText" in after ? after.finalText === post.finalText : sameList(after.assetIds, post.slides?.assetIds ?? []));
  const last = open.slice(open.at(-1)?.payload.joins ? -2 : -1).reverse();
  return {
    changes: made.map(({ id, payload: { request, result, assetId, assetIds = assetId ? [assetId] : [] } }) => ({ request, result, ...(assetIds.length ? { assetIds } : {}), ...(undone.has(id) ? { undone: true } : {}) })),
    undo: last.length && untouched(last[0]) ? last.filter(untouched).map(row => row.id) : [],
  };
}

export async function captionEditsLeft(ownerId: string, postId: string): Promise<number> {
  if (!changesLimited()) return MAX_CAPTION_WORD_EDITS;
  const { rows: [row] } = await pool.query<{ used: number }>("SELECT count(*)::int AS used FROM studio_event WHERE owner_id=$1 AND post_id=$2 AND type='caption_words_used'", [ownerId, postId]);
  return Math.max(0, MAX_CAPTION_WORD_EDITS - row.used);
}

export async function changeReads(ownerId: string, postId: string): Promise<number> {
  if (!changesLimited()) return 0;
  const { rows: [row] } = await pool.query<{ used: number }>("SELECT count(*)::int AS used FROM studio_event WHERE owner_id=$1 AND post_id=$2 AND type='change_read'", [ownerId, postId]);
  return row.used;
}

// ---------- Free allowance ----------

export const trialExhausted = () => new AppError("trial_exhausted", "You've used your free allowance. Everything you made is saved and can still be downloaded.", 402);

/** A request that changed nothing does not use up the allowance; an undone change does. */
const TRIAL_EDIT = "type='post_changed' AND payload ? 'before' AND NOT payload ? 'part' AND NOT payload->'before' ? 'brand'";

/** Null without an allowance to count. What was used for a business deleted since still counts. */
export async function trialLeft(ownerId: string, client: Queryable = pool): Promise<Trial | null> {
  if (!studioTrialEnabled()) return null;
  const { rows: [used] } = await client.query<{ posts: number; edits: number }>(
    `SELECT ((SELECT count(*) FROM studio_post WHERE owner_id=$1) + coalesce(sum((payload->>'posts')::int) FILTER (WHERE type='brand_deleted'),0))::int AS posts,
            (count(*) FILTER (WHERE ${TRIAL_EDIT}) + coalesce(sum((payload->>'edits')::int) FILTER (WHERE type='brand_deleted'),0))::int AS edits
       FROM studio_event WHERE owner_id=$1`, [ownerId]);
  return { postsLeft: Math.max(0, TRIAL_POSTS - used.posts), editsLeft: Math.max(0, TRIAL_EDITS - used.edits) };
}

export async function assertTrialEdit(ownerId: string) {
  if ((await trialLeft(ownerId))?.editsLeft === 0) throw trialExhausted();
}

/** The allowance covers one version and one design of a post, then changes by request. A failed step can still be started again. */
export function refuseTrialRedo(done: boolean) {
  if (done && studioTrialEnabled()) throw trialExhausted();
}

// ---------- Views ----------

/** What a browser may see of the slides: a design's markup never leaves the server. */
export function slidesView(slides: PostSlides | null): PostSlidesView | null {
  if (isPoster(slides)) {
    const { kind, assetIds, checks, stale, problem } = slides;
    const pictures = slides.slides.some(slide => slide.subject);
    return { kind, assetIds, ...(checks ? { checks } : {}), ...(stale ? { stale } : {}), ...(problem ? { problem } : {}), ...(pictures ? { pictures: true as const } : {}), texts: slides.slides.map(slide => slide.lines.map(line => line.text)) };
  }
  if (!isDesign(slides)) return slides;
  const { css, slides: markup, images, ...shown } = slides;
  const drawn = [css, ...markup].join("\n");
  const pictures = images.some(image => image.name.startsWith("picture-") && drawn.includes(`assets/${image.name}`));
  return { ...shown, ...(pictures ? { pictures: true as const } : {}), texts: slides.todo ? [] : markup.map(slideTexts) };
}

const listedPost = (post: Post): ListedPost => ({ ...post, slides: slidesView(post.slides) });

export async function postView(ownerId: string, postId: string): Promise<PostView> {
  await failInterruptedPosts(ownerId, postId);
  const post = await requirePost(ownerId, postId);
  const [messages, thinking, sources, versions, variants, assets, { redesigns, wordEdits }, { changes, undo }, trial] = await Promise.all([listMessages(ownerId, postId), isThinking(ownerId, postId), listSources(ownerId, { postId }), listVersions(ownerId, postId), listVariants(ownerId, postId), listAssets(ownerId, { postId }), slideChangesLeft(ownerId, postId), postChanges(ownerId, post), trialLeft(ownerId)]);
  return {
    ...listedPost(post), messages: messages.map(({ context: _context, handled: _handled, ...message }) => message), thinking, sources,
    versions: versions as PostView["versions"],
    variants, assets, slideChanges: { redesigns, wordEdits }, changes, canUndo: undo.length > 0, trial,
  };
}

export async function brandView(ownerId: string, brandId: string): Promise<BrandView> {
  await failInterruptedBrands(ownerId, brandId);
  return withReadingNotes(ownerId, await requireBrand(ownerId, brandId));
}

/** Adds the owner notes of the brand's latest analysis, kept on its `brand_analyzed` or `brand_analysis_short` event. */
export async function withReadingNotes(ownerId: string, brand: Brand): Promise<BrandView> {
  const { rows } = await pool.query(
    "SELECT payload->'ownerNotes' AS notes FROM studio_event WHERE owner_id=$1 AND brand_id=$2 AND type IN ('brand_analyzed','brand_analysis_short') ORDER BY created_at DESC, id DESC LIMIT 1",
    [ownerId, brand.id],
  );
  const notes: unknown = rows[0]?.notes;
  return { ...brand, readingNotes: Array.isArray(notes) ? notes.filter((note): note is string => typeof note === "string").slice(0, 20) : [] };
}
