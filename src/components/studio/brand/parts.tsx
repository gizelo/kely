"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { addressWords, brandStyle, IDENTITY_ROLES, languageOptions, type BrandFact, type BrandKit, type BrandStyle, type Language } from "../../../shared/studio";
import { api, LOGO_TYPES, messageOf, PHOTO_TYPES } from "../client";
import { Icon } from "../icons";
import { Select } from "../select";
import { Button, GrowingText, IconButton, Modal, Problem, Segmented, SiteFrame } from "../ui";
import { firstSentences, linesToFacts, MAX_FACTS, toBrandVM, type AssetVM, type BrandVM } from "../view";
import { plain } from "./plain";

export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./u, ""); } catch { return url; } };

const pathOf = (url: string) => { try { const parsed = new URL(url); return parsed.pathname === "/" ? parsed.hostname.replace(/^www\./u, "") : parsed.pathname; } catch { return url; } };

export function factSourceLabel(fact: BrandFact): string {
  if (fact.source === "user") return "You told Kely";
  const place = fact.source === "web" ? hostOf(fact.url) : pathOf(fact.url);
  return fact.edited ? `${place}, edited by you` : place;
}

type FactActions = { onRemove?: (id: string) => void; onCorrect?: (id: string, claim: string) => Promise<boolean>; disabled?: boolean };

function Fact({ fact, last, onRemove, onCorrect, disabled }: FactActions & { fact: BrandFact; last: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null) {
    const save = async () => {
      const claim = draft.trim();
      if (!claim || disabled) return;
      if (claim === fact.claim || await onCorrect?.(fact.id, claim)) setDraft(null);
    };
    return (
      <li>
        <form className="k-fact-edit" onSubmit={event => { event.preventDefault(); void save(); }}>
          <GrowingText className="k-textarea" autoFocus aria-label="What is right" maxLength={400} value={draft} onChange={event => setDraft(event.target.value.replace(/\n/gu, " "))}
            onKeyDown={event => {
              if (event.key === "Escape") setDraft(null);
              if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); }
            }} />
          <Button type="submit" small busy={disabled} disabled={!draft.trim()}>Save</Button>
          <Button variant="link" onClick={() => setDraft(null)}>Cancel</Button>
        </form>
      </li>
    );
  }
  return (
    <li>
      {onCorrect ? <button type="button" className="k-fact" title="Not right? Click to correct it" disabled={disabled} onClick={() => setDraft(fact.claim)}>
        <span className="k-visually-hidden">Correct: </span>{fact.claim}</button> : <span>{fact.claim}</span>}
      <span className="k-facts-side">
        {fact.source === "user" ? <span><Icon name="user" size={16} />{factSourceLabel(fact)}</span> : <a href={fact.url} target="_blank" rel="noreferrer noopener" title={`“${fact.quote}”`}><Icon name="globe" size={16} />{factSourceLabel(fact)}</a>}
        {onRemove && <IconButton icon="x" label={`Take out: ${fact.claim}`} disabled={disabled || last} onClick={() => onRemove(fact.id)} />}
      </span>
    </li>
  );
}

/** Facts with where each came from; site facts open their page, the owner can correct or remove any. */
export function FactList({ facts, limit, ...actions }: FactActions & { facts: BrandFact[]; limit?: number }) {
  return <ul className="k-facts">{(limit ? facts.slice(0, limit) : facts).map(fact => <Fact key={fact.id} fact={fact} last={facts.length === 1} {...actions} />)}</ul>;
}

export function AddFact({ brand, onAdded, disabled }: { brand: BrandVM; onAdded: (facts: BrandFact[]) => Promise<boolean>; disabled?: boolean }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    const { facts, rejected } = linesToFacts(text, brand.facts);
    if (!text.trim() || text.trim().length < 8) return setError(`Write one fact in a sentence or two, for example "Founded in 2024 by two former researchers."`);
    if (rejected > 0) return setError(`A brand holds up to ${MAX_FACTS} facts and ${brand.facts.length} are taken. Remove some you no longer need, or add fewer lines.`);
    setBusy(true);
    try {
      if (!await onAdded([...brand.facts, ...facts])) return;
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
      <Button type="submit" variant="plain" small icon="plus" busy={busy} busyLabel="Adding…" disabled={disabled}>Add the fact</Button>
    </form>
  );
}

