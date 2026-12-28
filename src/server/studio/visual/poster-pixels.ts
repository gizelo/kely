import sharp, { type OverlayOptions } from "sharp";
import type { BrandKit, PosterLine } from "../../../shared/studio";
import { contrast, luminance, type Rgb } from "../media/color";
import { groundBehind } from "../media/vision";
import { POSTER_IMAGE_MODEL } from "../openai";
import { parseColor } from "./color";
import type { ReadLine } from "./poster-words";
import { SLIDE_HEIGHT, SLIDE_WIDTH } from "./renderer";

const [W, H] = [SLIDE_WIDTH, SLIDE_HEIGHT];
type Box = ReadLine["box"];
type Raw = Buffer | Uint8ClampedArray;

const png = (raw: Raw) => sharp(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength), { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer();
const pixels = (picture: Buffer): Promise<Buffer> => sharp(picture).flatten({ background: "#ffffff" }).resize(W, H, { fit: "fill" }).toColourspace("srgb").removeAlpha().raw().toBuffer();

type Spot = { left: number; top: number; width: number; height: number };

/** A painting in the size of a slide. */
export const asSlide = async (painted: Buffer) => png(await pixels(painted));

// ---------- Putting a small edit back into the picture it was made from ----------

type Line = { scale: number; shift: number };
const SAME: Line = { scale: 1, shift: 0 };

function grey(raw: Buffer, step: number): { data: Float32Array; width: number; height: number } {
  const [width, height] = [Math.floor(W / step), Math.floor(H / step)];
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let dy = 0; dy < step; dy += 1) for (let dx = 0; dx < step; dx += 1) {
      const at = ((y * step + dy) * W + x * step + dx) * 3;
      sum += raw[at] * 0.299 + raw[at + 1] * 0.587 + raw[at + 2] * 0.114;
    }
    data[y * width + x] = sum / (step * step);
  }
  return { data, width, height };
}

/** Least squares through the measured shifts, leaving out those that disagree with the rest: the edited words, for one. */
function fit(points: { at: number; to: number; weight: number }[]): Line | null {
  if (points.length < 8) return null;
  const shifts = points.map(point => point.to - point.at).sort((a, b) => a - b);
  let line: Line = { scale: 1, shift: shifts[Math.floor(shifts.length / 2)] };
  for (const tolerance of [16, 8, 4, 2, 1.5]) {
    const kept = points.filter(point => Math.abs(line.scale * point.at + line.shift - point.to) <= tolerance);
    const total = kept.reduce((sum, point) => sum + point.weight, 0);
    if (kept.length < 8 || !total) return line;
    const [mean, target] = [kept.reduce((sum, point) => sum + point.weight * point.at, 0) / total, kept.reduce((sum, point) => sum + point.weight * point.to, 0) / total];
    const spread = kept.reduce((sum, point) => sum + point.weight * (point.at - mean) ** 2, 0);
    const scale = spread ? kept.reduce((sum, point) => sum + point.weight * (point.at - mean) * (point.to - target), 0) / spread : 1;
    // A repainted picture creeps by a per cent or two, never more; anything else is a false match.
    if (Math.abs(scale - 1) > 0.05) return line;
    line = { scale, shift: target - scale * mean };
  }
  return line;
}

