"use client";

import { useRef, useState } from "react";
import { brandStyle, LANGUAGES, languageHasAddress, type BrandFact, type BrandKit, type BrandStyle, type Language } from "../../../shared/studio";
import { api, LOGO_TYPES, messageOf, PHOTO_TYPES } from "../client";
import { Button, Problem, Segmented } from "../ui";
import { linesToFacts, MAX_FACTS, type AssetVM, type BrandVM } from "../view";

export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./u, ""); } catch { return url; } };

const pathOf = (url: string) => { try { const parsed = new URL(url); return parsed.pathname === "/" ? parsed.hostname.replace(/^www\./u, "") : parsed.pathname; } catch { return url; } };

export function factSourceLabel(fact: BrandFact): string {
  if (fact.source === "user") return "You told Kely";
  return fact.edited ? `${pathOf(fact.url)}, edited by you` : pathOf(fact.url);
}

/** Facts with where each came from; site facts open their page, the owner can remove any. */
export function FactList({ facts, limit, onRemove, disabled }: { facts: BrandFact[]; limit?: number; onRemove?: (id: string) => void; disabled?: boolean }) {
  const shown = limit ? facts.slice(0, limit) : facts;
  return (
    <ul className="k-facts">
      {shown.map(fact => (
        <li key={fact.id}>
          <span>{fact.claim}</span>
          <span className="k-facts-side">
            {fact.source === "user" ? <span>{factSourceLabel(fact)}</span> : <a href={fact.url} target="_blank" rel="noreferrer noopener" title={`“${fact.quote}”`}>{factSourceLabel(fact)}</a>}
            {onRemove && <Button variant="link" disabled={disabled} onClick={() => onRemove(fact.id)} aria-label={`Remove: ${fact.claim}`}>Remove</Button>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AddFact({ brand, onAdded, disabled }: { brand: BrandVM; onAdded: (facts: BrandFact[]) => Promise<void>; disabled?: boolean }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    const { facts, rejected } = linesToFacts(text, brand.facts);
    if (!text.trim() || text.trim().length < 8) return setError(`Write one fact in a sentence or two, for example "Founded in 2024 by two former researchers."`);
    if (rejected > 0) return setError(`A brand holds up to ${MAX_FACTS} facts and ${brand.facts.length} are taken. Remove some you no longer need, or add fewer lines.`);
    setBusy(true);
    try {
      await onAdded([...brand.facts, ...facts]);
      setText("");
      setError("");
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="k-field" onSubmit={event => { event.preventDefault(); void add(); }} noValidate>
      <label className="k-label" htmlFor="add-fact">A fact about {brand.name}</label>
      <textarea className="k-textarea" id="add-fact" maxLength={4000} value={text} placeholder="Founded in 2024 by two former researchers."
        onChange={event => { setText(event.target.value); setError(""); }} aria-invalid={error ? true : undefined} aria-describedby={error ? "add-fact-error" : "add-fact-help"} />
      {error ? <Problem small id="add-fact-error">{error}</Problem> : <span className="k-small" id="add-fact-help">One fact per line. Posts can quote it as something you told Kely.</span>}
      <Button type="submit" variant="plain" small busy={busy} busyLabel="Adding…" disabled={disabled}>Add the fact</Button>
    </form>
  );
}

const COLOR_NAMES: Record<keyof BrandKit["colors"], string> = { background: "Background", surface: "Surface", text: "Text", accent: "Accent" };

/** The four slide colours; each swatch opens the system colour picker when `onChange` is given. */
export function Swatches({ kit, onChange, disabled }: { kit: BrandKit; onChange?: (role: keyof BrandKit["colors"], value: string) => void; disabled?: boolean }) {
  return (
    <div className="k-swatches">
      {(Object.keys(COLOR_NAMES) as (keyof BrandKit["colors"])[]).map(role => (
        <span key={role}>
          <span className="k-swatch" style={{ background: kit.colors[role] }}>
            {onChange && <input type="color" value={kit.colors[role]} disabled={disabled} aria-label={`${COLOR_NAMES[role]} colour, ${kit.colors[role]}`} onChange={event => onChange(role, event.target.value.toUpperCase())} />}
          </span>
          <span>{COLOR_NAMES[role]}</span>
        </span>
      ))}
    </div>
  );
}

export function Logo({ brand, assets }: { brand: BrandVM; assets: AssetVM[] }) {
  const kit = brand.kit;
  const assetId = kit?.logo.assetId;
  const url = assetId ? assets.find(asset => asset.id === assetId)?.url ?? `/api/studio/assets/${assetId}` : null;
  return (
    <span className="k-brandlogo">
      {url ? <img src={url} alt={`${brand.name} logo`} /> : <span>{kit?.logo.wordmark ?? brand.name}</span>}
    </span>
  );
}

export const brandImages = (assets: AssetVM[]) => [...assets.filter(asset => asset.kind === "photo"), ...assets.filter(asset => asset.kind === "image" && asset.meta.source === "site")];

/** Brand pictures: what goes on slides and what Kely or the owner kept off, with one action each. */
export function ImageGrid({ assets, onToggle, busyId }: { assets: AssetVM[]; onToggle?: (asset: AssetVM) => void; busyId?: string }) {
  const images = brandImages(assets);
  if (!images.length) return <p>No pictures yet. Add a few photos of your team, place or product; slides with a real photo look far better than text alone.</p>;
  return (
    <ul className="k-images">
      {images.map(asset => {
        const off = Boolean(asset.meta.hidden);
        const guessedOff = off && asset.meta.hiddenBy === "model";
        const label = asset.meta.label && asset.meta.label !== "upload" ? asset.meta.label : asset.kind === "photo" ? "Your photo" : "Picture from your site";
        return (
          <li key={asset.id} className={off ? "is-off" : undefined}>
            <figure>
              <img src={asset.url} alt={label} loading="lazy" />
              <figcaption>
                <span className="k-clamp" title={guessedOff && asset.meta.hiddenReason ? `${label}. Kept off: ${asset.meta.hiddenReason}` : label}>{label}</span>
                {off ? "Kept off slides." : "Used on slides."}
                {onToggle && <>{" "}<button type="button" className="k-link is-inline" disabled={busyId === asset.id} onClick={() => onToggle(asset)}>{off ? "Use it" : "Keep it off"}</button></>}
              </figcaption>
            </figure>
          </li>
        );
      })}
    </ul>
  );
}

/** Upload buttons share one hidden input each; errors say which file and why. */
export function UploadButton({ label, kind, brandId, multiple, onUploaded, onError }: { label: string; kind: "logo" | "photo"; brandId: string; multiple?: boolean; onUploaded: (result: { asset: AssetVM; brand: BrandVM | null }) => void; onError: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, kind === "logo" ? 1 : 12);
    for (const [index, file] of list.entries()) {
      if (!(kind === "logo" ? LOGO_TYPES : PHOTO_TYPES).split(",").includes(file.type)) {
        onError(`${file.name} isn't a picture Kely can use. Add PNG, JPEG or WebP${kind === "logo" ? " or SVG" : ""} files up to 10 MB.`);
        continue;
      }
      setBusy(list.length > 1 ? `Adding ${index + 1} of ${list.length}…` : "Adding…");
      try {
        const result = await api.uploadBrandImage(brandId, kind, file);
        onUploaded({ asset: { id: result.asset.id, kind: result.asset.kind, url: result.asset.url, meta: result.asset.meta }, brand: null });
      } catch (failure) {
        onError(messageOf(failure));
      }
    }
    setBusy("");
    if (input.current) input.current.value = "";
  }
  return (
    <>
      <Button variant="plain" small busy={Boolean(busy)} busyLabel={busy} onClick={() => input.current?.click()}>{label}</Button>
      <input ref={input} type="file" hidden accept={kind === "logo" ? LOGO_TYPES : PHOTO_TYPES} multiple={multiple} onChange={event => void upload(event.target.files)} />
    </>
  );
}

/** The brand's closed voice choices and the language posts are written in. */
export function VoiceControls({ brand, style, language, onStyle, onLanguage, disabled }: { brand: BrandVM; style: BrandStyle; language: Language; onStyle: (style: BrandStyle) => void; onLanguage: (language: Language) => void; disabled?: boolean }) {
  const set = <K extends keyof BrandStyle>(key: K) => (value: NonNullable<BrandStyle[K]>) => onStyle({ ...style, [key]: value });
  return (
    <div className="k-grid-2">
      <Segmented label="Posts speak as" value={style.person} disabled={disabled} onChange={set("person")} options={[{ value: "company", label: `The company, "we"` }, { value: "founder", label: "Me, the founder" }]} />
      <Segmented label="Length" value={style.length} disabled={disabled} onChange={set("length")} options={[{ value: "short", label: "Short" }, { value: "medium", label: "Medium" }, { value: "long", label: "Long" }]} />
      <Segmented label="Emoji" value={style.emoji} disabled={disabled} onChange={set("emoji")} options={[{ value: "none", label: "None" }, { value: "some", label: "A few" }]} />
      <Segmented label="Hashtags" value={style.hashtags} disabled={disabled} onChange={set("hashtags")} options={[{ value: "none", label: "None" }, { value: "few", label: "A few at the end" }]} />
      <div className="k-field">
        <label className="k-label" htmlFor="language">Posts are written in</label>
        <select className="k-select" id="language" value={language} disabled={disabled} onChange={event => onLanguage(event.target.value as Language)}>
          {(Object.keys(LANGUAGES) as Language[]).map(code => <option key={code} value={code}>{code === "de" ? "Deutsch" : "English"}</option>)}
        </select>
        <span className="k-small">Kely reads and writes {brand.name}&apos;s posts in this language.</span>
      </div>
      {languageHasAddress(language) && (
        <Segmented label="Readers are addressed as" value={style.address ?? "formal"} disabled={disabled} onChange={set("address")}
          options={[{ value: "formal", label: "Sie" }, { value: "informal", label: "du" }]} />
      )}
    </div>
  );
}

export const styleOf = (brand: BrandVM, language = brand.language) => brandStyle({ language, kit: brand.kit });
