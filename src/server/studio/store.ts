import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PoolClient } from "pg";
import { pool, transaction } from "../db";
import { AppError } from "../errors";
import {
  angleSchema, answerSchema, assetMetaSchema, brandBriefSchema, brandExampleSchema, brandFactSchema, brandKitSchema, brandSchema,
  critiqueSpanSchema, draftSchema, eventSchema, postSchema, questionSchema, slidePlanSchema, stepErrorSchema, variantSchema,
  type Angle, type Answer, type Asset, type AssetContentType, type AssetKind, type AssetMeta, type Brand, type BrandBrief,
  type BrandExample, type BrandFact, type BrandKit, type BrandStatus, type CritiqueSpan, type Draft, type Language, type Platform,
  type Post, type PostJob, type PostStatus, type PostView, type Question, type SlidePlan, type StepError, type StudioEvent, type Variant,
} from "../../shared/studio";

type Row = Record<string, unknown>;
type Queryable = Pick<PoolClient, "query">;

const iso = (value: unknown) => (value as Date).toISOString();
const notFound = () => new AppError("not_found", "That item does not exist.", 404);
const invalidState = (status: string) => new AppError("invalid_state", `This step is not available while the item is ${status.replaceAll("_", " ")}.`, 409);

// ---------- Brands ----------