/** Where each part of `base` is found in `moved`, searched around a first guess. */
function follow(base: Buffer, moved: Buffer, step: number, block: number, reach: number, guess: { x: Line; y: Line }): { x: Line; y: Line } {
  const [a, b] = [grey(base, step), grey(moved, step)];
  const across: Parameters<typeof fit>[0] = [];
  const down: Parameters<typeof fit>[0] = [];
  const middle = (block - 1) / 2;
  for (let top = 0; top + block <= a.height; top += block) for (let left = 0; left + block <= a.width; left += block) {
    let [slopeX, slopeY] = [0, 0];
    for (let y = top; y < top + block - 1; y += 1) for (let x = left; x < left + block - 1; x += 1) {
      const at = y * a.width + x;
      slopeX += (a.data[at + 1] - a.data[at]) ** 2;
      slopeY += (a.data[at + a.width] - a.data[at]) ** 2;
    }
    const enough = 25 * block * block;
    if (slopeX < enough && slopeY < enough) continue;
    const expected = (line: Line, at: number) => Math.round((line.scale * (at + middle) * step + line.shift) / step - (at + middle));
    const [startX, startY] = [expected(guess.x, left), expected(guess.y, top)];
    const cost = (dx: number, dy: number) => {
      let sum = 0;
      for (let y = 0; y < block; y += 1) for (let x = 0; x < block; x += 1) {
        const [bx, by] = [left + x + dx, top + y + dy];
        sum += bx < 0 || by < 0 || bx >= b.width || by >= b.height ? 1e4 : (a.data[(top + y) * a.width + left + x] - b.data[by * b.width + bx]) ** 2;
      }
      return sum;
    };
    let best = { dx: 0, dy: 0, cost: Infinity };
    for (let dy = startY - reach; dy <= startY + reach; dy += 1) for (let dx = startX - reach; dx <= startX + reach; dx += 1) {
      const value = cost(dx, dy);
      if (value < best.cost) best = { dx, dy, cost: value };
    }
    const between = (before: number, after: number) => { const bend = before - 2 * best.cost + after; return bend > 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * bend))) : 0; };
    const place = (at: number, by: number) => ({ at: (at + middle) * step + (step - 1) / 2, to: (at + middle + by) * step + (step - 1) / 2 });
    if (slopeX >= enough) across.push({ ...place(left, best.dx + between(cost(best.dx - 1, best.dy), cost(best.dx + 1, best.dy))), weight: 1 });
    if (slopeY >= enough) down.push({ ...place(top, best.dy + between(cost(best.dx, best.dy - 1), cost(best.dx, best.dy + 1))), weight: 1 });
  }
  return { x: fit(across) ?? guess.x, y: fit(down) ?? guess.y };
}