const COLOR_NAMES: Record<keyof BrandKit["colors"], string> = { background: "Background", surface: "Surface", text: "Text", accent: "Accent" };

function Palette({ kit, onChange, disabled }: { kit: BrandKit; onChange?: (role: keyof BrandKit["colors"], value: string) => void; disabled?: boolean }) {
  return (
    <div className="k-palette">
      {(Object.keys(COLOR_NAMES) as (keyof BrandKit["colors"])[]).map(role => (
        <div key={role}>
          <span className="k-swatch" style={{ background: kit.colors[role] }}>
            {onChange && <><i aria-hidden="true"><Icon name="pen" size={18} /></i><input type="color" value={kit.colors[role]} disabled={disabled} aria-label={`${COLOR_NAMES[role]} colour, ${kit.colors[role]}`} onChange={event => onChange(role, event.target.value.toUpperCase())} /></>}
          </span>
          <b>{COLOR_NAMES[role]}</b>
          <span>{kit.colors[role].toUpperCase()}</span>
        </div>
      ))}
    </div>
  );
}

function Logo({ brand, assets }: { brand: BrandVM; assets: AssetVM[] }) {
  const assetId = brand.kit?.logo.assetId;
  const url = assetId ? assets.find(asset => asset.id === assetId)?.url ?? `/api/studio/assets/${assetId}` : null;
  return url ? <img src={url} alt={`${brand.name} logo`} /> : <span>{brand.kit?.logo.wordmark ?? brand.name}</span>;
}

function Specimen({ use, family, site, sample }: { use: "Headings" | "Text"; family: string; site?: string; sample: string }) {
  return (
    <div className={use === "Headings" ? "is-heading" : undefined}>
      <p style={{ fontFamily: `"Site ${family}", "Brand ${family}", var(--font)` }}>{sample}</p>
      <span><b>{family}</b> {use.toLowerCase()}{site && site.toLowerCase() !== family.toLowerCase() ? `, closest to ${site} on your site` : ""}</span>
    </div>
  );
}

/** The brand's own font files, so its type is shown in the real thing. */
function SiteFonts({ assets }: { assets: AssetVM[] }) {
  const faces = assets.flatMap(({ kind, url, meta }) => (kind === "font" && meta.family && /^[\p{L}\p{N} ]+$/u.test(meta.family) ? [`@font-face{font-family:"Site ${meta.family}";src:url("${url}");font-weight:${meta.weight ?? 400}}`] : []));
  return faces.length ? <style>{faces.join("")}</style> : null;
}

