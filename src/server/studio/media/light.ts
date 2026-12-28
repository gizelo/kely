import sharp from "sharp";

const WANTED_LIGHT = 130;

/**
 * Lifts the mid-tones of a dark photo and leaves black, white and everything drawn in it as they are. Null when the
 * photo is light enough already.
 */
export async function lighten(bytes: Buffer): Promise<{ bytes: Buffer; width: number; height: number } | null> {
  const { data, info } = await sharp(bytes, { limitInputPixels: 40_000_000 }).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let light = 0;
  for (let at = 0; at < data.length; at += info.channels) light += data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114;
  const mean = light / (info.width * info.height);
  if (mean < 1 || mean >= WANTED_LIGHT) return null;
  const power = Math.max(0.6, Math.log(WANTED_LIGHT / 255) / Math.log(mean / 255));
  const lifted = Uint8Array.from({ length: 256 }, (_, value) => Math.round(255 * (value / 255) ** power));
  for (let at = 0; at < data.length; at += 1) data[at] = lifted[data[at]];
  const { width, height, channels } = info;
  return { bytes: await sharp(data, { raw: { width, height, channels } }).jpeg({ quality: 88, mozjpeg: true }).toBuffer(), width, height };
}
