"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { BrandBrief, BrandFact, BrandKit, BrandStyle, Language } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { SiteStep } from "../onboarding/site-step";
import { useTabSignal } from "../tab-signal";
import { Button, CannedStrip, InlineError, KelySays, Note, Toast, WaitPanel } from "../ui";
import { startedAtOf, stagesFor } from "../progress";
import { usePolling } from "../use-polling";
import { LOOK_NAMES, PublishedPosts } from "./post-style";
import { errorDetail, toBrandVM, type AssetVM, type BrandVM } from "../view";
import { AddFact, brandImages, factCountFromSite, FactList, hostOf, ImageGrid, Logo, plain, styleOf, styleSummary, Swatches, UploadButton, VoiceControls } from "./parts";

type Props = { initial: BrandVM; initialAssets: AssetVM[] };

/** One brand page for the whole life of a brand: reading, a failed read, the first check, and the settled brand. */
export function BrandScreen({ initial, initialAssets }: Props) {
  const router = useRouter();
  const [brand, setBrand] = useState(initial);
  const [assets, setAssets] = useState(initialAssets);
  const analyzing = brand.status === "analyzing";
  const wasAnalyzing = useRef(analyzing);

  useEffect(() => setAssets(initialAssets), [initialAssets]);
  usePolling(analyzing, () => api.getBrand(brand.id), value => setBrand(toBrandVM(value.brand)));
  useEffect(() => {
    if (analyzing) wasAnalyzing.current = true;
    else if (wasAnalyzing.current) {
      wasAnalyzing.current = false;
      router.refresh();
    }
  }, [analyzing, brand.id, router]);
  useTabSignal(analyzing, `Reading ${hostOf(brand.website) || brand.name}…`, `${brand.name} is ready to check`, `${brand.name} is ready to check: ${brand.facts.length} facts and your colours.`);

  const apply = useCallback((next: BrandVM) => setBrand(next), []);

  let body;
  if (analyzing) body = <Reading brand={brand} />;
  else if (brand.status === "draft" || (brand.status === "failed" && !brand.brief)) body = <ReadFailed brand={brand} onBrand={apply} />;
  else if (brand.status === "review") body = <BrandCheck brand={brand} assets={assets} />;
  else body = <BrandPage brand={brand} assets={assets} onBrand={apply} onAssets={setAssets} />;
  return <>{body}<CannedStrip canned={brand.canned} /></>;
}

function Reading({ brand }: { brand: BrandVM }) {
  const host = hostOf(brand.website);
  return (
    <>
      <h1 className="s-title">Getting to know {brand.name}</h1>
      <WaitPanel
        title={host ? `Kely is reading ${host}` : `Kely is reading what you wrote about ${brand.name}`}
        usually="usually 1–2 min"
        since={startedAtOf(brand.progress)}
        stages={host ? stagesFor("analyze", brand.progress, brand.name) : [
          { label: "Split what you wrote into facts", state: brand.progress?.done.includes("facts") ? "done" : brand.progress?.stage === "facts" ? "now" : "todo" },
          { label: `Write down who ${brand.name} is for and how it sounds`, state: brand.progress?.stage === "brief" ? "now" : "todo" },
        ]}
        leave="You can close the tab. The tab title changes when I'm done, and your browser can tell you too."
      />
      <p className="ui-small muted">Everything I find keeps the page it came from. You&apos;ll see all of it on one screen before the first post.</p>
    </>
  );
}

