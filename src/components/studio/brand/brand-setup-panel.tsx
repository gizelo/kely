"use client";

import { useState, type FormEvent } from "react";
import { brandStyle, LANGUAGES, USER_FACT_URL, type BrandFact, type BrandStyle, type Language } from "../../../shared/studio";
import { studioApi } from "../api";
import { StyleControls } from "./style-controls";
import { LOGO_TYPES, PHOTO_TYPES, uploadBrandImage } from "./upload";

const MAX_EXAMPLES = 20;
const MAX_PHOTOS = 12;

/** Lines of owner-supplied text become facts in the owner's own words; long paragraphs are split at sentence ends. */
export function linesToFacts(text: string, website: string, firstId: number): BrandFact[] {
  const lines = text.split(/\n+/u).flatMap(line => line.length <= 400 ? [line] : line.split(/(?<=[.!?])\s+/u)).map(line => line.trim().slice(0, 400)).filter(line => line.length >= 3);
  return lines.slice(0, 40).map((claim, index) => ({ id: `F${firstId + index}`, claim, quote: claim, url: website || USER_FACT_URL, source: "user" as const }));
}

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const HASHTAG = /(?<![\p{L}\p{N}&#])#\p{L}/u;

export function BrandSetupPanel() {
  const [examples, setExamples] = useState<string[]>([""]);
  const [website, setWebsite] = useState("");
  const [name, setName] = useState("");
  const [language, setLanguage] = useState<Language>("en");
  const [chosen, setChosen] = useState<Partial<BrandStyle>>({});
  const [logo, setLogo] = useState<File | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  // Emoji and hashtags follow the pasted examples until the owner picks them.
  const pasted = examples.join("\n");
  const style: BrandStyle = { ...brandStyle({ language, kit: null }), emoji: EMOJI.test(pasted) ? "some" : "none", hashtags: HASHTAG.test(pasted) ? "few" : "none", ...chosen };
  const changeStyle = (next: BrandStyle) => setChosen(current => ({ ...current, ...Object.fromEntries(Object.entries(next).filter(([key, value]) => style[key as keyof BrandStyle] !== value)) }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const site = website.trim() && !/^https?:\/\//iu.test(website.trim()) ? `https://${website.trim()}` : website.trim();
    setError("");
    setWarnings([]);
    setBusy("Saving your brand…");
    let brandId: string;
    try {
      const { brand } = await studioApi.createBrand({
        name: name.trim(),
        website: site,
        language,
        examples: examples.map(text => text.trim()).filter(Boolean).slice(0, MAX_EXAMPLES).map(text => ({ text: text.slice(0, 5000), url: null })),
      });
      brandId = brand.id;
      setCreated(brand.id);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy("");
      return;
    }
    const problems: string[] = [];
    const facts = linesToFacts(String(form.get("facts") ?? ""), site, 1);
    if (facts.length) await studioApi.updateBrand(brandId, { facts }).catch((failure: Error) => problems.push(`Your notes were not saved: ${failure.message}`));
    const uploads: [("logo" | "photo"), File][] = [...(logo ? [["logo", logo] as ["logo", File]] : []), ...photos.slice(0, MAX_PHOTOS).map(file => ["photo", file] as ["photo", File])];
    for (const [index, [kind, file]] of uploads.entries()) {
      setBusy(`Uploading ${kind === "logo" ? "the logo" : `photo ${index + (logo ? 0 : 1)} of ${photos.length}`}…`);
      await uploadBrandImage(brandId, kind, file).catch((failure: Error) => problems.push(failure.message));
    }
    setBusy("Starting the analysis…");
    await studioApi.analyzeBrand(brandId, { style }).catch((failure: Error) => problems.push(failure.message));
    if (problems.length) {
      setWarnings(problems);
      setBusy("");
      return;
    }
    window.location.assign(`/studio/brand/${brandId}`);
  }

  return (
    <section className="studio-card" aria-labelledby="brand-setup-title">
      <h2 id="brand-setup-title">Your brand</h2>
      <p className="studio-muted">Kely reads your website once and keeps only what it can quote from it. You check everything before the first post.</p>
      <form className="studio-form" style={{ marginTop: 16 }} onSubmit={event => void submit(event)}>
        <div className="studio-form-row">
          <label>Brand name<input name="name" required maxLength={100} autoComplete="organization" value={name} onChange={event => setName(event.target.value)} /></label>
          <label><span>Website <span className="studio-muted">(optional)</span></span><input name="website" inputMode="url" placeholder="example.com" maxLength={2000} value={website} onChange={event => setWebsite(event.target.value)} /></label>
          <label>Posts are written in<select name="language" value={language} onChange={event => setLanguage(event.target.value as Language)}>{Object.entries(LANGUAGES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>

        <label>
          <span>{website.trim() ? "Anything your site does not say?" : "No website? Tell Kely the basics"} <span className="studio-muted">(optional, one fact per line)</span></span>
          <textarea name="facts" maxLength={8000} placeholder={"We roast coffee in small batches in Leipzig.\nMost of our customers are offices with 10–50 people."} />
        </label>

        <fieldset className="brand-examples" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Example posts <span className="studio-muted">(optional, up to {MAX_EXAMPLES})</span></legend>
          <p className="brand-hint">Paste posts you have published or like. Kely learns the voice only from these; without them it will say it has no house style yet.</p>
          {examples.map((text, index) => (
            <textarea key={index} aria-label={`Example post ${index + 1}`} maxLength={5000} value={text} placeholder={index === 0 ? "Paste one post here" : "Another post"} onChange={event => setExamples(list => list.map((item, at) => (at === index ? event.target.value : item)))} />
          ))}
          {examples.length < MAX_EXAMPLES && <div><button type="button" className="brand-link" onClick={() => setExamples(list => [...list, ""])}>Add another post</button></div>}
        </fieldset>

        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>How posts sound</legend>
          <p className="brand-hint">Set once for the brand; every post follows it. You can change it later on the brand page.</p>
          <StyleControls style={style} language={language} brandName={name} onChange={changeStyle} />
        </fieldset>

        <div className="studio-form-row">
          <div>
            <label className="brand-file">Logo <input type="file" accept={LOGO_TYPES} onChange={event => setLogo(event.target.files?.[0] ?? null)} /><span>{logo ? logo.name : "Choose a file"}</span></label>
            <p className="brand-hint">Optional. SVG or PNG works best. Without one, Kely tries the logo on your site.</p>
          </div>
          <div>
            <label className="brand-file">Brand photos <input type="file" accept={PHOTO_TYPES} multiple onChange={event => setPhotos(Array.from(event.target.files ?? []).slice(0, MAX_PHOTOS))} /><span>{photos.length ? `${photos.length} selected` : "Choose photos"}</span></label>
            <p className="brand-hint">Optional, up to {MAX_PHOTOS}. Real photos of your team, place or product make slides look far better than text alone.</p>
          </div>
        </div>

        {error && <p className="studio-alert" role="alert">{error}</p>}
        {warnings.length > 0 && created && (
          <div className="studio-alert" role="alert">
            <p style={{ margin: "0 0 6px" }}>Your brand was saved, but not everything went through:</p>
            <ul style={{ margin: "0 0 8px", paddingLeft: 18 }}>{warnings.map(item => <li key={item}>{item}</li>)}</ul>
            <a href={`/studio/brand/${created}`}>Continue to the brand</a>
          </div>
        )}
        <div className="studio-actions" style={{ marginTop: 4 }}>
          <button className="button primary" type="submit" disabled={Boolean(busy) || Boolean(created)}>{busy || "Analyse my brand"}</button>
        </div>
      </form>
    </section>
  );
}
