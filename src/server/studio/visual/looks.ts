import type { ArchetypeId, LookId } from "../../../shared/studio";
import type { ToneName } from "./color";

type Look = {
  extraFonts: string[];
  tones: Record<ArchetypeId, ToneName>;
  /** Tone for the second of two consecutive slides with the same archetype, so neighbours never look identical. */
  altTones: Record<ArchetypeId, ToneName>;
  pager: (index: number, total: number) => string;
};

export const LOOKS: Record<LookId, Look> = {
  editorial: {
    extraFonts: ["Source Serif 4"],
    tones: { cover: "base", number: "base", quote: "surface", list: "base", cta: "base", image: "base" },
    altTones: { cover: "surface", number: "surface", quote: "base", list: "surface", cta: "surface", image: "surface" },
    pager: (i, n) => `${i} / ${n}`,
  },
  index: {
    extraFonts: ["IBM Plex Mono"],
    tones: { cover: "base", number: "base", quote: "base", list: "base", cta: "inverse", image: "base" },
    altTones: { cover: "surface", number: "surface", quote: "surface", list: "surface", cta: "base", image: "surface" },
    pager: (i, n) => `${String(i).padStart(2, "0")}/${String(n).padStart(2, "0")}`,
  },
  block: {
    extraFonts: [],
    tones: { cover: "accent", number: "base", quote: "inverse", list: "base", cta: "accent", image: "inverse" },
    altTones: { cover: "base", number: "inverse", quote: "accent", list: "inverse", cta: "inverse", image: "base" },
    pager: (i, n) => `${i}/${n}`,
  },
};
