"use client";

import { useEffect, useMemo, useState } from "react";
import { brandStyle, USER_FACT_URL, type Asset, type BrandBrief, type BrandFact, type BrandKit, type LookId } from "../../../shared/studio";
import { STUDIO_FONTS } from "../../../server/studio/brand/kit";
import { studioApi } from "../api";
import type { BrandPanelProps } from "../types";
import { linesToFacts } from "./brand-setup-panel";
import { BrandImages } from "./brand-images";
import { StyleControls } from "./style-controls";
import { LOGO_TYPES, PHOTO_TYPES, uploadBrandImage } from "./upload";

type Props = BrandPanelProps & { assets?: Asset[]; onAssets?: (assets: Asset[]) => void };

const LOOKS: Record<LookId, string> = {
  editorial: "Editorial: calm, wide margins, serif headlines",
  index: "Index: tight grotesk, mono labels, ruled rows",
  block: "Block: brand colour fields, heavy type",
};
const COLOR_LABELS: Record<keyof BrandKit["colors"], string> = { background: "Background", surface: "Surface", text: "Text", accent: "Accent" };

const lines = (items: string[] | undefined) => (items ?? []).join("\n");
const unlines = (text: string, max: number, limit: number) => text.split("\n").map(item => item.trim().slice(0, max)).filter(Boolean).slice(0, limit);
const hostPath = (url: string) => { try { const parsed = new URL(url); return `${parsed.hostname.replace(/^www\./u, "")}${parsed.pathname === "/" ? "" : parsed.pathname}`; } catch { return url; } };

function Tag({ kind, children }: { kind: "site" | "user" | "inferred"; children: string }) {
  return <span className="brand-tag" data-kind={kind}>{children}</span>;
}

function factTag(fact: BrandFact) {
  if (fact.source === "user") return <Tag kind="user">Added by you</Tag>;
  if (fact.edited) return <Tag kind="user">Quote checked · claim edited by you</Tag>;
  return <Tag kind="site">Quote checked on your site</Tag>;
}

function nextFactNumber(facts: BrandFact[]) {
  return Math.max(0, ...facts.map(fact => Number(fact.id.slice(1)))) + 1;
}