/** Catmull-Rom along one axis; positions outside the picture repeat its edge. */
function stretch(source: Float32Array | Buffer, axis: "x" | "y", line: Line): Float32Array {
  const result = new Float32Array(W * H * 3);
  const [length, stride, lanes, lane] = axis === "x" ? [W, 3, H, W * 3] : [H, W * 3, W, 3];
  for (let i = 0; i < length; i += 1) {
    const at = line.scale * i + line.shift;
    const whole = Math.floor(at);
    const t = at - whole;
    const weights = [((-t + 2) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((-3 * t + 4) * t + 1) * t / 2, (t - 1) * t * t / 2];
    const from = [-1, 0, 1, 2].map(offset => Math.max(0, Math.min(length - 1, whole + offset)) * stride);
    for (let n = 0; n < lanes; n += 1) for (let channel = 0; channel < 3; channel += 1) {
      const base = n * lane + channel;
      result[base + i * stride] = weights[0] * source[base + from[0]] + weights[1] * source[base + from[1]] + weights[2] * source[base + from[2]] + weights[3] * source[base + from[3]];
    }
  }
  return result;
}

/** An edited picture comes back slightly stretched and shifted. This lays it exactly over the one it was made from. */
function laidOver(base: Buffer, edited: Buffer): Raw {
  const coarse = follow(base, edited, 4, 16, 8, { x: SAME, y: SAME });
  const { x, y } = follow(base, edited, 1, 32, 5, coarse);
  if ([x, y].every(line => Math.abs(line.scale - 1) < 1e-5 && Math.abs(line.shift) < 0.02)) return edited;
  return Uint8ClampedArray.from(stretch(stretch(edited, "x", x), "y", y));
}

const CELL = 10;
const [COLUMNS, ROWS] = [W / CELL, H / CELL];
/** Mean difference of a cell's pixels: letters that changed, and the soft edge of such a change. */
const CHANGED = 26;
const TOUCHED = 9;

/**
 * Takes from `edited` only the words near `places` and leaves every other pixel of `original` as it is. Null when
 * nothing changed there.
 */
export async function pasteChange(original: Buffer, edited: Buffer, places: Box[]): Promise<Buffer | null> {
  const base = await pixels(original);
  const made = laidOver(base, await pixels(edited));
  const change = new Float32Array(COLUMNS * ROWS);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const at = (y * W + x) * 3;
    change[Math.floor(y / CELL) * COLUMNS + Math.floor(x / CELL)] += Math.max(Math.abs(base[at] - made[at]), Math.abs(base[at + 1] - made[at + 1]), Math.abs(base[at + 2] - made[at + 2])) / (CELL * CELL);
  }
  const allowed = new Uint8Array(COLUMNS * ROWS);
  for (const [left, top, right, bottom] of places) {
    // The old words may have been longer than the new ones, so the whole width of the line is open.
    const [x0, x1] = [(left / 100) * COLUMNS - 25, (right / 100) * COLUMNS + 25];
    const [y0, y1] = [(top / 100) * ROWS - 3, (bottom / 100) * ROWS + 3];
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(ROWS, y1); y += 1) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(COLUMNS, x1); x += 1) allowed[y * COLUMNS + x] = 1;
  }
  const taken = new Uint8Array(COLUMNS * ROWS);
  const queue = [...change.keys()].filter(cell => allowed[cell] && change[cell] >= CHANGED);
  if (!queue.length) return null;
  const around = (cell: number, reach: number) => {
    const [x, y] = [cell % COLUMNS, Math.floor(cell / COLUMNS)];
    const cells: number[] = [];
    for (let v = Math.max(0, y - reach); v <= Math.min(ROWS - 1, y + reach); v += 1) for (let u = Math.max(0, x - reach); u <= Math.min(COLUMNS - 1, x + reach); u += 1) cells.push(v * COLUMNS + u);
    return cells;
  };
  for (const cell of queue) taken[cell] = 1;
  while (queue.length) for (const next of around(queue.pop()!, 1)) if (!taken[next] && allowed[next] && change[next] >= TOUCHED) { taken[next] = 1; queue.push(next); }
  const mask = Buffer.alloc(W * H);
  for (const [cell, on] of taken.entries()) if (on) for (const near of around(cell, 1)) {
    const [x, y] = [(near % COLUMNS) * CELL, Math.floor(near / COLUMNS) * CELL];
    for (let row = 0; row < CELL; row += 1) mask.fill(255, (y + row) * W + x, (y + row) * W + x + CELL);
  }
  const soft = await sharp(mask, { raw: { width: W, height: H, channels: 1 } }).blur(3).extractChannel(0).raw().toBuffer();
  const result = Buffer.from(base);
  for (let at = 0; at < W * H; at += 1) if (soft[at]) for (let channel = 0; channel < 3; channel += 1) {
    const i = at * 3 + channel;
    result[i] = Math.round(base[i] + ((made[i] - base[i]) * soft[at]) / 255);
  }
  return png(result);
}

// ---------- A photo that is printed as it is ----------

const PHOTO_HEIGHT = 790;
const BLOCK = "#dcdad6";

/** Where the photo stands: whole, at the bottom right. It is never cropped, since a crop can lose the person; the words have the rest. */
async function photoSpot(photo: Buffer): Promise<{ spot: Spot; pixels: Buffer }> {
  const upright = await sharp(photo, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: await groundBehind(photo) }).toColourspace("srgb").png().toBuffer({ resolveWithObject: true });
  const scale = Math.min(W / upright.info.width, PHOTO_HEIGHT / upright.info.height);
  const [width, height] = [Math.round(upright.info.width * scale), Math.round(upright.info.height * scale)];
  const fitted = await sharp(upright.data).resize(width, height, { fit: "fill" }).removeAlpha().raw().toBuffer();
  return { spot: { left: W - width, top: H - height, width, height }, pixels: fitted };
}

