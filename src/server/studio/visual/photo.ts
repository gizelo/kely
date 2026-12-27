import type { Asset, Brand } from "../../../shared/studio";
import { AppError } from "../../errors";
import { logFailure } from "../background";
import { studioImagesLive } from "../env";
import { cutOut } from "../media/cutout";
import { oneLine } from "../media/images";
import { lighten } from "../media/light";
import { cutAlong, editFrame, onScene, type Frame } from "../media/subject";
import { callImageModel } from "../openai";
import { isBudgetStop } from "../spend";
import { createAsset, listAssets, readAssetBytes, StaleRun } from "../store";
import { createIllustration } from "./illustration";

/** What a picture sent with a request is for. Only `place` and `illustrate` put something on a slide. */
export type PhotoUse =
  | { as: "place"; cut?: boolean; scene?: string; lighten?: boolean }
  | { as: "illustrate"; subject: string }
  | { as: "example" | "shown" };

type Ids = { ownerId: string; postId: string };

export const CUT_PROMPT = [
  "Extract the main subject of the input photo (the product, or the person or people, with everything they hold or wear) and isolate it on a fully transparent background.",
  "Keep the subject exactly as it is in the photo: same position in the frame, same size, same crop, same angle, geometry, colours, light, faces and label text. Do not retouch, complete, move or redraw anything.",
  "Everything that is not the subject is transparent: no backdrop, checkerboard, scenery, surface, shadow, glow or outline.",
].join(" ");

export const scenePrompt = (scene: string) => [
  `Replace only the background of this photo. New background, as a short description: "${oneLine(scene.replace(/["<>{}[\]]/gu, " ")).slice(0, 200)}".`,
  "Keep the main subject exactly as it is: same position in the frame, same size, crop, angle, geometry, colours, light, faces and label text. Give it a natural contact shadow where it stands.",
  "The background is a believable photographic setting, quieter and softer than the subject. No text, letters, logos, people or further products in it, and no real place, landmark or building anyone could recognise.",
].join(" ");

/** Asks the image model for a version of the photo. A failure leaves the photo as it was; a spending limit does not. */
async function edited({ ownerId, postId }: Ids, step: string, frame: Frame, prompt: string, transparent: boolean): Promise<Buffer | null> {
  try {
    return (await callImageModel({ step, prompt, ownerId, postId, source: { ...frame, transparent }, canned: async () => frame.bytes })).bytes;
  } catch (error) {
    if (error instanceof StaleRun || isBudgetStop(error)) throw error;
    logFailure("editing a photo", { step, postId }, error);
    return null;
  }
}

type Cut = Frame & { whole?: Buffer };

/** The subject in its own pixels. Without the image model only a flat ground can be taken off. */
async function cutSubject(ids: Ids, photo: Buffer): Promise<Cut | null> {
  const frame = studioImagesLive() ? await editFrame(photo) : null;
  const made = frame && await edited(ids, "photo_cutout", frame, CUT_PROMPT, true);
  return (made && await cutAlong(photo, made)) || cutOut(photo);
}

async function inScene(ids: Ids, photo: Buffer, scene: string): Promise<Frame | null> {
  const frame = await editFrame(photo);
  const cut = frame && await cutSubject(ids, photo);
  if (!frame || !cut?.whole) return null;
  const made = await edited(ids, "photo_scene", frame, scenePrompt(scene), false);
  return made && onScene(cut.whole, made);
}

/** The picture that goes on the slide, and what Kely has to tell the owner about it. */
export async function pictureFor(ownerId: string, brand: Brand, photo: Asset, use: Extract<PhotoUse, { as: "place" | "illustrate" }>): Promise<{ asset: Asset; note?: string }> {
  const postId = photo.postId!;
  if (use.as === "illustrate") return { asset: (await createIllustration(ownerId, postId, brand, brand.kit?.look ?? "editorial", use.subject, "change_illustration")).asset };
  const scene = use.scene?.trim();
  if (scene && !studioImagesLive()) throw new AppError("illustration_off", "I can’t make new backgrounds here yet. I can place your photo as it is, or cut out what is on it when the background is plain.", 409);
  const brighter = Boolean(use.lighten) && photo.meta.treatment !== "screenshot";
  if (!use.cut && !scene && !brighter) return { asset: photo };
  // A new background is asked for in words, so it is made anew each time.
  const made = scene ? undefined : (await listAssets(ownerId, { postId })).find(asset => asset.meta.from === photo.id && !asset.meta.newBackground && Boolean(asset.meta.cutout) === Boolean(use.cut) && Boolean(asset.meta.lightened) === brighter);
  if (made) return { asset: made };
  const original = (await readAssetBytes(ownerId, photo.id)).bytes;
  const lit = brighter ? await lighten(original) : null;
  const start = lit?.bytes ?? original;
  const cut = use.cut ? await cutSubject({ ownerId, postId }, start) : null;
  const placed = scene ? await inScene({ ownerId, postId }, start, scene) : null;
  const note = use.cut && !cut ? "I couldn’t cut it out cleanly without changing what is on it, so I kept the whole photo."
    : scene && !placed ? "I couldn’t change the background without changing what is on the photo, so I kept the whole photo." : undefined;
  const result = cut ?? placed ?? lit;
  if (!result) return { asset: photo, note };
  const { width, height, bytes } = result;
  const asset = await createAsset(ownerId, {
    postId, kind: "photo", contentType: cut ? "image/webp" : "image/jpeg", bytes,
    meta: { width, height, label: photo.meta.label, labelBy: photo.meta.labelBy, source: "upload", treatment: photo.meta.treatment, from: photo.id, ...(cut ? { cutout: true as const } : {}), ...(placed ? { newBackground: true as const } : {}), ...(brighter ? { lightened: true as const } : {}) },
  });
  return { asset, note };
}
