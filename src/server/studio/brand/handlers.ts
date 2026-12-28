import type { AnalyzeBrandRequest, Asset, AssetResponse, Brand, BrandKit, BrandResponse, BrandStatus, BrandView, UpdateAssetRequest, UpdateBrandRequest } from "../../../shared/studio";
import { AppError, requireCondition } from "../../errors";
import { newRunId, runBrandStepInBackground, startableFrom, startProgress, type StudioUser } from "../background";
import { appendEvent, brandView, createAsset, getAsset, listAssets, profileOf, requireBrand, updateAssetMeta, updateBrand, withReadingNotes, type BrandPatch, type Profile } from "../store";
import { runAnalysis, withStyle } from "./analyze";
import { identityOrigin } from "./identity";
import { buildKit } from "./kit";
import { translateProfile } from "./profile";
import { assertUploadRoom, MAX_UPLOAD_BYTES, oneLine, prepareImage, type ImagePurpose } from "../media/images";
import { readForm } from "../request";

/**
 * POST /api/studio/brands/:id/analyze. Moves the brand to `analyzing` and returns at once; the analysis reads the
 * site, checks every quote, extracts the kit and writes the brief in the background, ending in `ready` or `failed`.
 */
export async function analyzeBrand(user: StudioUser, brandId: string, input: AnalyzeBrandRequest): Promise<BrandResponse> {
  const current = await requireBrand(user.id, brandId);
  const from = startableFrom(current, ["draft", "ready"], "analyze");
  const runId = newRunId();
  const keep = current.status === "ready";
  const progress = startProgress("analyze", keep ? { counts: { was_ready: 1 } } : {});
  await updateBrand(user.id, brandId, { status: "analyzing", runId, error: null, progress, ...(input.style ? { kit: withStyle(current, input.style) } : {}) }, from);
  void runBrandStepInBackground(user.id, brandId, runId, () => runAnalysis(user.id, brandId, { runId, keepOnShortfall: keep }), { progress, keep });
  return { brand: await brandView(user.id, brandId) };
}

/**
 * The kit a PATCH stores, or null to leave it. A name or language the owner changes becomes theirs, and one that already
 * is theirs stays theirs whatever copy of the kit the client sends, so a stale tab cannot hand it back to the site.
 */
export function ownedIdentity(current: Brand, patch: UpdateBrandRequest): BrandKit | null {
  const owners = identityOrigin(current);
  const nameChanged = patch.name !== undefined && patch.name !== current.name;
  const languageChanged = patch.language !== undefined && patch.language !== current.language;
  if (!patch.kit && !nameChanged && !languageChanged) return null;
  const fresh = buildKit({ name: current.name, website: current.website, language: current.language, probe: null, logo: null });
  const kit = patch.kit ?? current.kit ?? fresh;
  const origin = kit.origin ?? fresh.origin!;
  return {
    ...kit,
    origin: {
      ...origin,
      ...(nameChanged || owners.name === "user" ? { name: "user" as const } : current.kit?.origin?.name ? { name: current.kit.origin.name } : {}),
      ...(languageChanged || owners.language === "user" ? { language: "user" as const } : current.kit?.origin?.language ? { language: current.kit.origin.language } : {}),
    },
  };
}

/**
 * PATCH /api/studio/brands/:id. Name, website, language, facts and examples can change at any time but during a reading;
 * the brief and kit only after one. A new language takes the whole profile with it.
 */
export async function updateBrandDetails(user: StudioUser, brandId: string, input: UpdateBrandRequest): Promise<BrandResponse> {
  const current = await requireBrand(user.id, brandId);
  const from: BrandStatus[] = input.brief || input.kit ? ["ready"] : ["draft", "ready", "failed"];
  const next = { ...current, ...input };
  const translated = input.language && input.language !== current.language && next.brief && from.includes(current.status)
    ? await translateProfile(user.id, brandId, { ...profileOf(next), language: current.language }, input.language) : null;
  const kit = ownedIdentity(current, input);
  const brand = await updateBrand(user.id, brandId, { ...input, ...(translated ? { facts: translated.facts, brief: translated.brief } : {}), ...(kit ? { kit } : {}) }, from);
  return { brand: await withReadingNotes(user.id, brand) };
}

