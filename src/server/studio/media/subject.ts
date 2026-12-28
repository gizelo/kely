import sharp, { type Sharp } from "sharp";

const LONG_SIDE = 1400;
const EDIT_AREA = 1_050_000;
const SMALL = 200;
/** Side of the squares in which a moved hand or a redrawn part shows, although the whole still matches. */
const BLOCK = 8;
/** How far apart two RGB values may be, on average over the subject and over its worst square. */
const MEAN_LIMIT = 26;
const BLOCK_LIMIT = 40;

export type Frame = { bytes: Buffer; width: number; height: number };
type Raw = { data: Buffer; width: number; height: number };
type Small = { crisp: Raw; soft: Raw };
/** The model may move, resize and slightly stretch what it was told to leave in place. */
type Placement = { sx: number; sy: number; dx: number; dy: number };

const raw = async (image: Sharp): Promise<Raw> => {
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};

/** The owner's photo as the image model gets it: sides divisible by 16, about one megapixel, at most 3:1. */
export async function editFrame(photo: Buffer): Promise<Frame | null> {
  const { data, info } = await sharp(photo, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: "#ffffff" }).toBuffer({ resolveWithObject: true });
  const ratio = info.width / info.height;
  if (ratio > 2.9 || ratio < 1 / 2.9) return null;
  const side = (value: number) => Math.max(16, Math.round(value / 16) * 16);
  const width = side(Math.sqrt(EDIT_AREA * ratio));
  const height = side(Math.sqrt(EDIT_AREA / ratio));
  return { bytes: await sharp(data).resize(width, height, { fit: "fill" }).png().toBuffer(), width, height };
}

/** How well the model's subject, moved and scaled about the centre, covers the same thing in the photo. */
function compare(photo: Raw, made: Raw, { sx, sy, dx, dy }: Placement, local = false) {
  let [count, sum] = [0, 0];
  const shift = [0, 0, 0];
  const blocks = new Map<number, { count: number; shift: number[] }>();
  for (let y = 0; y < photo.height; y += 1) for (let x = 0; x < photo.width; x += 1) {
    const mx = Math.round((x - dx - photo.width / 2) / sx + photo.width / 2);
    const my = Math.round((y - dy - photo.height / 2) / sy + photo.height / 2);
    if (mx < 0 || my < 0 || mx >= made.width || my >= made.height) continue;
    const from = (my * made.width + mx) * 4;
    if (made.data[from + 3] < 230) continue;
    const at = (y * photo.width + x) * 4;
    const apart = [0, 1, 2].map(channel => photo.data[at + channel] - made.data[from + channel]);
    count += 1;
    sum += Math.hypot(...apart) / Math.sqrt(3);
    if (!local) continue;
    const key = Math.floor(y / BLOCK) * 1000 + Math.floor(x / BLOCK);
    const block = blocks.get(key) ?? { count: 0, shift: [0, 0, 0] };
    blocks.set(key, block);
    block.count += 1;
    apart.forEach((value, channel) => { shift[channel] += value; block.shift[channel] += value; });
  }
  // The model tends to brighten the whole subject a little; what counts is a square that differs from the rest.
  const full = [...blocks.values()].filter(block => block.count >= (BLOCK * BLOCK) / 2)
    .map(block => Math.hypot(...block.shift.map((value, channel) => value / block.count - shift[channel] / count)) / Math.sqrt(3));
  return { count, mean: count ? sum / count : 255, worst: Math.max(0, ...full) };
}

/** Finds where the model put the subject; null when what it drew is not what the photo shows. */
function placementOf(photo: Small, made: Small): Placement | null {
  const covered = compare(made.soft, made.soft, { sx: 1, sy: 1, dx: 0, dy: 0 }).count / (made.soft.width * made.soft.height);
  if (covered < 0.02 || covered > 0.95) return null;
  let best = { sx: 1, sy: 1, dx: 0, dy: 0 };
  let detail: keyof Small = "soft";
  let least = compare(photo.soft, made.soft, best).mean;
  const attempt = (next: Placement) => {
    const { mean } = compare(photo[detail], made[detail], next);
    if (mean >= least) return false;
    [best, least] = [next, mean];
    return true;
  };
  for (const scale of [0.9, 0.95, 1, 1.05, 1.1]) for (let dy = -16; dy <= 16; dy += 4) for (let dx = -16; dx <= 16; dx += 4) attempt({ sx: scale, sy: scale, dx, dy });
  for (const [size, shift] of [[0.03, 2], [0.01, 1], [0.005, 0.5]]) {
    if (size < 0.03) detail = "crisp";
    least = compare(photo[detail], made[detail], best).mean;
    if (size === 0.01) {
      const from = best;
      const around = [-2, -1, 0, 1, 2];
      for (const a of around) for (const b of around) for (const dx of around) for (const dy of around) attempt({ sx: from.sx + a * 0.02, sy: from.sy + b * 0.02, dx: from.dx + dx, dy: from.dy + dy });
    }
    for (let round = 0; round < 12; round += 1) {
      const { sx, sy, dx, dy } = best;
      const steps = [{ sx: sx + size }, { sx: sx - size }, { sy: sy + size }, { sy: sy - size }, { dx: dx + shift }, { dx: dx - shift }, { dy: dy + shift }, { dy: dy - shift }];
      if (!steps.map(step => attempt({ ...best, ...step })).some(Boolean)) break;
    }
  }
  const { mean, worst } = compare(photo.soft, made.soft, best, true);
  return mean <= MEAN_LIMIT && worst <= BLOCK_LIMIT ? best : null;
}

