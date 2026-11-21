"use client";

import { useRef, useState } from "react";
import { brandStyle, LANGUAGES, languageHasAddress, USER_FACT_URL, type BrandFact, type BrandKit, type BrandStyle, type Language } from "../../../shared/studio";
import { api, LOGO_TYPES, messageOf, PHOTO_TYPES } from "../client";
import { Button, FieldError, Segmented } from "../ui";
import { factHost, factLineCount, linesToFacts, MAX_FACTS, type AssetVM, type BrandVM } from "../view";

export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./u, ""); } catch { return url; } };

const pathOf = (url: string) => { try { const parsed = new URL(url); return parsed.pathname === "/" ? parsed.hostname.replace(/^www\./u, "") : parsed.pathname; } catch { return url; } };

export function factSourceLabel(fact: BrandFact): string {
  if (fact.source === "user") return "You told Kely";
  return fact.edited ? `${pathOf(fact.url)} · edited by you` : pathOf(fact.url);
}

/** Facts with where each came from; site facts open their page, the owner can remove any. */
export function FactList({ facts, limit, onRemove, disabled }: { facts: BrandFact[]; limit?: number; onRemove?: (id: string) => void; disabled?: boolean }) {
  const shown = limit ? facts.slice(0, limit) : facts;
  return (
    <ul className="s-fact-list">
      {shown.map(fact => (
        <li key={fact.id}>
          <span>{fact.claim}</span>
          <span className="s-fact-actions">
            {fact.source === "user" ? <span className="s-src">{factSourceLabel(fact)}</span> : <a className="s-src" href={fact.url} target="_blank" rel="noreferrer noopener" title={`“${fact.quote}”`}>{factSourceLabel(fact)}</a>}
            {onRemove && <Button variant="quiet" size="tiny" disabled={disabled} onClick={() => onRemove(fact.id)} aria-label={`Remove: ${fact.claim}`}>Remove</Button>}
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
    const facts = linesToFacts(text, brand.facts, "", USER_FACT_URL);
    if (!text.trim() || text.trim().length < 8) return setError(`Write one fact in a sentence or two, for example "Founded in 2024 by two former researchers."`);
    if (facts.length < factLineCount(text)) return setError(`A brand holds up to ${MAX_FACTS} facts and ${brand.facts.length} are taken. Remove some you no longer need, or add fewer lines.`);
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
    <form className="s-stack" style={{ gap: 10 }} onSubmit={event => { event.preventDefault(); void add(); }} noValidate>
      <label className="k-label" htmlFor="add-fact">A fact about {brand.name}</label>
      <textarea className="k-textarea" id="add-fact" maxLength={4000} value={text} style={{ minHeight: 80 }} placeholder="Founded in 2024 by two former researchers."
        onChange={event => { setText(event.target.value); setError(""); }} aria-invalid={error ? true : undefined} aria-describedby={error ? "add-fact-error" : "add-fact-help"} />
      {error ? <FieldError id="add-fact-error">{error}</FieldError> : <span className="k-help" id="add-fact-help">One fact per line. Posts can quote it as something you told Kely.</span>}
      <Button type="submit" variant="dark" busy={busy} busyLabel="Adding…" disabled={disabled} style={{ alignSelf: "flex-start" }}>Add the fact</Button>
    </form>
  );
}

const COLOR_NAMES: Record<keyof BrandKit["colors"], string> = { background: "Background", surface: "Surface", text: "Text", accent: "Accent" };

/** The four slide colours; each swatch opens the system colour picker when `onChange` is given. */
export function Swatches({ kit, onChange, disabled }: { kit: BrandKit; onChange?: (role: keyof BrandKit["colors"], value: string) => void; disabled?: boolean }) {
  return (
    <div className="s-swatches">
      {(Object.keys(COLOR_NAMES) as (keyof BrandKit["colors"])[]).map(role => (
        <span key={role} className="s-stack" style={{ gap: 6, alignItems: "center" }}>
          <span className="s-swatch" style={{ background: kit.colors[role] }}>
            {onChange && <input type="color" value={kit.colors[role]} disabled={disabled} aria-label={`${COLOR_NAMES[role]} colour, ${kit.colors[role]}`} onChange={event => onChange(role, event.target.value.toUpperCase())} />}
          </span>
          <span className="ui-small">{COLOR_NAMES[role]}</span>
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
    <span className="s-logo">
      {url ? <img src={url} alt={`${brand.name} logo`} /> : <span className="s-logo-text" style={{ color: kit?.colors.text }}>{kit?.logo.wordmark ?? brand.name}</span>}
    </span>
  );
}

export const brandImages = (assets: AssetVM[]) => [...assets.filter(asset => asset.kind === "photo"), ...assets.filter(asset => asset.kind === "image" && asset.meta.source === "site")];

/** Brand pictures: what goes on slides and what Kely or the owner kept off, with one action each. */
export function ImageGrid({ assets, onToggle, busyId }: { assets: AssetVM[]; onToggle?: (asset: AssetVM) => void; busyId?: string }) {
  const images = brandImages(assets);
  if (!images.length) return <p className="ui-small muted">No pictures yet. Add a few photos of your team, place or product; slides with a real photo look far better than text alone.</p>;
  return (
    <ul className="s-images">
      {images.map(asset => {
        const off = Boolean(asset.meta.hidden);
        const guessedOff = off && asset.meta.hiddenBy === "model";
        const label = asset.meta.label && asset.meta.label !== "upload" ? asset.meta.label : asset.kind === "photo" ? "Your photo" : "Picture from your site";
        return (
          <li key={asset.id}>
            <figure className="s-img-figure">
              <div className={`s-img${off ? " is-off" : ""}${guessedOff ? " s-guess" : ""}`}>
                <img src={asset.url} alt={label} loading="lazy" />
                {guessedOff && <span className="s-img-flag">Kept off</span>}
              </div>
              <figcaption>
                <span className="s-clamp" title={guessedOff && asset.meta.hiddenReason ? `${label}. Kept off: ${asset.meta.hiddenReason}` : label}>{label}</span>
                {off ? "Kept off" : "On slides"}
                {onToggle && <>{" "}<button type="button" className="k-link" disabled={busyId === asset.id} onClick={() => onToggle(asset)}>{off ? "use it" : "keep it off"}</button></>}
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
      <Button busy={Boolean(busy)} busyLabel={busy} onClick={() => input.current?.click()}>{label}</Button>
      <input ref={input} type="file" hidden accept={kind === "logo" ? LOGO_TYPES : PHOTO_TYPES} multiple={multiple} onChange={event => void upload(event.target.files)} />
    </>
  );
}

const ADDRESS: Record<"de" | "ru", { formal: string; informal: string }> = { de: { formal: "Sie", informal: "du" }, ru: { formal: "вы", informal: "ты" } };

/** Model text sometimes carries its internal fact ids ("(F1)", "[F2, F3]") or a leading "Inferred:"; the owner never sees those. */
export const plain = (text: string) => text.replace(/\s*[([]F\d+(?:\s*[,;]\s*F\d+)*[)\]]/gu, "").replace(/^\s*(Inferred|Guess)\s*:\s*/iu, "").trim();

export function styleSummary(style: BrandStyle): string {
  const person = style.person === "company" ? `Company voice ("we")` : `Founder's voice ("I")`;
  const emoji = style.emoji === "none" ? "no emoji" : "a few emoji";
  const tags = style.hashtags === "none" ? "no hashtags" : "a few hashtags";
  return `${person}, ${emoji}, ${tags}, ${style.length} length.`;
}

/** The brand's closed voice choices and the language posts are written in. */
export function VoiceControls({ brand, style, language, onStyle, onLanguage, disabled }: { brand: BrandVM; style: BrandStyle; language: Language; onStyle: (style: BrandStyle) => void; onLanguage: (language: Language) => void; disabled?: boolean }) {
  const set = <K extends keyof BrandStyle>(key: K) => (value: NonNullable<BrandStyle[K]>) => onStyle({ ...style, [key]: value });
  return (
    <div className="s-grid-2">
      <Segmented label="Posts speak as" value={style.person} disabled={disabled} onChange={set("person")} options={[{ value: "company", label: `The company, "we"` }, { value: "founder", label: "Me, the founder" }]} />
      <Segmented label="Length" value={style.length} disabled={disabled} onChange={set("length")} options={[{ value: "short", label: "Short" }, { value: "medium", label: "Medium" }, { value: "long", label: "Long" }]} />
      <Segmented label="Emoji" value={style.emoji} disabled={disabled} onChange={set("emoji")} options={[{ value: "none", label: "None" }, { value: "some", label: "A few" }]} />
      <Segmented label="Hashtags" value={style.hashtags} disabled={disabled} onChange={set("hashtags")} options={[{ value: "none", label: "None" }, { value: "few", label: "A few at the end" }]} />
      <div className="k-field">
        <label className="k-label" htmlFor="language">Posts are written in</label>
        <select className="k-select" id="language" value={language} disabled={disabled} onChange={event => onLanguage(event.target.value as Language)}>
          {(Object.keys(LANGUAGES) as Language[]).map(code => <option key={code} value={code}>{code === "ru" ? "Русский" : code === "de" ? "Deutsch" : "English"}</option>)}
        </select>
        <span className="k-help">Kely reads and writes {brand.name}&apos;s posts in this language.</span>
      </div>
      {languageHasAddress(language) && (
        <Segmented label="Readers are addressed as" value={style.address ?? "formal"} disabled={disabled} onChange={set("address")}
          options={[{ value: "formal", label: ADDRESS[language as "de" | "ru"].formal }, { value: "informal", label: ADDRESS[language as "de" | "ru"].informal }]} />
      )}
    </div>
  );
}

export const styleOf = (brand: BrandVM, language = brand.language) => brandStyle({ language, kit: brand.kit });
export const factCountFromSite = (brand: BrandVM) => brand.facts.filter(fact => fact.source !== "user").length;
export { factHost };