const rawPhoto = ({ width, height }: Spot) => ({ raw: { width, height, channels: 3 as const } });

/** Where the photo will stand, in per cent of the slide. */
export async function photoArea(photo: Buffer): Promise<Box> {
  const { spot } = await photoSpot(photo);
  return [(spot.left / W) * 100, (spot.top / H) * 100, 100, 100];
}

/** The block is drawn a little smaller than the photo, so that the photo covers its rim. */
const BLOCK_INSET = 14;

/** An empty slide with a flat block where the photo will stand. Told only in words, a painter fills that place with an object of its own. */
export async function photoLayout(photo: Buffer): Promise<Buffer> {
  const { spot } = await photoSpot(photo);
  const block = await sharp({ create: { width: spot.width - BLOCK_INSET, height: spot.height - BLOCK_INSET, channels: 3, background: BLOCK } }).png().toBuffer();
  return sharp({ create: { width: W, height: H, channels: 3, background: "#f3f1ec" } }).composite([{ input: block, left: spot.left + BLOCK_INSET, top: spot.top + BLOCK_INSET }]).png().toBuffer();
}

/** A painted slide with the photo's place made plain, so that a painter who starts from it finds nobody there to repaint. */
export async function withoutPhoto(painting: Buffer, photo: Buffer): Promise<Buffer> {
  const { spot } = await photoSpot(photo);
  const plain = await sharp({ create: { width: spot.width, height: spot.height, channels: 3, background: BLOCK } }).png().toBuffer();
  return sharp(painting).composite([{ input: plain, left: spot.left, top: spot.top }]).png().toBuffer();
}

/** What part of the photo's place may show edges, and what part another shade than the rest, before it counts as painted over. Plaster, cloth or a soft shadow stay below. */
const PAINTED = { edges: 0.12, shades: 0.3 };