/** The patch that stores a changed profile. */
export function profilePatch(brand: Brand, { style, ...profile }: Profile): BrandPatch {
  const kit = ownedIdentity(brand, { name: profile.name, language: profile.language }) ?? brand.kit;
  return { ...profile, ...(kit && (style || kit !== brand.kit) ? { kit: { ...kit, ...(style ? { style } : {}) } } : {}) };
}

const LIMITS: Record<Exclude<ImagePurpose, "site">, number> = { logo: 5, photo: 12 };

export type BrandAssetResponse = { asset: Asset; brand: BrandView };

/**
 * POST /api/studio/brands/:id/assets, multipart with `kind` (logo or photo) and `file`. The file is checked by
 * signature, size and pixel count and re-encoded before it is stored; an uploaded logo replaces the kit's logo.
 */
export async function uploadBrandAsset(user: StudioUser, brandId: string, request: Request): Promise<BrandAssetResponse> {
  const brand = await requireBrand(user.id, brandId);
  const form = await readForm(request, MAX_UPLOAD_BYTES);
  const kind = form.get("kind");
  const file = form.get("file");
  requireCondition(kind === "logo" || kind === "photo", "invalid_input", "Say whether the image is a logo or a photo.");
  requireCondition(file instanceof Blob && file.size > 0, "invalid_input", "Choose an image to upload.");
  const existing = (await listAssets(user.id, { brandId })).filter(asset => asset.kind === kind && asset.meta.source === "upload");
  requireCondition(existing.length < LIMITS[kind], "too_many_assets", kind === "logo" ? "This brand already has several uploaded logos; the latest one is used." : `A brand can hold up to ${LIMITS.photo} photos.`, 409);

  const prepared = await prepareImage(Buffer.from(await file.arrayBuffer()), kind);
  await assertUploadRoom(user.id, prepared.bytes.length);
  const asset = await createAsset(user.id, { brandId, kind, contentType: prepared.contentType, bytes: prepared.bytes, meta: { width: prepared.width, height: prepared.height, source: "upload" } });
  let updated = brand;
  if (kind === "logo" && brand.kit) {
    const lightOnly = prepared.contentType !== "image/svg+xml" || !prepared.singleColour;
    const origin = brand.kit.origin ? { ...brand.kit.origin, logo: "upload" as const } : undefined;
    updated = await updateBrand(user.id, brandId, { kit: { ...brand.kit, logo: { ...brand.kit.logo, assetId: asset.id, lightOnly }, ...(origin ? { origin } : {}) } }, ["ready", "failed"])
      .catch(error => { if (error instanceof AppError && error.code === "invalid_state") return brand; throw error; });
  }
  await appendEvent(user.id, { brandId, type: "brand_asset_uploaded", payload: { kind, assetId: asset.id, contentType: asset.contentType, width: prepared.width, height: prepared.height } });
  return { asset, brand: await withReadingNotes(user.id, updated) };
}

/**
 * PATCH /api/studio/assets/:id. Relabels or hides a brand photo or site image (hidden ones stay stored but are left off
 * slides), or takes one of the owner's published-post images out of the style reading.
 */
export async function updateBrandAsset(user: StudioUser, assetId: string, input: UpdateAssetRequest): Promise<AssetResponse> {
  const asset = await getAsset(user.id, assetId);
  requireCondition(asset?.brandId && (asset.kind === "photo" || asset.kind === "image" || asset.kind === "reference"), "not_found", "That item does not exist.", 404);
  const updated = await updateAssetMeta(user.id, assetId, {
    ...(input.label !== undefined ? { label: oneLine(input.label) || "Image", labelBy: "owner" as const } : {}),
    ...(input.hidden !== undefined ? { hidden: input.hidden, hiddenBy: "owner" as const, hiddenReason: undefined } : {}),
  });
  await appendEvent(user.id, { brandId: asset.brandId, type: "brand_asset_updated", payload: { assetId, kind: asset.kind, hidden: updated.meta.hidden ?? false, relabelled: input.label !== undefined } });
  return { asset: updated };
}