/** The review screen: facts with their evidence, the brief Kely inferred and the visual kit, all correctable before confirming. */
export function BrandReviewPanel({ brand, busy, update, assets = [], onAssets }: Props) {
  const [facts, setFacts] = useState(brand.facts);
  const [brief, setBrief] = useState(brand.brief);
  const [kit, setKit] = useState(brand.kit);
  const [style, setStyle] = useState(() => brandStyle(brand));
  const [dirty, setDirty] = useState(false);
  const [draftFact, setDraftFact] = useState("");
  const [uploading, setUploading] = useState("");
  const [uploadError, setUploadError] = useState("");

  useEffect(() => {
    if (dirty) return;
    setFacts(brand.facts);
    setBrief(brand.brief);
    setKit(brand.kit);
    setStyle(brandStyle(brand));
  }, [brand, dirty]);

  const touch = () => setDirty(true);
  const analyzing = brand.status === "analyzing";
  const reviewable = brand.status === "review" || brand.status === "ready";
  const canAnalyze = ["draft", "review", "ready"].includes(brand.status) || (brand.status === "failed" && brand.error?.step === "analyze");
  const siteFacts = facts.filter(fact => fact.source !== "user");
  const logoAsset = kit?.logo.assetId ? assets.find(asset => asset.id === kit.logo.assetId) ?? { url: `/api/studio/assets/${kit.logo.assetId}` } : null;
  const host = useMemo(() => hostPath(brand.website), [brand.website]);

  function setFactClaim(id: string, claim: string) {
    setFacts(list => list.map(fact => (fact.id === id ? { ...fact, claim, ...(fact.source === "user" ? { quote: claim || fact.quote } : { edited: true }) } : fact)));
    touch();
  }

  function addFacts() {
    const added = linesToFacts(draftFact, brand.website, nextFactNumber(facts));
    if (!added.length) return;
    setFacts(list => [...list, ...added].slice(0, 60));
    setDraftFact("");
    touch();
  }

  const cleanFacts = () => facts.filter(fact => fact.claim.trim()).map(fact => ({ ...fact, claim: fact.claim.trim(), quote: fact.source === "user" ? fact.claim.trim() : fact.quote, url: fact.url || USER_FACT_URL }));

  async function save(confirm: boolean) {
    await update(async () => {
      const response = await studioApi.updateBrand(brand.id, {
        facts: cleanFacts(),
        ...(reviewable && brief ? { brief } : {}),
        ...(reviewable && kit ? { kit: { ...kit, style } } : {}),
        ...(confirm ? { confirm: true as const } : {}),
      });
      setDirty(false);
      if (confirm) window.location.assign("/studio");
      return response;
    });
  }

  async function saveFactsOnly() {
    await update(async () => {
      const response = await studioApi.updateBrand(brand.id, { facts: cleanFacts() });
      setDirty(false);
      return response;
    });
  }

  async function analyse() {
    await update(async () => {
      if (dirty) await studioApi.updateBrand(brand.id, { facts: cleanFacts() });
      setDirty(false);
      return studioApi.analyzeBrand(brand.id, { style });
    });
  }

  async function upload(kind: "logo" | "photo", files: FileList | null) {
    if (!files?.length) return;
    setUploadError("");
    const list = Array.from(files).slice(0, kind === "logo" ? 1 : 12);
    let added: Asset[] = [];
    for (const [index, file] of list.entries()) {
      setUploading(kind === "logo" ? "Uploading the logo…" : `Uploading photo ${index + 1} of ${list.length}…`);
      try {
        const result = await uploadBrandImage(brand.id, kind, file);
        added = [...added, result.asset];
        if (kind === "logo" && result.brand.kit) {
          setKit(current => (current ? { ...current, logo: result.brand.kit!.logo, origin: result.brand.kit!.origin ?? current.origin } : result.brand.kit));
        }
      } catch (failure) {
        setUploadError((failure as Error).message);
      }
    }
    setUploading("");
    onAssets?.([...assets, ...added]);
  }

  const setColor = (role: keyof BrandKit["colors"], value: string) => {
    setKit(current => (current ? { ...current, colors: { ...current.colors, [role]: value.toUpperCase() }, origin: current.origin ? { ...current.origin, colors: "user" } : undefined } : current));
    touch();
  };
  const setFont = (role: "heading" | "body", value: string) => {
    setKit(current => (current ? { ...current, fonts: { ...current.fonts, [role]: value }, origin: current.origin ? { ...current.origin, fonts: "user" } : undefined } : current));
    touch();
  };
  const setBriefField = <K extends keyof BrandBrief>(key: K, value: BrandBrief[K]) => {
    setBrief(current => (current ? { ...current, [key]: value } : current));
    touch();
  };

  if (analyzing) {
    return (
      <section className="studio-card" aria-live="polite">
        <h2>Reading {host || "your material"}</h2>
        <p className="studio-muted">This usually takes under a minute. The page updates on its own; you can leave and come back.</p>
        <ul className="brand-progress">
          {brand.website && <li>Opening the home page and a few pages linked from it</li>}
          <li>Pulling out facts and checking each quote against the page it came from</li>
          {brand.website && <li>Reading colours, fonts and the logo from the live site</li>}
          <li>{brand.examples.length ? `Learning the voice from your ${brand.examples.length} example post${brand.examples.length === 1 ? "" : "s"}` : "Writing a short brief from the facts"}</li>
        </ul>
      </section>
    );
  }

  return (
    <>
      {brand.status === "failed" && brand.error?.step === "analyze" && (
        <section className="studio-card brand-section">
          <h2>Kely needs a bit more to go on</h2>
          <p>{brand.error.message}</p>
          <p className="brand-hint">Nothing was made up to fill the gap.</p>
        </section>
      )}

      <section className="studio-card brand-section" aria-labelledby="brand-facts-title">
        <header>
          <div>
            <h2 id="brand-facts-title">What Kely knows</h2>
            <p className="brand-hint">
              {siteFacts.length > 0
                ? `${siteFacts.length} fact${siteFacts.length === 1 ? "" : "s"} from ${host}, each with the exact words it rests on. Edit a claim if it is off, remove what is wrong.`
                : brand.website && brand.status !== "draft" ? `Kely could not take any checked facts from ${host}. Posts will rest on what you add here.` : "Add what posts should rest on."}
            </p>
          </div>
        </header>
        {facts.length > 0 && (
          <ul className="brand-facts">
            {facts.map(fact => (
              <li key={fact.id} className="brand-fact">
                <textarea aria-label={`Fact ${fact.id}`} rows={2} maxLength={400} value={fact.claim} onChange={event => setFactClaim(fact.id, event.target.value)} />
                <div className="brand-fact-meta">
                  {factTag(fact)}
                  <button type="button" className="brand-link" onClick={() => { setFacts(list => list.filter(item => item.id !== fact.id)); touch(); }}>Remove</button>
                </div>
                {fact.source !== "user" && (
                  <blockquote>“{fact.quote}” — <a href={fact.url} target="_blank" rel="noreferrer noopener">{hostPath(fact.url)}</a></blockquote>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="brand-add">
          <textarea aria-label="Add a fact" rows={2} placeholder="Add facts in your own words, one per line, e.g. “Founded in 2019 by two dentists”" maxLength={8000} value={draftFact} onChange={event => setDraftFact(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !draftFact.includes("\n")) { event.preventDefault(); addFacts(); } }} />
          <button type="button" className="button secondary" disabled={!draftFact.trim()} onClick={addFacts}>Add</button>
        </div>
        {brand.status === "failed" && (
          <div className="studio-actions">
            {canAnalyze && <button className="button primary" disabled={busy} onClick={() => void analyse()}>Analyse again</button>}
            {dirty && <button className="button secondary" disabled={busy} onClick={() => void saveFactsOnly()}>Save facts</button>}
          </div>
        )}
      </section>

      <section className="studio-card brand-section" aria-labelledby="brand-style-title">
        <header>
          <div>
            <h2 id="brand-style-title">How posts sound</h2>
            <p className="brand-hint">Set once for {brand.name}; every new post follows it.{reviewable ? "" : " Saved when the analysis starts."}</p>
          </div>
        </header>
        <StyleControls style={style} language={brand.language} brandName={brand.name} disabled={busy} onChange={next => { setStyle(next); touch(); }} />
      </section>

      {brief && reviewable && (
        <section className="studio-card brand-section" aria-labelledby="brand-brief-title">
          <header>
            <div>
              <h2 id="brand-brief-title">How Kely reads the brand</h2>
              <p className="brand-hint">Kely inferred this from the facts{brand.examples.length ? ` and your ${brand.examples.length} example post${brand.examples.length === 1 ? "" : "s"}` : ""}. Posts follow it, so fix anything that sounds wrong.</p>
            </div>
            <Tag kind="inferred">Inferred by Kely</Tag>
          </header>
          {brief.voiceBasis !== "examples" && <p className="studio-canned" role="note">No example posts were given, so Kely has not guessed a house style. Paste a few posts and analyse again to teach it your voice.</p>}
          <div className="brand-fields">
            <label>Audience<textarea maxLength={600} value={brief.audience} onChange={event => setBriefField("audience", event.target.value)} /></label>
            <label><span>What sets it apart <span className="brand-hint">One per line; the ids point to the facts above.</span></span><textarea value={lines(brief.positioning)} onChange={event => setBriefField("positioning", unlines(event.target.value, 300, 8))} /></label>
            <label><span>Views the brand states <span className="brand-hint">Only what the site or your posts say. Empty is fine.</span></span><textarea value={lines(brief.opinions)} onChange={event => setBriefField("opinions", unlines(event.target.value, 300, 8))} /></label>
            <label>Voice<textarea maxLength={600} value={brief.voice} onChange={event => setBriefField("voice", event.target.value)} /></label>
            <label><span>Phrases the brand uses <span className="brand-hint">Kept only if they appear word for word in your posts or site.</span></span><textarea value={lines(brief.phrases)} onChange={event => setBriefField("phrases", unlines(event.target.value, 120, 20))} /></label>
            <label>Words to avoid<textarea value={lines(brief.avoid)} onChange={event => setBriefField("avoid", unlines(event.target.value, 120, 30))} /></label>
            <label>Rules posts must keep<textarea value={lines(brief.constraints)} onChange={event => setBriefField("constraints", unlines(event.target.value, 400, 12))} /></label>
          </div>
        </section>
      )}

      {kit && (
        <section className="studio-card brand-section" aria-labelledby="brand-kit-title">
          <header>
            <div>
              <h2 id="brand-kit-title">Look</h2>
              <p className="brand-hint">
                {kit.origin?.colors === "site" ? "Colours read from your live site." : kit.origin?.colors === "user" ? "Colours set by you." : brand.website ? "Kely's default colours; your site gave none." : "Kely's default colours; change them to yours."}{" "}
                {kit.origin?.fonts === "site" && kit.origin.siteFonts.heading ? `Your site uses ${kit.origin.siteFonts.heading}${kit.origin.siteFonts.body && kit.origin.siteFonts.body !== kit.origin.siteFonts.heading ? ` and ${kit.origin.siteFonts.body}` : ""}; slides use the closest open font.` : ""}
              </p>
            </div>
          </header>
          <div className="brand-kit">
            <div>
              <h3>Colours</h3>
              <div className="brand-swatches">
                {(Object.keys(COLOR_LABELS) as (keyof BrandKit["colors"])[]).map(role => (
                  <label key={role} className="brand-swatch">
                    <input type="color" value={kit.colors[role]} disabled={!reviewable} onChange={event => setColor(role, event.target.value)} />
                    <span>{COLOR_LABELS[role]}<br /><code>{kit.colors[role]}</code></span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <h3>Type and layout</h3>
              <label>Headlines<select value={kit.fonts.heading} disabled={!reviewable} onChange={event => setFont("heading", event.target.value)}>{STUDIO_FONTS.map(font => <option key={font}>{font}</option>)}</select></label>
              <label>Body<select value={kit.fonts.body} disabled={!reviewable} onChange={event => setFont("body", event.target.value)}>{STUDIO_FONTS.map(font => <option key={font}>{font}</option>)}</select></label>
              <label>Slide look<select value={kit.look} disabled={!reviewable} onChange={event => { setKit({ ...kit, look: event.target.value as LookId }); touch(); }}>{(Object.keys(LOOKS) as LookId[]).map(look => <option key={look} value={look}>{LOOKS[look]}</option>)}</select></label>
            </div>
            <div>
              <h3>Preview</h3>
              <div className="brand-preview" style={{ background: kit.colors.background, color: kit.colors.text }}>
                <strong>{brand.name}</strong>
                <span>Headline in {kit.fonts.heading}, text in {kit.fonts.body}</span>
                <i style={{ background: kit.colors.accent, color: kit.colors.background }}>Accent</i>
                <div style={{ background: kit.colors.surface, borderRadius: 8, padding: "6px 10px", fontSize: 12 }}>Surface</div>
              </div>
            </div>
          </div>

          <div className="brand-kit" style={{ marginTop: 16 }}>
            <div>
              <h3>Logo {kit.origin?.logo === "site" ? <Tag kind="site">From your site</Tag> : kit.origin?.logo === "upload" ? <Tag kind="user">Uploaded by you</Tag> : null}</h3>
              <div className="brand-logo">
                {logoAsset ? <img src={logoAsset.url} alt={`${brand.name} logo`} /> : <span className="studio-muted">No logo found; slides set “{kit.logo.wordmark}” as text.</span>}
              </div>
              <label className="brand-file" style={{ marginTop: 8 }}>Replace logo <input type="file" accept={LOGO_TYPES} disabled={Boolean(uploading)} onChange={event => void upload("logo", event.target.files)} /><span>Upload</span></label>
            </div>
          </div>
        </section>
      )}

      <section className="studio-card brand-section" aria-labelledby="brand-images-title">
        <header>
          <div>
            <h2 id="brand-images-title">Images for slides</h2>
            <p className="brand-hint">Slides with a real photo of your team, place or product look far better than text alone. Remove what should not appear on slides, and say in a few words what each image shows.</p>
          </div>
        </header>
        <BrandImages assets={assets} onAssets={onAssets} />
        <label className="brand-file" style={{ marginTop: 12 }}>Add photos <input type="file" accept={PHOTO_TYPES} multiple disabled={Boolean(uploading)} onChange={event => void upload("photo", event.target.files)} /><span>Upload</span></label>
        {uploading && <p className="studio-muted" role="status">{uploading}</p>}
        {uploadError && <p className="studio-alert" role="alert" style={{ marginTop: 10 }}>{uploadError}</p>}
      </section>

      {reviewable && (
        <div className="brand-sticky">
          <p>{brand.status === "ready" ? "Confirmed. Changes apply to new posts." : dirty ? "You have unsaved changes." : "Looks right? Confirm to start writing posts."}</p>
          <div className="studio-actions" style={{ marginTop: 0 }}>
            {canAnalyze && <button className="button secondary" disabled={busy} onClick={() => void analyse()}>Analyse again</button>}
            {dirty && <button className="button secondary" disabled={busy} onClick={() => void save(false)}>Save changes</button>}
            {brand.status === "review" && <button className="button primary" disabled={busy || facts.length === 0} onClick={() => void save(true)}>Confirm and go to posts</button>}
            {brand.status === "ready" && !dirty && <a className="button primary" href="/studio">Go to posts</a>}
          </div>
        </div>
      )}

      {brand.status === "draft" && (
        <div className="studio-actions">
          <button className="button primary" disabled={busy} onClick={() => void analyse()}>Analyse brand</button>
        </div>
      )}
    </>
  );
}