function brandFromRow(row: Row): Brand {
  return brandSchema.parse({
    id: row.id, name: row.name, website: row.website, language: row.language, facts: row.facts, examples: row.examples,
    brief: row.brief, kit: row.kit, status: row.status, error: row.error, canned: row.canned,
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

export async function listBrands(ownerId: string): Promise<Brand[]> {
  const { rows } = await pool.query("SELECT * FROM studio_brand WHERE owner_id=$1 ORDER BY created_at DESC", [ownerId]);
  return rows.map(brandFromRow);
}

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
  brief: BrandBrief | null; kit: BrandKit | null; status: BrandStatus; error: StepError | null; canned: boolean;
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
} as const;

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

/** Applies the patch only while the brand is in one of `from`; otherwise throws invalid_state (or not_found for another owner's row). */
export async function updateBrand(ownerId: string, brandId: string, patch: BrandPatch, from?: readonly BrandStatus[]): Promise<Brand> {
  const { sets, values } = assignments(patch, brandColumns);
  const guard = from ? ` AND status = ANY($${values.length + 3}::text[])` : "";
  const { rows: [row] } = await pool.query(
    `UPDATE studio_brand SET ${[...sets, "updated_at=now()"].join(",")} WHERE id=$1 AND owner_id=$2${guard} RETURNING *`,
    [brandId, ownerId, ...values, ...(from ? [from] : [])],
  );
  if (row) return brandFromRow(row);
  throw invalidState((await requireBrand(ownerId, brandId)).status);
}

// ---------- Posts ----------

function postFromRow(row: Row): Post {
  return postSchema.parse({
    id: row.id, brandId: row.brand_id, platform: row.platform, job: row.job, idea: row.idea, status: row.status,
    questions: row.questions, answers: row.answers, angles: row.angles, chosenVariantId: row.chosen_variant_id,
    finalText: row.final_text, slides: row.slides, error: row.error, canned: row.canned, withPictures: row.with_pictures ?? true,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  });
}

export type NewPost = { brandId: string; platform: Platform; job: PostJob; idea: string };

export async function createPost(ownerId: string, input: NewPost): Promise<Post> {
  await requireBrand(ownerId, input.brandId);
  const { rows: [row] } = await pool.query(
    "INSERT INTO studio_post(id,owner_id,brand_id,platform,job,idea) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
    [randomUUID(), ownerId, input.brandId, input.platform, input.job, input.idea],
  );
  return postFromRow(row);
}

export async function listPosts(ownerId: string, brandId?: string): Promise<Post[]> {
  const { rows } = brandId
    ? await pool.query("SELECT * FROM studio_post WHERE owner_id=$1 AND brand_id=$2 ORDER BY updated_at DESC LIMIT 200", [ownerId, brandId])
    : await pool.query("SELECT * FROM studio_post WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 200", [ownerId]);
  return rows.map(postFromRow);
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
  finalText: string | null; slides: SlidePlan | null; error: StepError | null; canned: boolean; withPictures: boolean;
}>;

const postColumns = {
  status: (value: unknown) => value,
  questions: (value: unknown) => JSON.stringify(questionSchema.array().parse(value)),
  answers: (value: unknown) => JSON.stringify(answerSchema.array().parse(value)),
  angles: (value: unknown) => JSON.stringify(angleSchema.array().parse(value)),
  chosenVariantId: (value: unknown) => value,
  finalText: (value: unknown) => value,
  slides: (value: unknown) => (value === null ? null : JSON.stringify(slidePlanSchema.parse(value))),
  error: (value: unknown) => (value === null ? null : JSON.stringify(stepErrorSchema.parse(value))),
  canned: (value: unknown) => value,
  withPictures: (value: unknown) => Boolean(value),
} as const;
const postColumnNames = { chosenVariantId: "chosen_variant_id", finalText: "final_text", withPictures: "with_pictures" };

/** Applies the patch only while the post is in one of `from`; otherwise throws invalid_state (or not_found for another owner's row). */
export async function updatePost(ownerId: string, postId: string, patch: PostPatch, from?: readonly PostStatus[]): Promise<Post> {
  const { sets, values } = assignments(patch, postColumns, postColumnNames);
  const guard = from ? ` AND status = ANY($${values.length + 3}::text[])` : "";
  const { rows: [row] } = await pool.query(
    `UPDATE studio_post SET ${[...sets, "updated_at=now()"].join(",")} WHERE id=$1 AND owner_id=$2${guard} RETURNING *`,
    [postId, ownerId, ...values, ...(from ? [from] : [])],
  );
  if (row) return postFromRow(row);
  throw invalidState((await requirePost(ownerId, postId)).status);
}

/** A post left generating or rendering by a stopped server becomes failed, so the user can start the step again. */
export async function failInterruptedPost(ownerId: string, postId: string, olderThanSeconds = 600) {
  await pool.query(
    `UPDATE studio_post SET status='failed', error=jsonb_build_object('step', CASE status WHEN 'rendering' THEN 'render' ELSE 'generate' END, 'code', 'interrupted', 'message', 'This step stopped before it finished. Start it again.'), updated_at=now()
     WHERE id=$1 AND owner_id=$2 AND status IN ('generating','rendering') AND updated_at < now() - make_interval(secs => $3)`,
    [postId, ownerId, olderThanSeconds],
  );
}

export async function failInterruptedBrand(ownerId: string, brandId: string, olderThanSeconds = 600) {
  await pool.query(
    `UPDATE studio_brand SET status='failed', error=jsonb_build_object('step','analyze','code','interrupted','message','The analysis stopped before it finished. Start it again.'), updated_at=now()
     WHERE id=$1 AND owner_id=$2 AND status='analyzing' AND updated_at < now() - make_interval(secs => $3)`,
    [brandId, ownerId, olderThanSeconds],
  );
}

// ---------- Variants ----------

function variantFromRow(row: Row): Variant {
  return variantSchema.parse({
    id: row.id, postId: row.post_id, position: row.position, angle: row.angle, draft: row.draft, spans: row.spans,
    text: row.text, canned: row.canned, createdAt: iso(row.created_at),
  });
}

export type NewVariant = { angle: Angle; draft: Draft; spans: CritiqueSpan[]; text: string; canned: boolean };

/** Supersedes the post's current variants and stores the new set in one transaction. */
export async function replaceVariants(ownerId: string, postId: string, variants: NewVariant[]): Promise<Variant[]> {
  return transaction(async client => {
    const { rowCount } = await client.query("SELECT 1 FROM studio_post WHERE id=$1 AND owner_id=$2 FOR UPDATE", [postId, ownerId]);
    if (!rowCount) throw notFound();
    await client.query("UPDATE studio_variant SET superseded_at=now() WHERE post_id=$1 AND owner_id=$2 AND superseded_at IS NULL", [postId, ownerId]);
    const stored: Variant[] = [];
    for (const [position, variant] of variants.entries()) {
      const { rows: [row] } = await client.query(
        "INSERT INTO studio_variant(id,owner_id,post_id,position,angle,draft,spans,text,canned) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",
        [randomUUID(), ownerId, postId, position, JSON.stringify(angleSchema.parse(variant.angle)), JSON.stringify(draftSchema.parse(variant.draft)), JSON.stringify(critiqueSpanSchema.array().parse(variant.spans)), variant.text, variant.canned],
      );
      stored.push(variantFromRow(row));
    }
    return stored;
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

export async function updateVariant(ownerId: string, variantId: string, patch: Partial<Pick<NewVariant, "draft" | "spans" | "text">>): Promise<Variant> {
  const { sets, values } = assignments(patch, {
    draft: value => JSON.stringify(draftSchema.parse(value)),
    spans: value => JSON.stringify(critiqueSpanSchema.array().parse(value)),
    text: value => value,
  });
  const { rows: [row] } = await pool.query(`UPDATE studio_variant SET ${[...sets, "updated_at=now()"].join(",")} WHERE id=$1 AND owner_id=$2 RETURNING *`, [variantId, ownerId, ...values]);
  if (!row) throw notFound();
  return variantFromRow(row);
}

// ---------- Assets ----------

const EXTENSIONS: Record<AssetContentType, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg",
  "application/pdf": "pdf", "application/zip": "zip", "text/plain; charset=utf-8": "txt",
};
const STORAGE_KEY = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(png|jpg|webp|svg|pdf|zip|txt)$/u;

export function studioAssetRoot() {
  return path.resolve(process.env.KELY_STUDIO_ASSET_ROOT ?? ".local/studio-assets");
}

function assetFromRow(row: Row): Asset {
  return {
    id: row.id as string, postId: (row.post_id as string | null) ?? null, brandId: (row.brand_id as string | null) ?? null,
    kind: row.kind as AssetKind, contentType: row.content_type as AssetContentType, sizeBytes: Number(row.size_bytes),
    meta: assetMetaSchema.parse(row.meta), url: `/api/studio/assets/${row.id}`, createdAt: iso(row.created_at),
  };
}

export type NewAsset = { postId?: string | null; brandId?: string | null; kind: AssetKind; contentType: AssetContentType; bytes: Buffer; meta?: AssetMeta };

export async function createAsset(ownerId: string, input: NewAsset): Promise<Asset> {
  if (input.bytes.byteLength === 0) throw new Error("An asset needs content.");
  if (!input.postId && !input.brandId) throw new Error("An asset belongs to a post or a brand.");
  if (input.postId) await requirePost(ownerId, input.postId);
  if (input.brandId) await requireBrand(ownerId, input.brandId);
  const id = randomUUID();
  const storageKey = `${id}.${EXTENSIONS[input.contentType]}`;
  const root = studioAssetRoot();
  await mkdir(root, { recursive: true, mode: 0o700 });
  await writeFile(path.join(root, storageKey), input.bytes, { flag: "wx", mode: 0o600 });
  const { rows: [row] } = await pool.query(
    "INSERT INTO studio_asset(id,owner_id,post_id,brand_id,kind,content_type,storage_key,size_bytes,sha256,meta) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
    [id, ownerId, input.postId ?? null, input.brandId ?? null, input.kind, input.contentType, storageKey, input.bytes.byteLength, createHash("sha256").update(input.bytes).digest("hex"), JSON.stringify(assetMetaSchema.parse(input.meta ?? {}))],
  );
  return assetFromRow(row);
}

export async function listAssets(ownerId: string, scope: { postId: string } | { brandId: string }): Promise<Asset[]> {
  const { rows } = "postId" in scope
    ? await pool.query("SELECT * FROM studio_asset WHERE owner_id=$1 AND post_id=$2 ORDER BY created_at, id", [ownerId, scope.postId])
    : await pool.query("SELECT * FROM studio_asset WHERE owner_id=$1 AND brand_id=$2 ORDER BY created_at, id", [ownerId, scope.brandId]);
  return rows.map(assetFromRow);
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

export async function readAssetBytes(ownerId: string, assetId: string): Promise<{ asset: Asset; bytes: Buffer }> {
  const { rows: [row] } = await pool.query("SELECT * FROM studio_asset WHERE id=$1 AND owner_id=$2", [assetId, ownerId]);
  if (!row) throw notFound();
  const key = row.storage_key as string;
  if (!STORAGE_KEY.test(key)) throw new Error("Invalid studio storage key.");
  const bytes = await readFile(path.join(studioAssetRoot(), key));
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

function eventFromRow(row: Row): StudioEvent {
  return eventSchema.parse({ id: row.id, postId: row.post_id ?? null, brandId: row.brand_id ?? null, type: row.type, payload: row.payload, createdAt: iso(row.created_at) });
}

export async function listEvents(ownerId: string, scope: { postId: string } | { brandId: string }): Promise<StudioEvent[]> {
  const { rows } = "postId" in scope
    ? await pool.query("SELECT * FROM studio_event WHERE owner_id=$1 AND post_id=$2 ORDER BY created_at, id", [ownerId, scope.postId])
    : await pool.query("SELECT * FROM studio_event WHERE owner_id=$1 AND brand_id=$2 ORDER BY created_at, id", [ownerId, scope.brandId]);
  return rows.map(eventFromRow);
}

// ---------- Views ----------

export async function postView(ownerId: string, postId: string): Promise<PostView> {
  await failInterruptedPost(ownerId, postId);
  const post = await requirePost(ownerId, postId);
  const [variants, assets] = await Promise.all([listVariants(ownerId, postId), listAssets(ownerId, { postId })]);
  return { ...post, variants, assets };
}

export async function brandView(ownerId: string, brandId: string): Promise<Brand> {
  await failInterruptedBrand(ownerId, brandId);
  return requireBrand(ownerId, brandId);
}
