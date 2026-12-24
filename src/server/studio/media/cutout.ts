import sharp from "sharp";

const LONG_SIDE = 1400;
/** How far a border pixel may be from the ground colour, and how far the fill still counts a pixel as ground. */
const BORDER_TOLERANCE = 14;
const GROUND_TOLERANCE = 20;
const SOLID_FROM = 64;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

/**
 * Takes the subject off a flat, one-colour ground: the ground is filled from the edges inwards, so the same colour
 * inside the subject stays. Null when the ground is not flat, when there is no clear subject, or when the picture has
 * transparency already.
 */
export async function cutOut(bytes: Buffer): Promise<{ bytes: Buffer; width: number; height: number } | null> {
  const source = sharp(bytes, { limitInputPixels: 40_000_000 }).resize({ width: LONG_SIDE, height: LONG_SIDE, fit: "inside", withoutEnlargement: true }).ensureAlpha();
  const { data, info } = await source.raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const border: number[] = [];
  for (let x = 0; x < width; x += 1) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 1) border.push(y * width, y * width + width - 1);
  if (border.some(at => data[at * 4 + 3] < 250)) return null;
  const ground = [0, 1, 2].map(channel => median(border.map(at => data[at * 4 + channel])));
  const distance = (at: number) => Math.hypot(data[at * 4] - ground[0], data[at * 4 + 1] - ground[1], data[at * 4 + 2] - ground[2]);
  if (border.filter(at => distance(at) <= BORDER_TOLERANCE).length < border.length * 0.97) return null;

  const outside = new Uint8Array(width * height);
  const queue = border.filter(at => distance(at) <= GROUND_TOLERANCE);
  for (const at of queue) outside[at] = 1;
  let removed = 0;
  while (queue.length) {
    const at = queue.pop()!;
    removed += 1;
    const x = at % width;
    for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
      if (next < 0 || next >= outside.length || outside[next] || distance(next) > GROUND_TOLERANCE) continue;
      outside[next] = 1;
      queue.push(next);
    }
  }
  const share = removed / outside.length;
  if (share < 0.12 || share > 0.93) return null;

  for (let at = 0; at < outside.length; at += 1) {
    if (outside[at]) { data[at * 4 + 3] = 0; continue; }
    const x = at % width;
    const edge = (x > 0 && outside[at - 1]) || (x < width - 1 && outside[at + 1]) || outside[at - width] || outside[at + width];
    if (!edge) continue;
    // An edge pixel is a mix of subject and ground: give it the share of the subject and take the ground out of its colour.
    const alpha = Math.min(1, Math.max(0.15, distance(at) / SOLID_FROM));
    for (let channel = 0; channel < 3; channel += 1) data[at * 4 + channel] = Math.max(0, Math.min(255, Math.round((data[at * 4 + channel] - ground[channel] * (1 - alpha)) / alpha)));
    data[at * 4 + 3] = Math.round(alpha * 255);
  }
  const cut = await sharp(data, { raw: { width, height, channels: 4 } }).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).webp({ quality: 90, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
  return { bytes: cut.data, width: cut.info.width, height: cut.info.height };
}
