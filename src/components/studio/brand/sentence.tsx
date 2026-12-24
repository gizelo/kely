"use client";

import type { BrandBrief, UpdateBrandRequest } from "../../../shared/studio";
import { Blank } from "../ui";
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

/** The brand in one sentence, each underlined part open to change. Briefs written before the short phrases show only the name. */
export function BrandSentence({ brand, words, onChange, disabled }: { brand: BrandVM; words: BrandWords; onChange: (words: BrandWords) => void; disabled?: boolean }) {
  const colors = brand.kit ? [...new Set([brand.kit.colors.accent, brand.kit.colors.background, brand.kit.colors.text, brand.kit.colors.surface])].slice(0, 3) : [];
  const blank = (key: keyof BrandWords, label: string, placeholder: string) => <Blank label={label} value={words[key]} placeholder={placeholder} disabled={disabled} maxLength={LIMITS[key]} onChange={value => onChange({ ...words, [key]: value })} />;
  const looks = colors.length > 0 && <span className="k-dots" role="img" aria-label={`these colours: ${colors.join(", ")}`}>{colors.map(color => <i key={color} style={{ background: color }} />)}</span>;
  return (
    <h1 className="k-h is-m">
      {brand.brief?.short
        ? <>{blank("name", "The company's name", "The company")} is {blank("is", "What it is", "a kind of business")}. It writes for {blank("audience", "Who it writes for", "its readers")}, sounds {blank("voice", "How it sounds", "like itself")}{looks ? <> and looks like {looks}</> : null}.</>
        : <>Here&apos;s what I know about {blank("name", "The company's name", "The company")}{looks ? <>, which looks like {looks}</> : null}.</>}
    </h1>
  );
}
