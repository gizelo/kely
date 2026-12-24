import sharp from "sharp";
import { z } from "zod";
import type { ModelContentPart } from "../openai";

export const visionOutputSchema = z.object({
  images: z.array(z.object({ id: z.string(), description: z.string(), decorative: z.boolean(), reason: z.string(), same_as: z.string() }).strict()),
}).strict();
export type VisionOutput = z.infer<typeof visionOutputSchema>;

/** A ground that a transparent picture stands out from: dark behind a light one, white behind any other. */
export async function groundBehind(bytes: Buffer): Promise<string> {
  const { data } = await sharp(bytes, { limitInputPixels: 40_000_000 }).ensureAlpha().resize(48, 48, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  let light = 0;
  let weight = 0;
  for (let at = 0; at < data.length; at += 4) {
    light += (data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114) * data[at + 3];
    weight += data[at + 3];
  }
  return weight && light / weight > 165 ? "#26262a" : "#ffffff";
}

/** Downscaled so that `detail: "low"` costs a bounded number of tokens and the request stays small. */
export async function thumbnail(bytes: Buffer): Promise<ModelContentPart> {
  const jpeg = await sharp(bytes, { limitInputPixels: 40_000_000 }).resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true }).flatten({ background: await groundBehind(bytes) }).jpeg({ quality: 72 }).toBuffer();
  return { type: "input_image", image_url: `data:image/jpeg;base64,${jpeg.toString("base64")}`, detail: "low" };
}
