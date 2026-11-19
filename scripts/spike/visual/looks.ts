import type { ArchetypeId, LookId } from "./types";

type ToneName = "base" | "surface" | "inverse" | "accent";

export const looks: Record<LookId, { label: string; extraFonts: string[]; tones: Record<ArchetypeId, ToneName>; pager: (index: number, total: number) => string }> = {
  editorial: {
    label: "Editorial: serif display, wide margins, hairline rules, accent only on numerals and markers",
    extraFonts: ["Source Serif 4"],
    tones: { cover: "base", number: "base", quote: "surface", list: "base", cta: "base", image: "base" },
    pager: (i, n) => `${i} / ${n}`,
  },
  index: {
    label: "Index: brand grotesk set tight, mono labels, ruled rows, inverse closing slide",
    extraFonts: ["IBM Plex Mono"],
    tones: { cover: "base", number: "base", quote: "base", list: "base", cta: "inverse", image: "base" },
    pager: (i, n) => `${String(i).padStart(2, "0")}/${String(n).padStart(2, "0")}`,
  },
  block: {
    label: "Block: brand colour as a field on cover and close, heavy display type, high rhythm contrast",
    extraFonts: [],
    tones: { cover: "accent", number: "base", quote: "inverse", list: "base", cta: "accent", image: "inverse" },
    pager: (i, n) => `${i}/${n}`,
  },
};
