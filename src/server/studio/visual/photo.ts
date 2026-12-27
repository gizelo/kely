import type { Asset, Brand } from "../../../shared/studio";
import { cutOut } from "../media/cutout";
import { lighten } from "../media/light";
import { createAsset, listAssets, readAssetBytes } from "../store";
import { createIllustration } from "./illustration";

/** What a picture sent with a request is for. Only `place` and `illustrate` put something on a slide. */
export type PhotoUse =
  | { as: "place"; cut?: boolean; lighten?: boolean }
  | { as: "illustrate"; subject: string }
  | { as: "example" | "shown" };

/** The picture that goes on the slide, and what Kely has to tell the owner about it. */
export async function pictureFor(ownerId: string, brand: Brand, photo: Asset, use: Extract<PhotoUse, { as: "place" | "illustrate" }>): Promise<{ asset: Asset; note?: string }> {
  const postId = photo.postId!;
  if (use.as === "illustrate") return { asset: (await createIllustration(ownerId, postId, brand, brand.kit?.look ?? "editorial", use.subject, "change_illustration")).asset };
  const brighter = Boolean(use.lighten) && photo.meta.treatment !== "screenshot";
  if (!use.cut && !brighter) return { asset: photo };
  const made = (await listAssets(ownerId, { postId })).find(asset => asset.meta.from === photo.id && Boolean(asset.meta.cutout) === Boolean(use.cut) && Boolean(asset.meta.lightened) === brighter);
  if (made) return { asset: made };
  const original = (await readAssetBytes(ownerId, photo.id)).bytes;
  const lit = brighter ? await lighten(original) : null;
  const cut = use.cut ? await cutOut(lit?.bytes ?? original) : null;
  const note = use.cut && !cut ? "The background is too busy for me to cut out cleanly, so I kept the whole photo." : undefined;
  const result = cut ?? lit;
  if (!result) return { asset: photo, note };
  const { width, height, bytes } = result;
  const asset = await createAsset(ownerId, {
    postId, kind: "photo", contentType: cut ? "image/webp" : "image/jpeg", bytes,
    meta: { width, height, label: photo.meta.label, labelBy: photo.meta.labelBy, source: "upload", treatment: photo.meta.treatment, from: photo.id, ...(cut ? { cutout: true as const } : {}), ...(brighter ? { lightened: true as const } : {}) },
  });
  return { asset, note };
}