/** Whether the painter filled the photo's place with a picture or a panel of its own, whose rim would show beside the photo. */
export async function paintedUnder(painting: Buffer, photo: Buffer): Promise<boolean> {
  const { spot } = await photoSpot(photo);
  const width = Math.round(spot.width / 4);
  const height = Math.round(spot.height / 4);
  const grey = await sharp(await pixels(painting), { raw: { width: W, height: H, channels: 3 } }).extract(spot).resize(width, height, { fit: "fill" }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => grey.data[(y * width + x) * grey.info.channels];
  const middle = [...grey.data].filter((_, index) => index % grey.info.channels === 0).sort((a, b) => a - b)[Math.floor((width * height) / 2)];
  let edges = 0;
  let shades = 0;
  for (let y = 1; y < height; y += 1) for (let x = 1; x < width; x += 1) {
    if (Math.abs(at(x, y) - at(x - 1, y)) + Math.abs(at(x, y) - at(x, y - 1)) > 24) edges += 1;
    if (Math.abs(at(x, y) - middle) > 28) shades += 1;
  }
  return edges > width * height * PAINTED.edges || shades > width * height * PAINTED.shades;
}

/** Lays the photo's own pixels over the painted ones. */
export async function layPhoto(painting: Buffer, photo: Buffer): Promise<Buffer> {
  const { spot, pixels: photoPixels } = await photoSpot(photo);
  return sharp(await pixels(painting), { raw: { width: W, height: H, channels: 3 } }).composite([{ input: photoPixels, ...rawPhoto(spot), left: spot.left, top: spot.top }]).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
}

// ---------- The logo ----------

const MARGIN = { x: 64, y: 56 };
const INK = "#141416";

const overlaps = (spot: Spot, [left, top, right, bottom]: Box) => spot.left < (right / 100) * W + 12 && spot.left + spot.width > (left / 100) * W - 12 && spot.top < (bottom / 100) * H + 12 && spot.top + spot.height > (top / 100) * H - 12;

async function drawnLogo(logo: { bytes: Buffer; contentType: string }, ink?: string): Promise<{ data: Buffer; width: number; height: number }> {
  const vector = logo.contentType === "image/svg+xml";
  const source = vector && ink ? Buffer.from(logo.bytes.toString("utf8").replaceAll("currentColor", ink)) : logo.bytes;
  const { width = 1, height = 1 } = await sharp(source).metadata();
  const density = vector ? Math.min(1200, Math.max(72, Math.round((72 * 600) / Math.max(width, height)))) : undefined;
  const drawn = await sharp(source, { limitInputPixels: 40_000_000, ...(density ? { density } : {}) }).ensureAlpha().toColourspace("srgb").png().toBuffer();
  // An even margin around the mark would make it look smaller and out of line; a mark of one colour cannot be trimmed.
  const trimmed = await sharp(drawn).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 }).png().toBuffer().catch(() => drawn);
  const { width: w = 1, height: h = 1 } = await sharp(trimmed).metadata();
  const [maxWidth, maxHeight] = w / h > 2 ? [250, 72] : [130, 104];
  const { data, info } = await sharp(trimmed).resize(maxWidth, maxHeight, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** How well the logo stands out from what is behind it: the share of its pixels with a clear contrast. */
function legibility(logo: { data: Buffer; width: number; height: number }, behind: (x: number, y: number) => Rgb): number {
  let [clear, all] = [0, 0];
  for (let y = 0; y < logo.height; y += 2) for (let x = 0; x < logo.width; x += 2) {
    const at = (y * logo.width + x) * 4;
    if (logo.data[at + 3] < 160) continue;
    all += 1;
    if (contrast([logo.data[at], logo.data[at + 1], logo.data[at + 2]], behind(x, y)) >= 2.6) clear += 1;
  }
  return all ? clear / all : 0;
}

/** Filled to its edges, so it brings its own ground: a badge, or an opaque file. */
function ownGround(logo: { data: Buffer; width: number; height: number }): boolean {
  let [filled, light, dark] = [0, 0, 1];
  for (let at = 0; at < logo.data.length; at += 4) if (logo.data[at + 3] >= 160) {
    filled += 1;
    const value = luminance([logo.data[at], logo.data[at + 1], logo.data[at + 2]]);
    [light, dark] = [Math.max(light, value), Math.min(dark, value)];
  }
  return filled / (logo.width * logo.height) > 0.8 && (light + 0.05) / (dark + 0.05) >= 2;
}

/** An opaque file whose edge is plain white all round: printed over a light ground, the white disappears and only the mark stays. */
function onWhite(logo: { data: Buffer; width: number; height: number }): boolean {
  const { data, width, height } = logo;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += y === 0 || y === height - 1 ? 1 : Math.max(1, width - 1)) {
    const at = (y * width + x) * 4;
    if (data[at + 3] < 250 || Math.min(data[at], data[at + 1], data[at + 2]) < 246) return false;
  }
  return true;
}

/**
 * Puts the real logo on a painting, small, in the first corner without words. What is painted there decides its
 * version: a one-colour mark takes an ink that stands out, any other gets a quiet plate when it would not.
 */
