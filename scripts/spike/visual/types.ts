export type LookId = "editorial" | "index" | "block";
export type ArchetypeId = "cover" | "number" | "quote" | "list" | "cta" | "image";

export interface BrandTokens {
  name: string;
  handle: string;
  background: string;
  surface: string;
  text: string;
  accent: string;
  headingFont: string;
  bodyFont: string;
  logo: {
    /** Path relative to the post spec. SVGs are inlined and must use currentColor so they follow the slide tone. */
    src?: string;
    /** Raster logos only sit on light tones; elsewhere the wordmark is set instead. */
    lightOnly?: boolean;
    heightPx?: number;
    wordmark: string;
  };
  notes?: string;
}

export interface SlideSpec {
  archetype: ArchetypeId;
  slots: Record<string, string | string[]>;
  image?: { src: string; alt: string; focus?: string };
}

export interface PostSpec {
  id: string;
  lang: string;
  look: LookId;
  brand: BrandTokens;
  slides: SlideSpec[];
  before?: string[];
}

export interface SlotRule {
  maxChars: number;
  maxLines: number;
  required: boolean;
  /** For array slots: allowed item count. */
  items?: [number, number];
}
