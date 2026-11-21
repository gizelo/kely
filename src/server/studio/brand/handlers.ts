import type { AnalyzeBrandRequest, Asset, AssetResponse, Brand, BrandResponse, UpdateAssetRequest } from "../../../shared/studio";
import { AppError, requireCondition } from "../../errors";
import { newRunId, runBrandStepInBackground, startableFrom, type StudioUser } from "../background";
import { appendEvent, brandView, createAsset, getAsset, listAssets, requireBrand, updateAssetMeta, updateBrand } from "../store";
import { runAnalysis, withStyle } from "./analyze";
import { MAX_UPLOAD_BYTES, prepareImage, type ImagePurpose } from "./images";

/**
 * POST /api/studio/brands/:id/analyze. Moves the brand to `analyzing` and returns at once; the analysis reads the
 * site, checks every quote, extracts the kit and writes the brief in the background, ending in `review` or `failed`.
 */
export async function analyzeBrand(user: StudioUser, brandId: string, input: AnalyzeBrandRequest): Promise<BrandResponse> {
  const current = await requireBrand(user.id, brandId);
  const from = startableFrom(current, ["draft", "review", "ready"], "analyze");
  const runId = newRunId();
  await updateBrand(user.id, brandId, { status: "analyzing", runId, error: null, ...(input.style ? { kit: withStyle(current, input.style) } : {}) }, from);
  void runBrandStepInBackground(user.id, brandId, runId, () => runAnalysis(user.id, brandId, { runId }));
  return { brand: await brandView(user.id, brandId) };
}

const LIMITS: Record<ImagePurpose, number> = { logo: 5, photo: 12 };
const ENVELOPE = 64 * 1024;

async function boundedBody(request: Request, limit: number) {
  requireCondition((Number(request.headers.get("content-length")) || 0) <= limit, "body_too_large", "Images can be at most 10 MB.", 413);
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (reader) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > limit) { await reader.cancel(); throw new AppError("body_too_large", "Images can be at most 10 MB.", 413); }
    chunks.push(chunk.value);
  }
  return Buffer.concat(chunks);
}

export type BrandAssetResponse = { asset: Asset; brand: Brand };

/**
 * POST /api/studio/brands/:id/assets, multipart with `kind` (logo or photo) and `file`. The file is checked by
 * signature, size and pixel count and re-encoded before it is stored; an uploaded logo replaces the kit's logo.
 */
export async function uploadBrandAsset(user: StudioUser, brandId: string, request: Request): Promise<BrandAssetResponse> {
  const brand = await requireBrand(user.id, brandId);
  const type = request.headers.get("content-type") ?? "";
  requireCondition(/^multipart\/form-data;\s*boundary=/iu.test(type), "invalid_input", "Send the image as a multipart form.", 415);
  const raw = await boundedBody(request, MAX_UPLOAD_BYTES + ENVELOPE);
  const form = await new Response(new Uint8Array(raw), { headers: { "content-type": type } }).formData().catch(() => { throw new AppError("invalid_input", "The upload could not be read."); });
  const kind = form.get("kind");
  const file = form.get("file");
  requireCondition(kind === "logo" || kind === "photo", "invalid_input", "Say whether the image is a logo or a photo.");
  requireCondition(file instanceof Blob && file.size > 0, "invalid_input", "Choose an image to upload.");
  const existing = (await listAssets(user.id, { brandId })).filter(asset => asset.kind === kind && (asset.meta.label === "upload" || asset.meta.source === "upload"));
  requireCondition(existing.length < LIMITS[kind], "too_many_assets", kind === "logo" ? "This brand already has several uploaded logos; the latest one is used." : `A brand can hold up to ${LIMITS.photo} photos.`, 409);

  const prepared = await prepareImage(Buffer.from(await file.arrayBuffer()), kind);
  // Logos keep label "upload", which chooseLogo reads; a photo's label is free for the owner to describe it.
  const meta = kind === "logo" ? { label: "upload" } : { source: "upload" as const };
  const asset = await createAsset(user.id, { brandId, kind, contentType: prepared.contentType, bytes: prepared.bytes, meta: { width: prepared.width, height: prepared.height, ...meta } });
  let updated = brand;
  if (kind === "logo" && brand.kit) {
    const lightOnly = prepared.contentType !== "image/svg+xml" || !prepared.singleColour;
    const origin = brand.kit.origin ? { ...brand.kit.origin, logo: "upload" as const } : undefined;
    updated = await updateBrand(user.id, brandId, { kit: { ...brand.kit, logo: { ...brand.kit.logo, assetId: asset.id, lightOnly }, ...(origin ? { origin } : {}) } }, ["review", "ready", "failed"])
      .catch(error => { if (error instanceof AppError && error.code === "invalid_state") return brand; throw error; });
  }
  await appendEvent(user.id, { brandId, type: "brand_asset_uploaded", payload: { kind, assetId: asset.id, contentType: asset.contentType, width: prepared.width, height: prepared.height } });
  return { asset, brand: updated };
}

/** PATCH /api/studio/assets/:id. Relabels or hides a brand photo or site image; hidden images stay stored but are left off slides. */
export async function updateBrandAsset(user: StudioUser, assetId: string, input: UpdateAssetRequest): Promise<AssetResponse> {
  const asset = await getAsset(user.id, assetId);
  requireCondition(asset?.brandId && (asset.kind === "photo" || asset.kind === "image"), "not_found", "That item does not exist.", 404);
  const updated = await updateAssetMeta(user.id, assetId, {
    ...(input.label !== undefined ? { label: input.label.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim() || "Image", labelBy: "owner" as const } : {}),
    ...(input.hidden !== undefined ? { hidden: input.hidden, hiddenBy: "owner" as const, hiddenReason: undefined } : {}),
  });
  await appendEvent(user.id, { brandId: asset.brandId, type: "brand_asset_updated", payload: { assetId, kind: asset.kind, hidden: updated.meta.hidden ?? false, relabelled: input.label !== undefined } });
  return { asset: updated };
}