function Look({ identity }: { identity: NonNullable<BrandKit["identity"]> }) {
  const [full, setFull] = useState(false);
  const notes = ([["Shapes", identity.shapes], ["Pictures", identity.photos], ["Type", identity.type], ["Would look foreign", identity.avoid.join(". ")]] as const).filter(([, text]) => text);
  return (
    <div className="k-tile is-look">
      <h2>The look</h2>
      <p>{identity.summary}</p>
      {identity.devices.length > 0 && <ul className="k-devices">{identity.devices.map(device => <li key={device}><span className={full ? undefined : "k-clamp"}>{device}</span></li>)}</ul>}
      {full && notes.length > 0 && <dl className="k-traits">{notes.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>}
      <div><Button variant="plain" small aria-expanded={full} onClick={() => setFull(!full)}>{full ? "Show less" : "Show all Kely noted"}</Button></div>
    </div>
  );
}

export function BrandBoard({ brand, assets, onColor, disabled, logoAction, colorAction }: { brand: BrandVM; assets: AssetVM[]; onColor?: (role: keyof BrandKit["colors"], value: string) => void; disabled?: boolean; logoAction?: ReactNode; colorAction?: ReactNode }) {
  const { kit } = brand;
  if (!kit) return null;
  const host = hostOf(brand.website);
  const page = assets.findLast(asset => asset.meta.role === "page" && !asset.meta.hidden);
  const { identity, origin } = kit;
  return (
    <section className="k-board" aria-label={`How ${brand.name} looks`}>
      <div className="k-tile is-logo">
        <h2>Logo</h2>
        <div className="k-logo-stage"><Logo brand={brand} assets={assets} /></div>
        {!kit.logo.assetId && <p className="k-small">No logo found, so slides use the name in text.</p>}
        {logoAction}
      </div>
      <div className="k-tile is-colours">
        <h2>Colors</h2>
        <Palette kit={kit} onChange={onColor} disabled={disabled} />
        {origin?.colors === "default" && <p className="k-small">{host ? `I couldn't find colors on ${host}, so slides start in neutral ones.` : "Slides start in neutral colours."}</p>}
        {colorAction}
      </div>
      {page && (
        <figure className="k-tile is-page">
          <h2>Your site</h2>
          <SiteFrame host={host}><img src={page.url} alt={`The home page of ${host}`} loading="lazy" /></SiteFrame>
        </figure>
      )}
      <div className="k-tile is-type">
        <h2>Type</h2>
        <SiteFonts assets={assets} />
        <Specimen use="Headings" family={kit.fonts.heading} site={origin?.siteFonts.heading} sample={brand.name} />
        <Specimen use="Text" family={kit.fonts.body} site={origin?.siteFonts.body} sample={firstSentences(plain(brand.voiceSample ?? brand.brief?.sample ?? brand.facts[0]?.quote ?? "The quick brown fox jumps over the lazy dog."), 120)} />
      </div>
      {identity && <Look identity={identity} />}
    </section>
  );
}

/** What may go on slides from the brand's own material; the site screenshot is only for looking at. */
export const brandImages = (all: AssetVM[]) => brandMaterial(all.filter(asset => !asset.meta.hidden));
const brandMaterial = (assets: AssetVM[]) => [...assets.filter(asset => asset.kind === "photo"), ...assets.filter(asset => asset.kind === "image" && asset.meta.source !== "upload" && asset.meta.role !== "page")];
const isGraphic = (asset: AssetVM) => Boolean(asset.meta.role && IDENTITY_ROLES.includes(asset.meta.role));

const pictureLabel = ({ kind, meta }: AssetVM) => (meta.label && meta.label !== "upload" ? meta.label : kind === "photo" ? "Your photo" : meta.source === "generated" ? "Made by Kely in your style" : "From your site");

function Pictures({ images, onOpen, children }: { images: AssetVM[]; onOpen: (asset: AssetVM) => void; children?: ReactNode }) {
  return (
    <ul className="k-images">
      {images.map(asset => {
        const label = pictureLabel(asset);
        return (
          <li key={asset.id} className={asset.meta.cutout || isGraphic(asset) ? "is-whole" : undefined}>
            <figure>
              <button type="button" aria-label={`Open: ${label}`} onClick={() => onOpen(asset)}><img src={asset.url} alt="" loading="lazy" /></button>
              <figcaption><span className="k-clamp" title={label}>{label}</span></figcaption>
            </figure>
          </li>
        );
      })}
      {children && <li className="is-add">{children}</li>}
    </ul>
  );
}

export function BrandPictures({ assets, onDelete, busy, add }: { assets: AssetVM[]; onDelete: (asset: AssetVM) => Promise<boolean>; busy?: boolean; add?: ReactNode }) {
  const [open, setOpen] = useState<AssetVM | null>(null);
  const images = brandImages(assets);
  const graphics = images.filter(isGraphic);
  const photos = images.filter(asset => !isGraphic(asset));
  return (
    <>
      <section className="k-sec" aria-labelledby="photos-title">
        <div className="k-sec-head"><h2 id="photos-title">Photos and products</h2></div>
        {photos.length === 0 && <p>No pictures yet. A real photo of your team, place or product makes slides look far better than text alone.</p>}
        {(photos.length > 0 || add) && <Pictures images={photos} onOpen={setOpen}>{add}</Pictures>}
      </section>
      {graphics.length > 0 && (
        <section className="k-sec" aria-labelledby="graphics-title">
          <div className="k-sec-head"><h2 id="graphics-title">Graphics</h2></div>
          <Pictures images={graphics} onOpen={setOpen} />
        </section>
      )}
      {open && <Modal label={pictureLabel(open)} close={() => setOpen(null)} busy={busy} onStep={step => {
        const at = images.findIndex(asset => asset.id === open.id);
        setOpen(images[(at + step + images.length) % images.length]);
      }}>
        <img className="k-picture" src={open.url} alt={pictureLabel(open)} />
        <div className="post-dialog-actions"><Button variant="plain" small busy={busy} busyLabel="Deleting…" onClick={() => void onDelete(open).then(done => { if (done) setOpen(null); })}>Delete picture</Button></div>
      </Modal>}
    </>
  );
}

/** Upload buttons share one hidden input each; errors say which file and why. */
export function UploadButton({ label, kind, brandId, multiple, tile, onUploaded, onError, onBusy }: { label: string; tile?: boolean; kind: "logo" | "photo"; brandId: string; multiple?: boolean; onUploaded: (result: { asset: AssetVM; brand: BrandVM }) => void; onError: (message: string) => void; onBusy?: (busy: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    onBusy?.(true);
    const list = Array.from(files).slice(0, kind === "logo" ? 1 : 12);
    for (const [index, file] of list.entries()) {
      if (!(kind === "logo" ? LOGO_TYPES : PHOTO_TYPES).split(",").includes(file.type)) {
        onError(`${file.name} isn't a picture Kely can use. Add PNG, JPEG or WebP${kind === "logo" ? " or SVG" : ""} files up to 10 MB.`);
        continue;
      }
      setBusy(list.length > 1 ? `Adding ${index + 1} of ${list.length}…` : "Adding…");
      try {
        const result = await api.uploadBrandImage(brandId, kind, file);
        onUploaded({ asset: { id: result.asset.id, kind: result.asset.kind, url: result.asset.url, meta: result.asset.meta }, brand: toBrandVM(result.brand) });
      } catch (failure) {
        onError(messageOf(failure));
      }
    }
    setBusy("");
    onBusy?.(false);
    if (input.current) input.current.value = "";
  }
  return (
    <>
      <Button variant="plain" small icon={tile ? "plus" : "upload"} className={tile ? "k-add" : undefined} busy={Boolean(busy)} busyLabel={busy} onClick={() => input.current?.click()}>{label}</Button>
      <input ref={input} type="file" hidden accept={kind === "logo" ? LOGO_TYPES : PHOTO_TYPES} multiple={multiple} onChange={event => void upload(event.target.files)} />
    </>
  );
}

export function LanguageSelect({ language, onChange, disabled }: { language: Language; onChange: (language: Language) => void; disabled?: boolean }) {
  const options = useMemo(languageOptions, []);
  return <Select value={language} options={options} search="Find a language" label="Post language" disabled={disabled} onChange={onChange} />;
}

/** The brand's closed voice choices and the language posts are written in. */
export function VoiceControls({ brand, style, language, onStyle, onLanguage, disabled }: { brand: BrandVM; style: BrandStyle; language: Language; onStyle: (style: BrandStyle) => void; onLanguage: (language: Language) => void; disabled?: boolean }) {
  const set = <K extends keyof BrandStyle>(key: K) => (value: NonNullable<BrandStyle[K]>) => onStyle({ ...style, [key]: value });
  const address = addressWords(language);
  return (
    <div className="k-grid-2">
      <Segmented label="Posts speak as" value={style.person} disabled={disabled} onChange={set("person")} options={[{ value: "company", label: `The company, "we"` }, { value: "founder", label: "Me, the founder" }]} />
      <Segmented label="Length" value={style.length} disabled={disabled} onChange={set("length")} options={[{ value: "short", label: "Short" }, { value: "medium", label: "Medium" }, { value: "long", label: "Long" }]} />
      <Segmented label="Emoji" value={style.emoji} disabled={disabled} onChange={set("emoji")} options={[{ value: "none", label: "None" }, { value: "some", label: "A few" }]} />
      <Segmented label="Hashtags" value={style.hashtags} disabled={disabled} onChange={set("hashtags")} options={[{ value: "none", label: "None" }, { value: "few", label: "A few at the end" }]} />
      <div className="k-field">
        <span className="k-label">Post language</span>
        <LanguageSelect language={language} disabled={disabled} onChange={onLanguage} />
        <span className="k-small">New posts for {brand.name} use this language. This profile is translated too.</span>
      </div>
      {address && (
        <Segmented label="Readers are addressed as" value={style.address ?? "formal"} disabled={disabled} onChange={set("address")}
          options={[{ value: "formal", label: address.formal }, { value: "informal", label: address.informal }]} />
      )}
    </div>
  );
}

export const styleOf = (brand: BrandVM, language = brand.language) => brandStyle({ language, kit: brand.kit });
