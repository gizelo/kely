import type { BrandKit, Language, LookId } from "../../../shared/studio";

/** Families the visuals area ships (scripts/spike/visual/fonts); every one covers Latin Extended and Cyrillic. */
export const STUDIO_FONTS = ["Inter", "Manrope", "Montserrat", "Golos Text", "Source Serif 4", "Unbounded"] as const;
export type StudioFont = (typeof STUDIO_FONTS)[number];

const FONT_MAP: [RegExp, StudioFont][] = [
  [/^inter\b/iu, "Inter"],
  [/^manrope\b/iu, "Manrope"],
  [/^montserrat\b/iu, "Montserrat"],
  [/^golos/iu, "Golos Text"],
  [/^source serif/iu, "Source Serif 4"],
  [/^unbounded\b/iu, "Unbounded"],
  [/^(?:sora|dm sans|plus jakarta|outfit|urbanist|lexend|figtree|onest|geologica|nunito|quicksand|red hat|space grotesk|satoshi|general sans|gilroy|circular|avenir|futura|product sans|google sans|eudoxus|jost|wix madefor)/iu, "Manrope"],
  [/^(?:poppins|raleway|gotham|proxima|josefin|league spartan|kanit|archivo|bebas|oswald|anton|barlow|exo|titillium)/iu, "Montserrat"],
  [/^(?:syne|clash|druk|monument|krona|tilt|dela gothic|russo|bricolage)/iu, "Unbounded"],
  [/^(?:playfair|merriweather|lora|georgia|times|garamond|eb garamond|libre baskerville|cormorant|pt serif|noto serif|crimson|dm serif|fraunces|recoleta|tiempos|baskerville|didot|bodoni|literata|newsreader|spectral|instrument serif|serif$)/iu, "Source Serif 4"],
  [/^(?:pt sans|pt root|ysabeau|rubik|fira sans|ibm plex sans|tt norms|tt commons|stem)/iu, "Golos Text"],
  [/^(?:helvetica|arial|roboto|open sans|lato|noto sans|segoe|system-ui|-apple-system|blinkmacsystemfont|sf pro|ui-sans-serif|source sans|work sans|mulish|karla|public sans|geist|sans-serif$)/iu, "Inter"],
];

const families = (stack: string) => stack.split(",").map(part => part.trim().replace(/^["']|["']$/gu, "")).filter(Boolean);

/** The first declared family, ignoring the fallbacks frameworks append ("Inter Fallback", "__Inter_abc"). */
export function primaryFamily(stack: string) {
  const [first = ""] = families(stack);
  return first.replace(/^__/u, "").replace(/_[0-9a-f]{4,}$/iu, "").replace(/_/gu, " ").replace(/\s+fallback$/iu, "").trim();
}

export function mapFont(stack: string, role: "heading" | "body"): { font: StudioFont; matched: boolean } {
  for (const family of families(stack)) {
    const clean = primaryFamily(family);
    const hit = FONT_MAP.find(([pattern]) => pattern.test(clean));
    if (hit) return { font: role === "body" && hit[1] === "Unbounded" ? "Inter" : hit[1], matched: true };
  }
  const serif = families(stack).some(family => /^serif$/iu.test(family));
  return { font: serif ? "Source Serif 4" : role === "heading" ? "Manrope" : "Inter", matched: false };
}

// ---------- Colour ----------

export type Rgb = [number, number, number];

export function parseCssColour(value: string): { rgb: Rgb; alpha: number } | null {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/iu)?.[1];
  if (hex) return { rgb: [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16)) as Rgb, alpha: 1 };
  const match = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/iu);
  if (!match) return null;
  const alphaRaw = match[4];
  const alpha = alphaRaw === undefined ? 1 : alphaRaw.endsWith("%") ? Number(alphaRaw.slice(0, -1)) / 100 : Number(alphaRaw);
  const rgb = [match[1], match[2], match[3]].map(Number) as Rgb;
  return rgb.every(channel => Number.isFinite(channel) && channel >= 0 && channel <= 255) && Number.isFinite(alpha) ? { rgb, alpha } : null;
}