export async function placeLogo(painting: Buffer, logo: { bytes: Buffer; contentType: string }, colors: BrandKit["colors"], textBoxes: Box[]): Promise<Buffer | null> {
  const raw = await pixels(painting);
  const oneColour = logo.contentType === "image/svg+xml" && logo.bytes.includes("currentColor");
  const inks = oneColour ? [colors.text, colors.background, INK, "#ffffff"] : [undefined];
  const drawn = await Promise.all(inks.map(ink => drawnLogo(logo, ink)));
  const { width, height } = drawn[0];
  const spots: Spot[] = [[MARGIN.x, MARGIN.y], [W - MARGIN.x - width, MARGIN.y], [MARGIN.x, H - MARGIN.y - height], [W - MARGIN.x - width, H - MARGIN.y - height]].map(([left, top]) => ({ left, top, width, height }));
  const spot = spots.find(candidate => !textBoxes.some(box => overlaps(candidate, box)));
  if (!spot) return null;
  const painted = (x: number, y: number): Rgb => { const at = ((spot.top + y) * W + spot.left + x) * 3; return [raw[at], raw[at + 1], raw[at + 2]]; };
  const layers: OverlayOptions[] = [];
  let mark = drawn.find(version => ownGround(version) || legibility(version, painted) >= 0.9);
  if (!mark) {
    const grounds = ["#ffffff", colors.background, INK, colors.text];
    const pairs = grounds.flatMap(ground => drawn.map(version => ({ ground, version, clear: legibility(version, () => parseColor(ground)) })));
    const best = pairs.find(pair => pair.clear >= 0.9) ?? pairs.reduce((a, b) => (b.clear > a.clear ? b : a));
    mark = best.version;
    const pad = { x: 20, y: 14 };
    const plate = `<svg xmlns="http://www.w3.org/2000/svg" width="${width + 2 * pad.x}" height="${height + 2 * pad.y}"><rect width="100%" height="100%" rx="14" fill="${best.ground}"/></svg>`;
    layers.push({ input: Buffer.from(plate), left: spot.left - pad.x, top: spot.top - pad.y });
  }
  let darkest = 1;
  for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) darkest = Math.min(darkest, luminance(painted(x, y)));
  const blends = !layers.length && darkest > 0.55 && onWhite(mark);
  layers.push({ input: mark.data, raw: { width, height, channels: 4 }, left: spot.left, top: spot.top, ...(blends ? { blend: "multiply" as const } : {}) });
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } }).composite(layers).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
}

// ---------- Stand-in paintings ----------