/** Small versions: a soft one to compare shapes and colours without the grain the model draws anew, a crisp one to find the edge. */
const small = async (image: Sharp, width: number, height: number): Promise<Small> => {
  const crisp = await raw(image.resize(width, height, { fit: "fill" }));
  return { crisp, soft: await raw(sharp(crisp.data, { raw: { width, height, channels: 4 } }).blur(1.6)) };
};

/** The model's outline moved onto the photo, slightly inside the edge so that no old background is left around it. */
async function outline(made: Buffer, place: Placement, unit: number, width: number, height: number): Promise<Buffer> {
  const [w, h] = [Math.round(width * place.sx), Math.round(height * place.sy)];
  const left = Math.round((width - w) / 2 + place.dx * unit);
  const top = Math.round((height - h) / 2 + place.dy * unit);
  const scaled = await sharp(made).ensureAlpha().extractChannel(3).resize(w, h, { fit: "fill" }).raw().toBuffer();
  const mask = Buffer.alloc(width * height);
  for (let y = Math.max(0, top); y < Math.min(height, top + h); y += 1) for (let x = Math.max(0, left); x < Math.min(width, left + w); x += 1) mask[y * width + x] = scaled[(y - top) * w + x - left];
  const soft = await sharp(mask, { raw: { width, height, channels: 1 } }).blur(1.2).extractChannel(0).raw().toBuffer();
  for (let at = 0; at < soft.length; at += 1) soft[at] = Math.max(0, Math.min(255, Math.round((soft[at] - 140) * 2.4)));
  return soft;
}

/**
 * Cuts the photo along the outline of the model's transparent version. Every pixel kept is the photo's own; null when
 * the model's version does not match the photo.
 */
export async function cutAlong(photo: Buffer, made: Buffer): Promise<Frame & { whole: Buffer } | null> {
  const { data, width, height } = await raw(sharp(photo, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: "#ffffff" }).resize({ width: LONG_SIDE, height: LONG_SIDE, fit: "inside", withoutEnlargement: true }));
  const unit = Math.max(width, height) / SMALL;
  const [w, h] = [Math.round(width / unit), Math.round(height / unit)];
  const place = placementOf(await small(sharp(data, { raw: { width, height, channels: 4 } }), w, h), await small(sharp(made), w, h));
  if (!place) return null;
  const mask = await outline(made, place, unit, width, height);
  for (let at = 0; at < mask.length; at += 1) data[at * 4 + 3] = mask[at];
  const whole = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
  const cut = await sharp(whole).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).webp({ quality: 90, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
  return { bytes: cut.data, width: cut.info.width, height: cut.info.height, whole };
}

/** Lays the real subject back over the scene the model made around it; null when the model moved or changed it. */
export async function onScene(whole: Buffer, scene: Buffer): Promise<Frame | null> {
  const { width = 0, height = 0 } = await sharp(whole).metadata();
  const unit = Math.max(width, height) / SMALL;
  const [w, h] = [Math.round(width / unit), Math.round(height / unit)];
  const place = placementOf(await small(sharp(scene), w, h), await small(sharp(whole), w, h));
  if (!place) return null;
  const [sw, sh] = [Math.round(width * place.sx), Math.round(height * place.sy)];
  const canvas = { width, height, channels: 4 as const, background: { r: 0, g: 0, b: 0, alpha: 0 } };
  const left = Math.round((width - sw) / 2 + place.dx * unit);
  const top = Math.round((height - sh) / 2 + place.dy * unit);
  const crop = { left: Math.max(0, -left), top: Math.max(0, -top) };
  const visible = { width: Math.min(sw - crop.left, width - Math.max(0, left)), height: Math.min(sh - crop.top, height - Math.max(0, top)) };
  const subject = await sharp(await sharp(whole).resize(sw, sh, { fit: "fill" }).png().toBuffer()).extract({ ...crop, ...visible }).png().toBuffer();
  const layer = await sharp({ create: canvas }).composite([{ input: subject, left: Math.max(0, left), top: Math.max(0, top) }]).png().toBuffer();
  const bytes = await sharp(await sharp(scene).resize(width, height, { fit: "fill" }).png().toBuffer()).composite([{ input: layer }]).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
  return { bytes, width, height };
}
