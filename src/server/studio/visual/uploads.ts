import { imageTreatmentSchema, postImageUpdateSchema, type PostResponse } from "../../../shared/studio";
import { AppError, requireCondition } from "../../errors";
import type { StudioUser } from "../background";
import { MAX_UPLOAD_BYTES, prepareImage } from "../brand/images";
import { appendEvent, createAsset, getAsset, listAssets, postView, requirePost, updateAssetMeta } from "../store";

const MAX_POST_IMAGES = 6;
const ENVELOPE = 64 * 1024;
const BUSY = new Set(["generating", "rendering"]);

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

const cleanLabel = (value: string) => value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim();

/**
 * POST /api/studio/posts/:id/assets, multipart with `file`, `label` and `treatment` (photo or screenshot). The image is
 * validated and re-encoded by the onboarding image check, then stored as a post-scoped photo the planner can place.
 */
export async function uploadPostImage(user: StudioUser, postId: string, request: Request): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  requireCondition(!BUSY.has(post.status), "invalid_state", "Wait until the current step finishes before adding images.", 409);
  const type = request.headers.get("content-type") ?? "";
  requireCondition(/^multipart\/form-data;\s*boundary=/iu.test(type), "invalid_input", "Send the image as a multipart form.", 415);
  const raw = await boundedBody(request, MAX_UPLOAD_BYTES + ENVELOPE);
  const form = await new Response(new Uint8Array(raw), { headers: { "content-type": type } }).formData().catch(() => { throw new AppError("invalid_input", "The upload could not be read."); });
  const file = form.get("file");
  const label = cleanLabel(String(form.get("label") ?? ""));
  const treatment = imageTreatmentSchema.safeParse(form.get("treatment") ?? "photo");
  requireCondition(file instanceof Blob && file.size > 0, "invalid_input", "Choose an image to upload.");
  requireCondition(label.length >= 2 && label.length <= 120, "invalid_input", "Say in a few words what the image shows (up to 120 characters).");
  requireCondition(treatment.success, "invalid_input", "Say whether the image is a photo or a screenshot.");
  const existing = (await listAssets(user.id, { postId })).filter(asset => asset.kind === "photo" && !asset.meta.hidden);
  requireCondition(existing.length < MAX_POST_IMAGES, "too_many_assets", `A post can hold up to ${MAX_POST_IMAGES} images; remove one first.`, 409);

  const prepared = await prepareImage(Buffer.from(await file.arrayBuffer()), "photo");
  const asset = await createAsset(user.id, { postId, kind: "photo", contentType: prepared.contentType, bytes: prepared.bytes, meta: { width: prepared.width, height: prepared.height, label, source: "upload", treatment: treatment.data } });
  await appendEvent(user.id, { postId, type: "post_image_uploaded", payload: { assetId: asset.id, treatment: treatment.data, width: prepared.width, height: prepared.height } });
  return { post: await postView(user.id, postId) };
}

/** PATCH /api/studio/posts/:id/assets with `{ assetId, label?, hidden? }`: relabels a post image or leaves it off the slides. */
export async function updatePostImage(user: StudioUser, postId: string, input: unknown): Promise<PostResponse> {
  const { assetId, ...patch } = postImageUpdateSchema.parse(input);
  const asset = await getAsset(user.id, assetId);
  requireCondition(asset?.postId === postId && (asset.kind === "photo" || asset.kind === "illustration"), "not_found", "That image does not exist.", 404);
  await updateAssetMeta(user.id, assetId, { ...(patch.label !== undefined ? { label: cleanLabel(patch.label) || "Image" } : {}), ...(patch.hidden !== undefined ? { hidden: patch.hidden } : {}) });
  await appendEvent(user.id, { postId, type: "post_image_updated", payload: { assetId, hidden: patch.hidden ?? null, relabelled: patch.label !== undefined } });
  return { post: await postView(user.id, postId) };
}
