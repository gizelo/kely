import { readFileSync } from "node:fs";
import path from "node:path";
import { SLIDE_MOTIFS, type SlideIcon, type SlideMotif, type SlideSpec } from "../../../shared/studio";
import { groundingIssues } from "./grounding";

export type ChartData = { type: "share"; values: [number] } | { type: "compare"; values: [number, number]; max: number };

/** 32-bit FNV-1a; graphics are seeded from stable ids so a re-render draws the same slide. */
export function hashSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export const fallbackMotif = (seed: string): SlideMotif => SLIDE_MOTIFS[hashSeed(`motif:${seed}`) % SLIDE_MOTIFS.length];

type Figure = { amount: number; kind: string };

/** Reads a slide figure such as "40%", "$1.2k", "24k", "3x" or "12,5 %"; anything else is not chartable. */
export function readFigure(value: string): Figure | null {
  const match = value.replace(/\s+/gu, "").match(/^([$€£₽¥]?)(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)(k|m|bn|%|x)?([$€£₽¥]?)$/iu);
  if (!match) return null;
  const [, before, digits, scale = "", after] = match;
  if (before && after) return null;
  const grouped = /^\d{1,3}(?:[.,]\d{3})+$/u.test(digits);
  const base = Number(grouped ? digits.replace(/[.,]/gu, "") : digits.replace(",", "."));
  const multiplier = { k: 1e3, m: 1e6, bn: 1e9 }[scale.toLowerCase()] ?? 1;
  const amount = base * multiplier;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const kind = scale === "%" ? "percent" : scale.toLowerCase() === "x" ? "times" : before || after || "plain";
  return { amount, kind };
}

const text = (slide: SlideSpec, name: string) => (typeof slide.slots[name] === "string" ? (slide.slots[name] as string).trim() : "");

/**
 * A chart for a number slide, only when its figures are grounded in the post text and a picture adds something:
 * a share of a whole for a percentage, or two figures of the same kind and unit side by side.
 */
export function chartFor(slide: SlideSpec, grounding: { text: string; names: string[] } | undefined): ChartData | null {
  if (slide.archetype !== "number" || !grounding) return null;
  const figures = { value: text(slide, "value"), context: text(slide, "context"), value2: text(slide, "value2"), context2: text(slide, "context2") };
  const probe: SlideSpec = { archetype: "number", slots: Object.fromEntries(Object.entries(figures).filter(([, value]) => value)) };
  if (groundingIssues([probe], grounding.text, grounding.names).length) return null;
  const first = readFigure(figures.value);
  if (!first) return null;
  const second = figures.value2 ? readFigure(figures.value2) : null;
  const sameUnit = figures.context.toLowerCase() === figures.context2.toLowerCase();
  if (second && second.kind === first.kind && sameUnit && first.amount !== second.amount) {
    const max = first.kind === "percent" && first.amount <= 100 && second.amount <= 100 ? 100 : Math.max(first.amount, second.amount);
    return { type: "compare", values: [first.amount, second.amount], max };
  }
  if (!figures.value2 && first.kind === "percent" && first.amount <= 100) return { type: "share", values: [first.amount] };
  return null;
}

type IconNode = [string, Record<string, string>][];
let icons: Record<string, IconNode> | null = null;
const ICON_ATTRIBUTE = /^[a-z][a-z-]*$/u;
const ICON_VALUE = /^[0-9a-zA-Z .,\-]*$/u;

/** Inline SVG for a vendored Lucide icon (ISC, see icons/LICENSE), stroked in the current text colour. */
export function iconSvg(name: SlideIcon): string {
  icons ??= JSON.parse(readFileSync(path.join(process.cwd(), "src/server/studio/visual/icons/lucide.json"), "utf8")) as Record<string, IconNode>;
  const node = icons[name];
  if (!node) return "";
  const children = node.map(([tag, attributes]) => {
    const pairs = Object.entries(attributes).filter(([key, value]) => ICON_ATTRIBUTE.test(key) && ICON_VALUE.test(value)).map(([key, value]) => `${key}="${value}"`);
    return `<${tag} ${pairs.join(" ")}/>`;
  });
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children.join("")}</svg>`;
}
