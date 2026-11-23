import sharp from "sharp";
import { z } from "zod";
import type { ModelContentPart } from "../openai";

export const visionOutputSchema = z.object({
  images: z.array(z.object({ id: z.string(), description: z.string(), decorative: z.boolean(), reason: z.string(), same_as: z.string() }).strict()),
}).strict();
export type VisionOutput = z.infer<typeof visionOutputSchema>;

/** Downscaled so that `detail: "low"` costs a bounded number of tokens and the request stays small. */
export async function thumbnail(bytes: Buffer): Promise<ModelContentPart> {
  const jpeg = await sharp(bytes, { limitInputPixels: 40_000_000 }).resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 72 }).toBuffer();
  return { type: "input_image", image_url: `data:image/jpeg;base64,${jpeg.toString("base64")}`, detail: "low" };
}