function ReadFailed({ brand, onBrand }: { brand: BrandVM; onBrand: (brand: BrandVM) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const host = hostOf(brand.website);
  const kept = brand.facts.length;
  async function finish() {
    setBusy(true);
    setError("");
    try {
      onBrand(toBrandVM((await api.analyzeBrand(brand.id)).brand));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }
  const code = brand.error?.code;
  const stopped = code === "interrupted" || code === "site_timeout" || code === "site_busy";
  return (
    <>
      <h1 className="s-title">{brand.status === "draft" ? "Which site should I read?" : kept > 0 ? `I need a bit more about ${brand.name}` : "I need a bit more to go on"}</h1>
      {brand.status === "failed" && (stopped && kept > 0
        ? <InlineError title="Reading stopped.">I kept the {kept} fact{kept === 1 ? "" : "s"} I&apos;d found. <button type="button" className="k-link" disabled={busy} onClick={() => void finish()}>Finish reading</button></InlineError>
        : <InlineError title={host && !kept ? `I couldn't read enough on ${host}.` : "I couldn't finish reading."}>{errorDetail(brand.error) || "Check the address, or tell me about the product yourself."}</InlineError>)}
      {error && <InlineError title="That didn't start.">{error}</InlineError>}
      {kept > 0 && (
        <section className="s-sheet s-stack" style={{ gap: 10 }} aria-labelledby="kept-title">
          <h2 id="kept-title" className="caption muted">Kept so far</h2>
          <FactList facts={brand.facts} />
        </section>
      )}
      <SiteStep brand={brand} tryAgainLabel="Try the address again" />
    </>
  );
}

// ---------- First check ----------

type GuessKey = "name" | "audience" | "voice";

function BrandCheck({ brand, assets }: { brand: BrandVM; assets: AssetVM[] }) {
  const [name, setName] = useState(brand.name);
  const [audience, setAudience] = useState(plain(brand.brief?.audience ?? ""));
  const [voice, setVoice] = useState(plain(brand.brief?.voice ?? ""));
  const [style, setStyle] = useState<BrandStyle>(() => styleOf(brand));
  const [language, setLanguage] = useState<Language>(brand.language);
  const [facts, setFacts] = useState<BrandFact[]>(brand.facts);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [checked, setChecked] = useState<Record<GuessKey, boolean>>({ name: false, audience: false, voice: false });
  const [editing, setEditing] = useState<GuessKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const host = hostOf(brand.website);
  const siteFacts = factCountFromSite({ ...brand, facts });
  const left = (Object.keys(checked) as GuessKey[]).filter(key => !checked[key]).length;
  const sentence = plain(brand.brief?.positioning[0] ?? facts[0]?.claim ?? "");
  const voiceBasis = brand.brief?.voiceBasis;
  const sample = brand.voiceSample ?? brand.brief?.sample ?? null;

  const check = (key: GuessKey) => { setChecked(current => ({ ...current, [key]: true })); setEditing(null); };

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      for (const [assetId, value] of Object.entries(hidden)) await api.updateAsset(assetId, { hidden: value });
      const brief: BrandBrief | undefined = brand.brief ? { ...brand.brief, audience: audience.trim() || brand.brief.audience, voice: voice.trim() || brand.brief.voice } : undefined;
      const kit: BrandKit | undefined = brand.kit ? { ...brand.kit, style } : undefined;
      await api.updateBrand(brand.id, {
        facts,
        ...(name.trim() && name.trim() !== brand.name ? { name: name.trim() } : {}),
        ...(language !== brand.language ? { language } : {}),
        ...(brief ? { brief } : {}),
        ...(kit ? { kit } : {}),
        confirm: true,
      });
      window.location.assign("/studio");
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  const shown = assets.map(asset => (asset.id in hidden ? { ...asset, meta: { ...asset.meta, hidden: hidden[asset.id], hiddenBy: hidden[asset.id] ? asset.meta.hiddenBy ?? ("owner" as const) : undefined } } : asset));
  const guessCard = (key: GuessKey, label: string, source: string, value: React.ReactNode, editor: React.ReactNode, yes: string, change: string) => (
    <div className={`s-guess${checked[key] ? " is-checked" : ""}`}>
      <div className="s-label-row"><span className="ui-label">{label}</span><span className="caption" style={{ color: checked[key] ? "var(--success)" : "var(--gap)" }}>{checked[key] ? "Checked by you" : source}</span></div>
      {editing === key ? editor : value}
      <div className="s-row">
        <Button variant="dark" size="small" onClick={() => check(key)}>{editing === key ? "Keep this" : yes}</Button>
        {editing !== key && <Button variant="quiet" size="small" onClick={() => { setEditing(key); setChecked(current => ({ ...current, [key]: false })); }}>{change}</Button>}
      </div>
    </div>
  );

  return (
    <>
      <KelySays wide sub={`${left === 0 ? "All guesses checked" : `${left} guess${left === 1 ? "" : "es"} to check`} · ${siteFacts} fact${siteFacts === 1 ? "" : "s"} quoted${host ? ` from ${host}` : ""}`}>
        Here&apos;s how I read {name || brand.name}. What I quoted{host ? " from your site" : ""} is folded away. I only need you to look at what I guessed.
      </KelySays>
      <section className="s-sheet s-stack" style={{ gap: 18 }} aria-label={`How Kely reads ${brand.name}`}>
        {sentence && (
          <>
            <span className="caption muted">In one sentence</span>
            <p className="post-text" style={{ fontSize: 24, lineHeight: "34px" }}>{sentence}</p>
            <hr className="s-hr" />
          </>
        )}
        {guessCard("name", "What it's called", host ? `My guess · from ${host}` : "From what you wrote",
          <p className="ui-body">{name}</p>,
          <div className="k-field"><label className="k-label k-visually-hidden" htmlFor="brand-name">Name</label><input className="k-input" id="brand-name" value={name} maxLength={100} onChange={event => setName(event.target.value)} /></div>,
          "That's right", "Change it")}
        {brand.brief && guessCard("audience", "Who it's for", "My guess",
          <p className="ui-body">{audience}</p>,
          <div className="k-field"><label className="k-label k-visually-hidden" htmlFor="audience">Who it's for</label><textarea className="k-textarea" id="audience" maxLength={600} value={audience} onChange={event => setAudience(event.target.value)} /></div>,
          "That's right", "Change it")}
        {brand.brief && guessCard("voice", `How ${name || brand.name} sounds`, voiceBasis === "examples" ? "My guess · from your example posts" : voiceBasis === "site" ? "My guess · from your site" : "My guess",
          <>
            {sample && <p className="post-text" style={{ fontSize: 19, lineHeight: "28px" }}>&ldquo;{sample}&rdquo;</p>}
            <p className="ui-body">{voice}</p>
            <p className="ui-small muted">{styleSummary(style)} Posts in {language === "ru" ? "Russian" : language === "de" ? "German" : "English"}. Change any of it later on the brand page.</p>
          </>,
          <div className="s-stack" style={{ gap: 16 }}>
            <div className="k-field"><label className="k-label" htmlFor="voice">How posts should sound</label><textarea className="k-textarea" id="voice" maxLength={600} value={voice} onChange={event => setVoice(event.target.value)} /></div>
            <VoiceControls brand={brand} style={style} language={language} onStyle={setStyle} onLanguage={setLanguage} />
          </div>,
          "Sounds like us", "Change the voice")}
        <details className="s-details">
          <summary className="s-fold" style={{ paddingInline: 0 }}><span>{facts.length} fact{facts.length === 1 ? "" : "s"} {siteFacts ? `quoted from ${host || "your site"}` : "from what you wrote"} <small>· remove any that are wrong</small></span></summary>
          <FactList facts={facts} onRemove={id => setFacts(list => list.filter(fact => fact.id !== id))} />
        </details>
        <hr className="s-hr" />
        <div className="s-stack">
          <span className="caption muted">Colours, logo and pictures{host ? ` from ${host}` : ""}</span>
          {brand.kit && <div className="s-row" style={{ gap: 18 }}><Swatches kit={brand.kit} /><Logo brand={brand} assets={assets} /></div>}
          {brand.kit?.origin?.colors === "default" && <p className="ui-small muted">{host ? `I couldn't find colours on ${host}, so slides start in neutral colours.` : "Slides start in neutral colours."} Change them on the brand page.</p>}
          {brand.kit && !brand.kit.logo.assetId && <Note>I couldn&apos;t find a logo. Slides will use the name &ldquo;{brand.kit.logo.wordmark}&rdquo; in text until you add one on the brand page.</Note>}
          <ImageGrid assets={shown} onToggle={asset => setHidden(current => ({ ...current, [asset.id]: !asset.meta.hidden }))} />
          {brandImages(assets).some(asset => asset.meta.hiddenBy === "model") && <p className="ui-small muted">Pictures I kept off look like stock or decoration. I won&apos;t put them on slides unless you say so.</p>}
        </div>
        <ReadingNotes notes={brand.readingNotes} host={host} divided />
      </section>
      {error && <InlineError title="That didn't save.">{error}</InlineError>}
      <div className="k-actionbar-dock">
        <div className="k-actionbar k-on-dark">
          <span className="k-actionbar-text">{left === 0 ? "Everything checked." : `${left} guess${left === 1 ? "" : "es"} left to check`}</span>
          <div className="k-actionbar-buttons">
            <Button variant="primary" busy={busy} busyLabel="Saving…" disabled={facts.length === 0} onClick={() => void confirm()}>Looks right, write my first post</Button>
          </div>
        </div>
      </div>
    </>
  );
}

// ---------- The settled brand ----------

function BrandPage({ brand, assets, onBrand, onAssets }: { brand: BrandVM; assets: AssetVM[]; onBrand: (brand: BrandVM) => void; onAssets: (assets: AssetVM[]) => void }) {
  const router = useRouter();
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyImage, setBusyImage] = useState("");
  const [reading, setReading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [brief, setBrief] = useState({ audience: plain(brand.brief?.audience ?? ""), voice: plain(brand.brief?.voice ?? "") });
  const host = hostOf(brand.website);
  const style = styleOf(brand);
  const clearToast = useCallback(() => setToast(""), []);

  async function patch(input: Parameters<typeof api.updateBrand>[1], done: string) {
    setSaving(true);
    setError("");
    try {
      onBrand(toBrandVM((await api.updateBrand(brand.id, input)).brand));
      setToast(done);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setSaving(false);
    }
  }

  async function readAgain() {
    setReading(true);
    setError("");
    try {
      onBrand(toBrandVM((await api.analyzeBrand(brand.id, { style })).brand));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setReading(false);
    }
  }

  async function toggleImage(asset: AssetVM) {
    setBusyImage(asset.id);
    try {
      const { asset: next } = await api.updateAsset(asset.id, { hidden: !asset.meta.hidden });
      onAssets(assets.map(item => (item.id === next.id ? { ...item, meta: next.meta } : item)));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusyImage("");
    }
  }

  const setColor = (role: keyof BrandKit["colors"], value: string) => {
    if (!brand.kit) return;
    onBrand({ ...brand, kit: { ...brand.kit, colors: { ...brand.kit.colors, [role]: value } } });
  };
  const saveColors = () => brand.kit && void patch({ kit: { ...brand.kit, origin: brand.kit.origin ? { ...brand.kit.origin, colors: "user" } : undefined } }, "Colours saved. New slides will use them.");
  const updated = new Date(brand.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const failedRead = brand.status === "failed" || (brand.status === "ready" && brand.error?.step === "analyze");

  return (
    <>
      <div className="s-head">
        <h1 className="s-title">{brand.name}</h1>
        <span className="s-row" style={{ gap: 12 }}>
          <span className="ui-small muted" suppressHydrationWarning>{host ? `Read from ${host} · ${updated}` : `Updated ${updated}`}</span>
          {host && <Button size="small" busy={reading} busyLabel="Starting…" onClick={() => void readAgain()}>Read the site again</Button>}
        </span>
      </div>
      {failedRead && <InlineError title={`I couldn't read ${host || "the site"} this time.`}>{errorDetail(brand.error)} Your facts, voice and pictures are as they were. <button type="button" className="k-link" onClick={() => void readAgain()}>Try again</button></InlineError>}
      {error && <InlineError title="That didn't save.">{error}</InlineError>}
      <ReadingNotes notes={brand.readingNotes} host={host} />

      <section className="s-sheet s-stack" style={{ gap: 18 }} aria-labelledby="voice-title">
        <h2 id="voice-title" className="s-section-title">How posts sound</h2>
        {(brand.voiceSample ?? brand.brief?.sample) && <p className="post-text" style={{ fontSize: 19, lineHeight: "28px", background: "var(--surface-studio)", borderRadius: "var(--radius-l)", padding: "16px 18px" }}>&ldquo;{brand.voiceSample ?? brand.brief?.sample}&rdquo;</p>}
        <VoiceControls brand={brand} style={style} language={brand.language} disabled={saving}
          onStyle={next => brand.kit && void patch({ kit: { ...brand.kit, style: next } }, "Voice saved. New posts will use it.")}
          onLanguage={next => void patch({ language: next }, "Language saved. New posts will use it.")} />
        {brand.brief && (
          <details className="s-details">
            <summary className="s-fold" style={{ paddingInline: 0 }}><span>How Kely describes {brand.name} <small>· who it&apos;s for and the voice</small></span></summary>
            <div className="s-stack" style={{ gap: 14, paddingTop: 8 }}>
              <div className="k-field"><label className="k-label" htmlFor="b-audience">Who it&apos;s for</label><textarea className="k-textarea" id="b-audience" maxLength={600} value={brief.audience} onChange={event => setBrief({ ...brief, audience: event.target.value })} /></div>
              <div className="k-field"><label className="k-label" htmlFor="b-voice">How posts should sound</label><textarea className="k-textarea" id="b-voice" maxLength={600} value={brief.voice} onChange={event => setBrief({ ...brief, voice: event.target.value })} /></div>
              <Button variant="dark" disabled={saving || !brief.audience.trim() || !brief.voice.trim()} style={{ alignSelf: "flex-start" }}
                onClick={() => brand.brief && void patch({ brief: { ...brand.brief, audience: brief.audience.trim(), voice: brief.voice.trim() } }, "Saved. New posts will use it.")}>Save the description</Button>
            </div>
          </details>
        )}
        <p className="ui-small muted">Changes apply to new posts and save as you go.</p>
      </section>

      <section className="s-sheet s-stack" style={{ gap: 12 }} aria-labelledby="facts-title">
        <div className="s-label-row"><h2 id="facts-title" className="s-section-title">What Kely knows</h2><span className="ui-small muted">{brand.facts.length} fact{brand.facts.length === 1 ? "" : "s"} · each with its source</span></div>
        <FactList facts={brand.facts} limit={showAll ? undefined : 6} disabled={saving} onRemove={id => void patch({ facts: brand.facts.filter(fact => fact.id !== id) }, "Fact removed. New posts won't use it.")} />
        {brand.facts.length > 6 && <button type="button" className="k-link" style={{ alignSelf: "flex-start" }} onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${brand.facts.length}`}</button>}
        <details className="s-details">
          <summary className="s-fold" style={{ paddingInline: 0 }}><span>Add a fact</span></summary>
          <AddFact brand={brand} disabled={saving} onAdded={facts => patch({ facts }, "Fact added. New posts can use it.")} />
        </details>
      </section>

      <section className="s-sheet s-stack" style={{ gap: 14 }} aria-labelledby="look-title">
        <h2 id="look-title" className="s-section-title">Colours, logo and pictures</h2>
        {brand.kit && (
          <div className="s-row" style={{ gap: 18 }}>
            <Swatches kit={brand.kit} onChange={setColor} disabled={saving} />
            <Logo brand={brand} assets={assets} />
            <UploadButton label="Replace logo" kind="logo" brandId={brand.id} onError={setError} onUploaded={() => { router.refresh(); void api.getBrand(brand.id).then(next => onBrand(toBrandVM(next.brand))); setToast("Logo saved. New slides will use it."); }} />
          </div>
        )}
        {brand.kit && <ColourSave brand={brand} onSave={saveColors} saving={saving} />}
        {brand.kit && <p className="ui-small muted">Slides use the {LOOK_NAMES[brand.kit.look]} look{brand.kit.postStyle?.decisions.lookApplied ? ", read from your published posts" : ""}.</p>}
        <ImageGrid assets={assets} busyId={busyImage} onToggle={asset => void toggleImage(asset)} />
        <div><UploadButton label="Add photos" kind="photo" multiple brandId={brand.id} onError={setError} onUploaded={({ asset }) => { onAssets([...assets, asset]); setToast("Photo added. Kely can put it on slides."); }} /></div>
      </section>
      <PublishedPosts brandId={brand.id} look={brand.kit?.look ?? "editorial"} onBrandChanged={() => void api.getBrand(brand.id).then(next => onBrand(toBrandVM(next.brand))).catch(() => undefined)} />
      <Toast message={toast} onDone={clearToast} />
    </>
  );
}

function ReadingNotes({ notes, host, divided }: { notes: string[]; host: string; divided?: boolean }) {
  if (!notes.length) return null;
  return (
    <>
      {divided && <hr className="s-hr" />}
      <div className="s-stack" style={{ gap: 6 }} role="note" aria-label="Notes from the last reading">
        <span className="caption muted">{host ? `Notes from reading ${host}` : "Notes from reading"}</span>
        {notes.map(note => <p key={note} className="ui-small muted">{note}</p>)}
      </div>
    </>
  );
}

/** Colour changes stay local until saved, so dragging through the picker doesn't send a request per step. */
function ColourSave({ brand, onSave, saving }: { brand: BrandVM; onSave: () => void; saving: boolean }) {
  const saved = useRef(JSON.stringify(brand.kit?.colors));
  const dirty = JSON.stringify(brand.kit?.colors) !== saved.current;
  if (!dirty) return null;
  return (
    <div className="s-row">
      <Button variant="dark" size="small" busy={saving} busyLabel="Saving…" onClick={() => { saved.current = JSON.stringify(brand.kit?.colors); onSave(); }}>Save colours</Button>
      <span className="ui-small muted">New slides use them; slides already drawn keep theirs.</span>
    </div>
  );
}
