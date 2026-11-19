import type { BrandTokens } from "./types";

type Rgb = [number, number, number];

export function parseColor(value: string): Rgb {
  const hex = value.trim().replace("#", "");
  if (/^[0-9a-f]{6}$/i.test(hex)) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (match) return match[1].split(",").slice(0, 3).map((part) => Number(part.trim())) as Rgb;
  throw new Error(`Unsupported colour ${value}`);
}

const toHex = (rgb: Rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

export function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

/** Moves `color` toward `toward` in small steps until it reaches `target` contrast against `bg`. */
function reach(color: Rgb, bg: Rgb, toward: Rgb, target: number): Rgb {
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const candidate = mix(color, toward, t);
    if (contrast(candidate, bg) >= target) return candidate;
  }
  return toward;
}

export interface Tone {
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  accentLarge: string;
  rule: string;
}

function tone(bg: Rgb, fg: Rgb, accent: Rgb | null): Tone {
  const away = luminance(bg) > 0.4 ? fg : ([255, 255, 255] as Rgb);
  const muted = reach(mix(bg, fg, 0.55), bg, fg, 5.2);
  const accentText = accent ? reach(accent, bg, away, 4.6) : fg;
  const accentLarge = accent ? reach(accent, bg, away, 3.1) : fg;
  return {
    bg: toHex(bg),
    fg: toHex(fg),
    muted: toHex(muted),
    accent: toHex(accentText),
    accentLarge: toHex(accentLarge),
    rule: toHex(mix(bg, fg, 0.22)),
  };
}

export function brandTones(brand: BrandTokens) {
  const bg = parseColor(brand.background);
  const surface = parseColor(brand.surface);
  const text = parseColor(brand.text);
  const accent = parseColor(brand.accent);
  const white: Rgb = [255, 255, 255];
  const ink = luminance(text) < luminance(bg) ? text : bg;
  const onAccent = contrast(white, accent) >= contrast(ink, accent) ? white : ink;
  return {
    onAccent: toHex(onAccent),
    tones: {
      base: tone(bg, text, accent),
      surface: tone(surface, text, accent),
      inverse: tone(text, bg, accent),
      accent: tone(accent, onAccent, null),
    },
  };
}

export function toneCss(brand: BrandTokens): string {
  const { onAccent, tones } = brandTones(brand);
  return Object.entries(tones)
    .map(([name, t]) => {
      const fill = name === "accent" ? t.fg : brand.accent;
      const onFill = name === "accent" ? t.bg : onAccent;
      return `.slide[data-tone="${name}"]{--slide-bg:${t.bg};--slide-fg:${t.fg};--slide-muted:${t.muted};--slide-accent:${t.accent};--slide-accent-large:${t.accentLarge};--slide-fill:${fill};--slide-on-fill:${onFill};--slide-rule:${t.rule};}`;
    })
    .join("\n");
}