export const toHex = (rgb: Rgb) => `#${rgb.map(channel => Math.round(channel).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

function luminance([r, g, b]: Rgb) {
  const channel = (value: number) => { const s = value / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: Rgb, b: Rgb) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

function hsl([r, g, b]: Rgb) {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const lightness = (max + min) / 2;
  const saturation = max === min ? 0 : (max - min) / (1 - Math.abs(2 * lightness - 1));
  return { saturation, lightness };
}

const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map(index => a[index] + (b[index] - a[index]) * t) as Rgb;
const chromatic = (rgb: Rgb) => { const { saturation, lightness } = hsl(rgb); return saturation >= 0.3 && lightness >= 0.18 && lightness <= 0.82; };

export type StyleProbe = {
  heading: { font: string; color: string } | null;
  body: { font: string; color: string } | null;
  backgrounds: [string, number][];
  foregrounds: [string, number][];
  actions: [string, number][];
  rootBackground: string;
};

function opaque(entries: [string, number][]) {
  const merged = new Map<string, { rgb: Rgb; weight: number }>();
  for (const [value, weight] of entries) {
    const parsed = parseCssColour(value);
    if (!parsed || parsed.alpha < 0.9 || !(weight > 0)) continue;
    const key = toHex(parsed.rgb);
    const current = merged.get(key);
    merged.set(key, { rgb: parsed.rgb, weight: (current?.weight ?? 0) + weight });
  }
  return [...merged.values()].sort((a, b) => b.weight - a.weight);
}

const WHITE: Rgb = [255, 255, 255];
const INK: Rgb = [25, 25, 29];

export type Palette = BrandKit["colors"] & { fromSite: boolean };

/** Assigns palette roles from computed styles: background by painted area, text by amount of text, accent from calls to action. */
export function paletteFromProbe(probe: StyleProbe | null): Palette {
  if (!probe) return { background: "#FAF9F5", surface: "#EFECE4", text: "#19191D", accent: "#6146ED", fromSite: false };
  const backgrounds = opaque(probe.backgrounds);
  const root = parseCssColour(probe.rootBackground);
  const background = backgrounds[0]?.rgb ?? (root && root.alpha >= 0.9 ? root.rgb : WHITE);
  const dark = luminance(background) < 0.2;

  const texts = opaque(probe.foregrounds);
  // Body copy is often a softer grey than headings; among the colours that carry a real share of the text, take the strongest.
  const readable = texts.filter(item => contrast(item.rgb, background) >= 4.5 && item.weight >= 0.15 * (texts[0]?.weight ?? 0));
  const text = readable.sort((a, b) => contrast(b.rgb, background) - contrast(a.rgb, background))[0]?.rgb
    ?? (contrast(INK, background) >= contrast(WHITE, background) ? INK : [245, 245, 245] as Rgb);

  const actions = opaque(probe.actions).filter(item => chromatic(item.rgb));
  const totalArea = backgrounds.reduce((sum, item) => sum + item.weight, 0) || 1;
  const totalText = texts.reduce((sum, item) => sum + item.weight, 0) || 1;
  const pool = [
    ...backgrounds.filter(item => chromatic(item.rgb)).map(item => ({ rgb: item.rgb, score: (item.weight / totalArea) * hsl(item.rgb).saturation ** 2 })),
    ...texts.filter(item => chromatic(item.rgb)).map(item => ({ rgb: item.rgb, score: 0.5 * (item.weight / totalText) * hsl(item.rgb).saturation ** 2 })),
  ].sort((a, b) => b.score - a.score);
  const accent = actions[0]?.rgb ?? pool[0]?.rgb ?? (dark ? [120, 150, 255] as Rgb : [97, 70, 237] as Rgb);

  const surface = backgrounds.slice(1).find(item => {
    if (item.weight < 0.01 * totalArea) return false;
    if (chromatic(item.rgb) && hsl(item.rgb).saturation > 0.45) return false;
    const sameSide = (luminance(item.rgb) < 0.2) === dark;
    return sameSide && distance(item.rgb, background) >= 15 && distance(item.rgb, background) <= 90 && contrast(item.rgb, text) >= 4.5;
  })?.rgb ?? (dark ? mix(background, WHITE, 0.07) : mix(background, accent, 0.08));

  return { background: toHex(background), surface: toHex(surface), text: toHex(text), accent: toHex(accent), fromSite: backgrounds.length > 0 || texts.length > 0 };
}

export function pickLook(palette: BrandKit["colors"]): LookId {
  const background = parseCssColour(palette.background)?.rgb ?? WHITE;
  return luminance(background) < 0.2 ? "block" : "editorial";
}

export function handleFor(website: string) {
  try { return new URL(website).hostname.replace(/^www\./u, "").slice(0, 80); } catch { return ""; }
}

export type KitInput = {
  name: string;
  website: string;
  language: Language;
  probe: StyleProbe | null;
  logo: { assetId: string; lightOnly: boolean; origin: "site" | "upload" } | null;
};

export function buildKit(input: KitInput): BrandKit {
  const palette = paletteFromProbe(input.probe);
  const headingStack = input.probe?.heading?.font ?? "";
  const bodyStack = input.probe?.body?.font ?? "";
  const heading = mapFont(headingStack, "heading");
  const body = mapFont(bodyStack, "body");
  const { fromSite, ...colors } = palette;
  return {
    colors,
    fonts: { heading: heading.font, body: body.font },
    logo: { assetId: input.logo?.assetId ?? null, wordmark: input.name.slice(0, 60), lightOnly: input.logo?.lightOnly ?? false },
    handle: handleFor(input.website),
    look: pickLook(colors),
    origin: {
      colors: fromSite ? "site" : "default",
      fonts: input.probe && (headingStack || bodyStack) ? "site" : "default",
      logo: input.logo?.origin ?? "none",
      siteFonts: { heading: primaryFamily(headingStack).slice(0, 120), body: primaryFamily(bodyStack).slice(0, 120) },
    },
  };
}
