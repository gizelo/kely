import sharp from "sharp";
import { AppError } from "../../errors";
import { replaceSpans } from "../scan";
import { uploadedBytes } from "../store";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_OWNER_UPLOAD_BYTES = 200 * 1024 * 1024;

/** Uploads are re-encoded before they are stored; this bounds what one account keeps, hidden images included. */
export async function assertUploadRoom(ownerId: string, incoming: number) {
  if ((await uploadedBytes(ownerId)) + incoming > MAX_OWNER_UPLOAD_BYTES) {
    throw new AppError("upload_limit", "This account has reached its 200 MB of uploaded images.", 409);
  }
}
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_SIDE = 12_000;
const MAX_SVG_BYTES = 300 * 1024;
const LONG_SIDE = { photo: 2400, site: 1600, logo: 1200 };
const SVG_DRAW_SECONDS = 8;

export type ImageType = "png" | "jpeg" | "webp" | "svg";
export type PreparedImage = { bytes: Buffer; contentType: "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml"; width: number; height: number; singleColour: boolean };

const reject = (message: string) => new AppError("invalid_image", message, 422);

export function sniffImage(bytes: Buffer): ImageType | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  const head = bytes.subarray(0, 2048).toString("utf8").replace(/^\uFEFF/u, "").replace(/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/u, "");
  if (/^<svg[\s>]/iu.test(head)) return "svg";
  return null;
}

// ---------- SVG ----------

const SVG_ELEMENTS = new Set([
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs", "lineargradient", "radialgradient",
  "stop", "clippath", "mask", "symbol", "use", "title", "desc", "text", "tspan", "style",
]);
const SVG_ATTRIBUTES = new Set([
  "viewbox", "width", "height", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "d", "points", "transform",
  "fill", "fill-rule", "fill-opacity", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
  "stroke-dasharray", "stroke-dashoffset", "stroke-opacity", "opacity", "clip-path", "clip-rule", "mask", "id", "class",
  "offset", "stop-color", "stop-opacity", "gradientunits", "gradienttransform", "spreadmethod", "fx", "fy", "fr",
  "preserveaspectratio", "xmlns", "xmlns:xlink", "href", "xlink:href", "font-family", "font-size", "font-weight",
  "letter-spacing", "text-anchor", "dominant-baseline", "style", "version", "maskunits", "maskcontentunits",
  "clippathunits", "vector-effect", "shape-rendering", "color", "display", "visibility", "dx", "dy",
]);

