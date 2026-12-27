"use client";

import type { BrandBrief, UpdateBrandRequest } from "../../../shared/studio";
import { GrowingText } from "../ui";
import type { BrandVM } from "../view";

export type BrandWords = { name: string; is: string; audience: string; voice: string };

const LIMITS: Record<keyof BrandWords, number> = { name: 100, is: 120, audience: 120, voice: 80 };

export const wordsOf = (brand: BrandVM): BrandWords => ({ name: brand.name, is: brand.brief?.short?.is ?? "", audience: brand.brief?.short?.audience ?? "", voice: brand.brief?.short?.voice ?? "" });
export const isComplete = (words: BrandWords, brand: BrandVM) => Boolean(words.name.trim() && (!brand.brief?.short || (words.is.trim() && words.audience.trim() && words.voice.trim())));

/** What to save when the owner changed the sentence. The writer reads the long brief, so a changed part replaces its long version there. */
export function changedWords(words: BrandWords, brand: BrandVM): Pick<UpdateBrandRequest, "name" | "brief"> {
  const name = words.name.trim();
  const { brief } = brand;
  const out: Pick<UpdateBrandRequest, "name" | "brief"> = name && name !== brand.name ? { name } : {};
  if (!brief?.short) return out;
  const short = { is: words.is.trim() || brief.short.is, audience: words.audience.trim() || brief.short.audience, voice: words.voice.trim() || brief.short.voice };
  if (short.is === brief.short.is && short.audience === brief.short.audience && short.voice === brief.short.voice) return out;
  const next: BrandBrief = { ...brief, short };
  if (short.is !== brief.short.is) next.positioning = [`${name || brand.name} is ${short.is}`, ...brief.positioning.slice(1)];
  if (short.audience !== brief.short.audience) next.audience = short.audience;
  if (short.voice !== brief.short.voice) next.voice = `Sounds ${short.voice}.`;
  return { ...out, brief: next };
}

/** Compact, labelled fields replace the editable sentence. Long text stays visible while editing. */
export function BrandFields({ brand, words, onChange, disabled }: { brand: BrandVM; words: BrandWords; onChange: (words: BrandWords) => void; disabled?: boolean }) {
  const field = (key: keyof BrandWords, label: string) => (
    <label className="k-field">
      <span className="k-label">{label}</span>
      <GrowingText className="k-textarea" value={words[key]} disabled={disabled} maxLength={LIMITS[key]}
        aria-invalid={!words[key].trim()} required onChange={event => onChange({ ...words, [key]: event.target.value.replace(/\n/gu, " ") })} />
    </label>
  );
  return (
    <div className="ob-fields">
      {field("name", "Business name")}
      {brand.brief?.short && <>
        {field("is", "What you do")}
        {field("audience", "Who you reach")}
        {field("voice", "How you sound")}
      </>}
    </div>
  );
}
