import { canonicalLanguage, type Asset, type BrandKit, type Language } from "../../../shared/studio";
import { heartbeat } from "../background";
import { createAssets, listAssets, type NewAsset } from "../store";
import { STUDIO_FONTS } from "./kit";
import { SafeFetcher } from "./net";

const WEIGHTS = "400;700";
const MAX_FONT_BYTES = 1_500_000;
/** Letters this rare on the site may be missing from its font too. */
const MIN_LETTER_COUNT = 3;

/** The code points a TrueType or OpenType file has glyphs for, from its `cmap`; null when the file cannot be read. */
export function codePoints(font: Buffer): Set<number> | null {
  try {
    const tables = font.readUInt16BE(4);
    let cmap = 0;
    for (let index = 0; index < tables; index += 1) if (font.toString("latin1", 12 + index * 16, 16 + index * 16) === "cmap") cmap = font.readUInt32BE(20 + index * 16);
    if (!cmap) return null;
    const found = new Set<number>();
    for (let index = 0; index < font.readUInt16BE(cmap + 2); index += 1) {
      const at = cmap + font.readUInt32BE(cmap + 8 + index * 8);
      const format = font.readUInt16BE(at);
      if (format === 4) {
        const count = font.readUInt16BE(at + 6) / 2;
        for (let segment = 0; segment < count; segment += 1) {
          const [end, start] = [font.readUInt16BE(at + 14 + segment * 2), font.readUInt16BE(at + 16 + count * 2 + segment * 2)];
          for (let code = start; code <= end && code < 0xffff; code += 1) found.add(code);
        }
      } else if (format === 12) {
        for (let group = 0; group < Math.min(font.readUInt32BE(at + 12), 20_000); group += 1) {
          const [start, end] = [font.readUInt32BE(at + 16 + group * 12), font.readUInt32BE(at + 20 + group * 12)];
          for (let code = start; code <= Math.min(end, 0x2ffff); code += 1) found.add(code);
        }
      }
    }
    return found;
  } catch { return null; }
}

/** The letters the brand's posts will need: the ones its site uses, in the script it writes in. */
function lettersOf(text: string, language: Language): string[] {
  const script = new Intl.Locale(canonicalLanguage(language) ?? "en").maximize().script ?? "Latn";
  const counts = new Map<string, number>();
  for (const letter of text.slice(0, 60_000).match(new RegExp(`\\p{Script=${script}}`, "gu")) ?? []) counts.set(letter, (counts.get(letter) ?? 0) + 1);
  return [...counts].filter(([, count]) => count >= MIN_LETTER_COUNT).map(([letter]) => letter);
}

async function openFont(fetcher: SafeFetcher, family: string, letters: string[]): Promise<{ weight: number; bytes: Buffer }[] | null> {
  const css = await fetcher.fetch(new URL(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replaceAll("%20", "+")}:wght@${WEIGHTS}`), { limit: 256 * 1024, accept: "text/css", timeoutMs: 8_000 });
  if (css.status !== 200) return null;
  const faces = [...css.bytes.toString("utf8").matchAll(/font-weight:\s*(\d{3});[^}]{0,300}?url\((https:\/\/fonts\.gstatic\.com\/[^)\s]{1,300}\.ttf)\)/gu)].slice(0, 2);
  const files: { weight: number; bytes: Buffer }[] = [];
  for (const [, weight, url] of faces) {
    const file = await fetcher.fetch(new URL(url), { limit: MAX_FONT_BYTES, accept: "font/ttf", timeoutMs: 10_000 });
    const glyphs = file.status === 200 ? codePoints(file.bytes) : null;
    if (!glyphs || letters.some(letter => !glyphs.has(letter.codePointAt(0)!))) return null;
    files.push({ weight: Number(weight), bytes: file.bytes });
  }
  return files.length ? files : null;
}

/** The brand's font files that its kit uses now. */
export const kitFonts = (kit: Pick<BrandKit, "fonts"> | null, assets: Asset[]) => assets.filter(asset => asset.kind === "font" && (asset.meta.family === kit?.fonts.heading || asset.meta.family === kit?.fonts.body));

/**
 * Swaps the mapped fonts for the site's own families where those are openly licensed (Google Fonts) and have every
 * letter the brand writes with, and keeps their files with the brand. A family that is not open keeps its mapped font.
 */
export async function useSiteFonts(ownerId: string, brandId: string, kit: BrandKit, language: Language, text: string): Promise<BrandKit> {
  const declared = kit.origin?.fonts === "site" ? kit.origin.siteFonts : null;
  // The two bundled families without Greek letters.
  if (language === "el" && kit.origin?.fonts !== "user") kit = { ...kit, fonts: { heading: /^(?:Montserrat|Unbounded)$/u.test(kit.fonts.heading) ? "Manrope" : kit.fonts.heading, body: kit.fonts.body === "Montserrat" ? "Manrope" : kit.fonts.body } };
  if (!declared) return kit;
  const wanted = [...new Set([declared.heading, declared.body])].filter(family => /^[\p{L}\p{N} ]{2,60}$/u.test(family) && !STUDIO_FONTS.some(font => font.toLowerCase() === family.toLowerCase()));
  const stored = await listAssets(ownerId, { brandId });
  const letters = lettersOf(text, language);
  const usable = new Set<string>();
  const fetcher = new SafeFetcher();
  try {
    for (const family of wanted) {
      if (stored.some(asset => asset.kind === "font" && asset.meta.family === family)) { usable.add(family); continue; }
      const files = await openFont(fetcher, family, letters).catch(() => null);
      await heartbeat();
      if (!files) continue;
      await createAssets(ownerId, files.map(({ weight, bytes }): NewAsset => ({ brandId, kind: "font", contentType: "font/ttf", bytes, meta: { source: "site", family, weight, label: `${family} ${weight}` } })));
      usable.add(family);
    }
  } finally {
    fetcher.close();
  }
  return { ...kit, fonts: { heading: usable.has(declared.heading) ? declared.heading : kit.fonts.heading, body: usable.has(declared.body) ? declared.body : kit.fonts.body } };
}
