"use client";

import type { BrandStyle, Language } from "../../../shared/studio";

type Option<V extends string> = { value: V; label: string };

function Segmented<K extends keyof BrandStyle>({ name, legend, hint, value, options, disabled, onChange }: {
  name: K; legend: string; hint?: string; value: BrandStyle[K]; options: Option<NonNullable<BrandStyle[K]>>[]; disabled?: boolean; onChange: (value: NonNullable<BrandStyle[K]>) => void;
}) {
  return (
    <fieldset className="brand-segmented" disabled={disabled}>
      <legend>{legend}</legend>
      <div role="radiogroup" aria-label={legend}>
        {options.map(option => (
          <label key={option.value} data-checked={value === option.value || undefined}>
            <input type="radio" name={`style-${name}`} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {hint && <p className="brand-hint">{hint}</p>}
    </fieldset>
  );
}

const ADDRESS_LABELS: Record<"de" | "ru", { formal: string; informal: string }> = {
  de: { formal: "Sie (formal)", informal: "du (informal)" },
  ru: { formal: "вы (formal)", informal: "ты (informal)" },
};

/** The brand's writing style as closed choices; the same controls on the setup form and the brand page. */
export function StyleControls({ style, language, brandName, disabled, onChange }: { style: BrandStyle; language: Language; brandName?: string; disabled?: boolean; onChange: (style: BrandStyle) => void }) {
  const set = <K extends keyof BrandStyle>(key: K) => (value: NonNullable<BrandStyle[K]>) => onChange({ ...style, [key]: value });
  const company = brandName?.trim() ? `The company (“we”, “${brandName.trim()}”)` : "The company (“we”)";
  return (
    <div className="brand-style">
      <Segmented name="person" legend="Posts speak as" value={style.person} disabled={disabled} onChange={set("person")}
        options={[{ value: "company", label: company }, { value: "founder", label: "Me, the founder (“I”)" }]}
        hint={style.person === "company" ? "Your interview answers are turned into the company’s voice." : "Posts read as written by you personally."} />
      {(language === "de" || language === "ru") && (
        <Segmented name="address" legend="Readers are addressed as" value={style.address ?? "formal"} disabled={disabled} onChange={set("address")}
          options={[{ value: "formal", label: ADDRESS_LABELS[language].formal }, { value: "informal", label: ADDRESS_LABELS[language].informal }]} />
      )}
      <Segmented name="length" legend="Length" value={style.length} disabled={disabled} onChange={set("length")}
        options={[{ value: "short", label: "Short" }, { value: "medium", label: "Medium" }, { value: "long", label: "Long" }]} />
      <Segmented name="emoji" legend="Emoji" value={style.emoji} disabled={disabled} onChange={set("emoji")}
        options={[{ value: "none", label: "None" }, { value: "some", label: "A few" }]} />
      <Segmented name="hashtags" legend="Hashtags" value={style.hashtags} disabled={disabled} onChange={set("hashtags")}
        options={[{ value: "none", label: "None" }, { value: "few", label: "A few at the end" }]} />
    </div>
  );
}