const escapeAttribute = (value: string) => value.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z]+);)/giu, "&amp;").replace(/"/gu, "&quot;").replace(/</gu, "&lt;");

const character = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ");

function safeStyle(css: string) {
  // Entities and CSS escapes are read first, so `u\72l(` is seen as the `url(` it is.
  const lowered = css
    .replace(/&#(?:x([0-9a-f]+)|(\d+));?/giu, (_, hex, decimal) => character(hex ? parseInt(hex, 16) : Number(decimal)))
    .replace(/\\([0-9a-f]{1,6})\s?/giu, (_, hex) => character(parseInt(hex, 16)))
    .toLowerCase().replace(/\\/gu, "");
  if (/@import|expression\s*\(|javascript:|behavior\s*:|-moz-binding/u.test(lowered)) return false;
  for (const match of lowered.matchAll(/url\s*\(\s*['"]?\s*(.?)/gsu)) if (match[1] !== "#") return false;
  return true;
}

/**
 * Rebuilds an SVG from an allowlist of elements and attributes: no scripts, event handlers, foreign content, entities
 * or references outside the document. Anything outside the allowlist is dropped with its subtree.
 */
export function sanitizeSvg(source: string): string {
  if (Buffer.byteLength(source, "utf8") > MAX_SVG_BYTES) throw reject("That SVG is too large.");
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/iu.test(source)) throw reject("SVG files with a DOCTYPE, entities or CDATA are not accepted.");
  const body = replaceSpans(replaceSpans(source.replace(/^\uFEFF/u, ""), /<\?/, /\?>/, ""), /<!--/, /-->/, "");
  const out: string[] = [];
  const stack: { name: string; kept: boolean }[] = [];
  let dropped = 0;
  const dropping = () => dropped > 0;
  // An unquoted value cannot start with a quote: read two ways, a run of attributes would take exponential time.
  const tokens = body.matchAll(/<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"'][^\s>]*))?)*)\s*(\/?)>|([^<]+)|(<)/gu);
  let rootSeen = false;
  for (const token of tokens) {
    const [, closing, rawName, rawAttributes, selfClosing, text, stray] = token;
    if (stray) throw reject("That SVG is not well formed.");
    if (text !== undefined) {
      if (!dropping() && stack.length) {
        const parent = stack[stack.length - 1].name;
        if (parent === "style") { if (!safeStyle(text)) throw reject("That SVG's styles reference outside content."); out.push(text.replace(/</gu, "")); }
        else out.push(text.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z]+);)/giu, "&amp;").replace(/>/gu, "&gt;"));
      }
      continue;
    }
    const name = rawName.toLowerCase();
    if (closing) {
      const open = stack.pop();
      if (!open || open.name !== name) throw reject("That SVG is not well formed.");
      if (!open.kept) dropped -= 1;
      if (open.kept && !dropping()) out.push(`</${rawName}>`);
      continue;
    }
    if (!rootSeen && name !== "svg") throw reject("That file does not start with an SVG element.");
    rootSeen = true;
    const kept = SVG_ELEMENTS.has(name) && !dropping();
    if (kept) {
      const attributes: string[] = [];
      for (const match of (rawAttributes ?? "").matchAll(/([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gu)) {
        const attribute = match[1].toLowerCase();
        const value = match[2] ?? match[3] ?? match[4] ?? "";
        if (!SVG_ATTRIBUTES.has(attribute)) continue;
        if ((attribute === "href" || attribute === "xlink:href") && !value.trim().startsWith("#")) continue;
        if (attribute === "xmlns" && value !== "http://www.w3.org/2000/svg") continue;
        if (attribute === "xmlns:xlink" && value !== "http://www.w3.org/1999/xlink") continue;
        if (attribute !== "xmlns" && attribute !== "xmlns:xlink" && !safeStyle(value)) continue;
        attributes.push(`${match[1]}="${escapeAttribute(value)}"`);
      }
      if (name === "svg" && stack.length === 0 && !attributes.some(item => item.startsWith("xmlns="))) attributes.unshift('xmlns="http://www.w3.org/2000/svg"');
      out.push(`<${rawName}${attributes.length ? ` ${attributes.join(" ")}` : ""}${selfClosing ? "/" : ""}>`);
    }
    if (!selfClosing) {
      stack.push({ name, kept });
      if (!kept) dropped += 1;
    }
  }
  if (!rootSeen || stack.length) throw reject("That SVG is not well formed.");
  return out.join("");
}

const PAINT = /\b(?:fill|stroke|stop-color)\s*[:=]\s*(?:["']\s*)?(#[0-9a-f]{3,8}|rgba?\([^)]{0,80}\)|[a-z]+)/giu;
const NOT_A_COLOUR = new Set(["none", "transparent", "currentcolor", "inherit", "url"]);

/** A one-colour logo can follow the slide tone; it is recoloured to currentColor so the renderer decides. */
export function recolourSingleColour(svg: string): { svg: string; singleColour: boolean } {
  const colours = new Set<string>();
  for (const match of svg.matchAll(PAINT)) {
    const colour = match[1].toLowerCase().replace(/\s+/gu, "");
    if (!NOT_A_COLOUR.has(colour)) colours.add(colour);
  }
  if (colours.size === 0) {
    const root = svg.match(/^<svg\b[^>]*>/iu)?.[0] ?? "";
    return { svg: /\sfill=/iu.test(root) ? svg : svg.replace(/^<svg\b/iu, '<svg fill="currentColor"'), singleColour: true };
  }
  if (colours.size > 1) return { svg, singleColour: false };
  const [colour] = colours;
  const pattern = new RegExp(`((?:fill|stroke)\\s*[:=]\\s*(?:["']\\s*)?)${colour.replace(/[()[\].*+?^$|\\]/gu, "\\$&").replace(/,/gu, ",\\s*")}`, "giu");
  return { svg: svg.replace(pattern, "$1currentColor"), singleColour: true };
}

/** Nested layers, masks and repeated `use` cost memory and time out of all proportion to the file's size. */
function costlyToDraw(svg: string): boolean {
  let depth = 0;
  let deepest = 0;
  let elements = 0;
  for (const [, closing, selfClosing] of svg.matchAll(/<(\/?)[a-z][^>]*?(\/?)>/giu)) {
    if (closing) { depth -= 1; continue; }
    elements += 1;
    deepest = Math.max(deepest, depth + 1);
    if (!selfClosing) depth += 1;
  }
  const count = (pattern: RegExp) => svg.match(pattern)?.length ?? 0;
  return deepest > 14 || elements > 6_000 || count(/<mask\b/giu) > 4 || count(/<use\b/giu) > 8 || count(/\bmask\s*[=:]/giu) > 20;
}

// ---------- Validation ----------

/** "site" is a picture or graphic taken from the brand's own website: transparency is kept as WebP, and an SVG is drawn once, here, so nothing later has to. */
export type ImagePurpose = "logo" | "photo" | "site";

/**
 * Validates an untrusted image by signature, size and pixel count, then re-encodes it: rasters lose metadata and any
 * trailing payload, SVGs are rebuilt by the sanitiser. The caller stores only what this returns.
 */
export async function prepareImage(bytes: Buffer, purpose: ImagePurpose): Promise<PreparedImage> {
  if (bytes.length === 0) throw reject("The file is empty.");
  if (bytes.length > MAX_UPLOAD_BYTES) throw reject("Images can be at most 10 MB.");
  const type = sniffImage(bytes);
  if (!type) throw reject("Upload a PNG, JPEG or WebP image" + (purpose === "logo" ? ", or an SVG logo." : "."));
  if (type === "svg") {
    if (purpose === "photo") throw reject("Photos must be PNG, JPEG or WebP.");
    const safe = sanitizeSvg(bytes.toString("utf8"));
    if (purpose === "site") return drawSvg(safe);
    const cleaned = recolourSingleColour(safe);
    const svgBytes = Buffer.from(cleaned.svg, "utf8");
    const meta = await sharp(svgBytes, { limitInputPixels: MAX_INPUT_PIXELS }).metadata().catch(() => { throw reject("That SVG could not be drawn."); });
    if (!meta.width || !meta.height) throw reject("That SVG has no size.");
    return { bytes: svgBytes, contentType: "image/svg+xml", width: Math.min(meta.width, 10_000), height: Math.min(meta.height, 10_000), singleColour: cleaned.singleColour };
  }
  const input = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", animated: false });
  const meta = await input.metadata().catch(() => { throw reject("That image could not be read."); });
  if (!meta.width || !meta.height || meta.width > MAX_SIDE || meta.height > MAX_SIDE || meta.width * meta.height > MAX_INPUT_PIXELS) throw reject("That image has too many pixels.");
  const longSide = LONG_SIDE[purpose];
  const opaque = !meta.hasAlpha || (purpose === "site" && (await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).stats()).isOpaque);
  const pipeline = input.rotate().resize({ width: longSide, height: longSide, fit: "inside", withoutEnlargement: true });
  const encoded = purpose !== "logo" && opaque
    ? await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer({ resolveWithObject: true })
    : purpose === "site" ? await pipeline.webp({ quality: 88, alphaQuality: 100 }).toBuffer({ resolveWithObject: true })
    : await pipeline.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
  return {
    bytes: encoded.data,
    contentType: encoded.info.format === "jpeg" ? "image/jpeg" : encoded.info.format === "webp" ? "image/webp" : "image/png",
    width: encoded.info.width,
    height: encoded.info.height,
    singleColour: false,
  };
}

async function drawSvg(svg: string): Promise<PreparedImage> {
  if (costlyToDraw(svg)) throw reject("That SVG is too complex to draw.");
  const { data, info } = await sharp(Buffer.from(svg, "utf8"), { limitInputPixels: MAX_INPUT_PIXELS })
    .resize({ width: LONG_SIDE.site, height: LONG_SIDE.site, fit: "inside" }).timeout({ seconds: SVG_DRAW_SECONDS })
    .webp({ quality: 90, alphaQuality: 100 }).toBuffer({ resolveWithObject: true }).catch(() => { throw reject("That SVG could not be drawn."); });
  return { bytes: data, contentType: "image/webp", width: info.width, height: info.height, singleColour: false };
}

const FILE_NAME = /^(?:[\w-]+\.(?:jpe?g|png|webp|gif|avif|svg)|img[_-]?\d+|dsc[_-]?\d+|image|photo|picture|bild|foto|untitled)$/iu;

export const oneLine = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim();

/** Site text used as an image label is untrusted: one short line of plain text, or empty when it only names a file. */
export function cleanLabel(text: string, max = 100): string {
  const flat = oneLine(text.normalize("NFKC").replace(/[<>{}]/gu, " "));
  if (!flat || FILE_NAME.test(flat) || !/\p{L}/u.test(flat)) return "";
  if ([...flat].length <= max) return flat;
  const cut = [...flat].slice(0, max).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/u, "")}…`;
}

/**
 * A 64-bit difference hash: the image shrunk to 9×8 grey pixels, one bit per neighbour comparison. Two exports of the
 * same picture (another size, compression or a light edit) land a few bits apart; different pictures land about 32 apart.
 */
export async function differenceHash(bytes: Buffer): Promise<bigint> {
  const pixels = await sharp(bytes, { limitInputPixels: 40_000_000 }).flatten({ background: "#808080" }).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let hash = 0n;
  for (let row = 0; row < 8; row += 1) for (let column = 0; column < 8; column += 1) hash = (hash << 1n) | (pixels[row * 9 + column] > pixels[row * 9 + column + 1] ? 1n : 0n);
  return hash;
}

export function hashDistance(a: bigint, b: bigint): number {
  let bits = a ^ b;
  let count = 0;
  while (bits) { count += Number(bits & 1n); bits >>= 1n; }
  return count;
}