const escape = (text: string) => text.replace(/[&<>"]/gu, char => `&#${char.charCodeAt(0)};`);

function wrapped(text: string, perRow: number): string[] {
  const rows = [""];
  for (const word of text.split(" ")) {
    if (rows.at(-1) && rows.at(-1)!.length + word.length + 1 > perRow) rows.push("");
    rows[rows.length - 1] = `${rows.at(-1)} ${word}`.trim();
  }
  return rows.slice(0, 4);
}

function sampleRows(lines: PosterLine[]) {
  let y = 13;
  return lines.map(line => {
    const size = line.role === "headline" ? 6 : line.role === "price" ? 7 : 3.4;
    const rows = wrapped(line.text, Math.floor(135 / size));
    const top = y;
    y += rows.length * size * 1.15 + 2;
    return { line, rows, size, top, bottom: y - 2 };
  });
}

/** Where a stand-in painting shows each line, as the reader would report it. */
export const sampleReading = (lines: PosterLine[]): ReadLine[] => sampleRows(lines).map(({ line, top, bottom }) => ({ text: line.text, box: [6, top, 94, Math.min(98, bottom)], on: "poster", hard_to_read: false, misdrawn: false }));

/** Shown instead of a painting while live pictures are off: the words and the real photo, marked as a sample. */
export async function samplePainting(lines: PosterLine[], colors: BrandKit["colors"], photo: Buffer | null): Promise<Buffer> {
  const { width, height } = POSTER_IMAGE_MODEL;
  const text = sampleRows(lines).flatMap(({ line, rows, size, top }) => rows.map((row, index) => `<text x="${width * 0.06}" y="${((top + size * (0.85 + index * 1.15)) / 100) * height}" font-size="${(size / 100) * height}" font-weight="${line.role === "detail" ? 500 : 700}">${escape(row)}</text>`));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="Helvetica, Arial, sans-serif" fill="${colors.text}"><rect width="100%" height="100%" fill="${colors.background}"/><rect y="${height * 0.94}" width="100%" height="6%" fill="${colors.accent}"/><text x="${width / 2}" y="${height * 0.78}" text-anchor="middle" font-size="210" font-weight="700" opacity="0.1" transform="rotate(-18 ${width / 2} ${height * 0.78})">SAMPLE</text>${text.join("")}</svg>`;
  const picture = photo && await sharp(photo).resize(560, 420, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  const layers = picture ? [{ input: picture.data, left: Math.round((width - picture.info.width) / 2), top: Math.round(height * 0.93 - picture.info.height) }] : [];
  return sharp(Buffer.from(svg)).composite(layers).png().toBuffer();
}

// ---------- Measuring a line that looked hard to read ----------

/** About 11 px on a phone 390 px wide, from the top of the tallest letter to the foot of the lowest. */
const READABLE_HEIGHT = 0.022 * H;
const READABLE_CONTRAST = 4.5;

/**
 * Whether the printed line in `box` is readable by measure: high enough, with strong contrast, on an even ground. False
 * whenever the pixels do not show it clearly, so that only a line that is certainly fine is spared another painting.
 */
export async function measuredReadable(painting: Buffer, box: Box): Promise<boolean> {
  const [left, top, right, bottom] = [box[0] / 100 * W, box[1] / 100 * H, box[2] / 100 * W, box[3] / 100 * H].map(Math.round);
  const spot = { left: Math.max(0, left), top: Math.max(0, top - 4), width: Math.min(W, right) - Math.max(0, left), height: Math.min(H, bottom + 4) - Math.max(0, top - 4) };
  if (spot.width < 20 || spot.height < READABLE_HEIGHT) return false;
  const raw = await sharp(await pixels(painting), { raw: { width: W, height: H, channels: 3 } }).extract(spot).raw().toBuffer();
  const count = spot.width * spot.height;
  const grey = new Uint8Array(count);
  const levels = new Uint32Array(256);
  for (let at = 0; at < count; at += 1) { grey[at] = Math.round(raw[at * 3] * 0.299 + raw[at * 3 + 1] * 0.587 + raw[at * 3 + 2] * 0.114); levels[grey[at]] += 1; }
  let middle = 0;
  for (let seen = 0; seen + levels[middle] < count / 2; middle += 1) seen += levels[middle];
  const sum: Rgb = [0, 0, 0];
  let even = 0;
  for (let at = 0; at < count; at += 1) if (Math.abs(grey[at] - middle) <= 24) { even += 1; for (let channel = 0; channel < 3; channel += 1) sum[channel] += raw[at * 3 + channel]; }
  if (even < count * 0.55) return false;
  const ground = sum.map(value => value / even) as Rgb;
  const light = luminance(ground) > 0.18;
  const inkIn = new Uint32Array(spot.height);
  let ink = 0;
  for (let at = 0; at < count; at += 1) {
    if (light ? grey[at] >= middle : grey[at] <= middle) continue;
    if (contrast([raw[at * 3], raw[at * 3 + 1], raw[at * 3 + 2]], ground) < READABLE_CONTRAST) continue;
    ink += 1;
    inkIn[Math.floor(at / spot.width)] += 1;
  }
  if (ink < count * 0.04) return false;
  // One line of text is one unbroken run of inked rows, apart from dots and accents; two lines, or a line with a piece of its neighbour, prove nothing.
  const runs: number[] = [];
  inkIn.forEach((inked, row) => { if (inked >= 2) { if (row && inkIn[row - 1] >= 2) runs[runs.length - 1] += 1; else runs.push(1); } });
  const [tallest = 0, next = 0] = runs.sort((a, b) => b - a);
  return tallest >= READABLE_HEIGHT && next <= tallest * 0.3;
}
