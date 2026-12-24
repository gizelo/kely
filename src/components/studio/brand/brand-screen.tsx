"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { BrandKit, BrandStyle, Language, UpdateBrandRequest } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { SiteStep } from "../onboarding/site-step";
import { startedAtOf, stagesFor } from "../progress";
import { StudioShell, type ShellUser } from "../shell";
import { useTabSignal } from "../tab-signal";
import { Button, CannedStrip, Problem, Steps, Toast, WaitActions } from "../ui";
import { usePolling } from "../use-polling";
import { errorDetail, toBrandVM, type AssetVM, type BrandVM } from "../view";
import { AddFact, brandImages, FactList, hostOf, ImageGrid, Logo, styleOf, Swatches, UploadButton, VoiceControls } from "./parts";
import { plain } from "./plain";
import { LOOK_NAMES, PublishedPosts } from "./post-style";
import { BrandSentence, changedWords, isComplete, wordsOf } from "./sentence";

const CHIPS_SHOWN = 6;

/** One brand page for the whole life of a brand: reading, a failed read, the first check, and the settled brand. */
export function BrandScreen({ user, initial, initialAssets }: { user: ShellUser; initial: BrandVM; initialAssets: AssetVM[] }) {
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

  const reading = analyzing;
  const failed = !analyzing && (brand.status === "draft" || (brand.status === "failed" && !brand.brief));
  const checking = brand.status === "review";
  return (
    <StudioShell user={user} breaks={!checking} aside={checking ? <span>Change anything that&apos;s wrong</span> : !reading && !failed ? <a className="k-link" href="/studio">New post</a> : null}>
      <main id="main" className="k-main" tabIndex={-1}>
        {reading ? <Reading brand={brand} /> : failed ? <ReadFailed brand={brand} onBrand={setBrand} /> : checking ? <BrandCheck brand={brand} assets={assets} />
          : <BrandPage brand={brand} assets={assets} onBrand={setBrand} onAssets={setAssets} />}
      </main>
      <CannedStrip canned={brand.canned} />
    </StudioShell>
  );
}

function Reading({ brand }: { brand: BrandVM }) {
  const host = hostOf(brand.website);
  return (
    <>
      <h1 className="k-h">{host ? `I'm reading ${host} and picking out facts I can quote.` : `I'm reading what you wrote about ${brand.name}.`}</h1>
      <Steps stages={host ? stagesFor("analyze", brand.progress, brand.name) : [
        { label: "Split what you wrote into facts", state: brand.progress?.done.includes("facts") ? "done" : brand.progress?.stage === "facts" ? "now" : "todo" },
        { label: `Write down who ${brand.name} is for and how it sounds`, state: brand.progress?.stage === "brief" ? "now" : "todo" },
      ]} />
      <WaitActions since={startedAtOf(brand.progress)} usually="usually 1 to 2 minutes" />
    </>
  );
}

function ReadFailed({ brand, onBrand }: { brand: BrandVM; onBrand: (brand: BrandVM) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kept = brand.facts.length;
  async function finish() {
    setBusy(true);
    setError("");
    try {
      onBrand(toBrandVM((await api.analyzeBrand(brand.id)).brand));
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }
  if (brand.status === "draft") return <SiteStep brand={brand} />;
  const code = brand.error?.code;
  if (kept > 0 && (code === "interrupted" || code === "site_timeout" || code === "site_busy")) {
    return (
      <>
        <h1 className="k-h is-m">Reading stopped halfway. I kept the {kept === 1 ? "one fact" : `${kept} facts`} I&apos;d found.</h1>
        {error && <Problem>{error}</Problem>}
        <div className="k-go"><Button busy={busy} busyLabel="Starting…" onClick={() => void finish()}>Finish reading</Button></div>
        <section className="k-sec" aria-label="Kept so far"><FactList facts={brand.facts} /></section>
      </>
    );
  }
  return (
    <>
      <SiteStep brand={brand} failed={kept > 0 ? "I need a bit more to go on." : brand.website ? "That site didn't open." : "I couldn't finish reading."} detail={errorDetail(brand.error)} />
      {kept > 0 && <section className="k-sec" aria-labelledby="kept-title"><h2 id="kept-title">Kept so far</h2><FactList facts={brand.facts} /></section>}
    </>
  );
}

// ---------- First check ----------

function BrandCheck({ brand, assets }: { brand: BrandVM; assets: AssetVM[] }) {
  const [words, setWords] = useState(() => wordsOf(brand));
  const [style, setStyle] = useState<BrandStyle>(() => styleOf(brand));
  const [language, setLanguage] = useState<Language>(brand.language);
  const [facts, setFacts] = useState(brand.facts);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<"" | "confirm" | "again">("");
  const [error, setError] = useState("");
  const host = hostOf(brand.website);

  async function confirm() {
    setBusy("confirm");
    setError("");
    try {
      for (const [assetId, value] of Object.entries(hidden)) await api.updateAsset(assetId, { hidden: value });
      await api.updateBrand(brand.id, {
        facts,
        ...changedWords(words, brand),
        ...(language !== brand.language ? { language } : {}),
        ...(brand.kit ? { kit: { ...brand.kit, style } } : {}),
        confirm: true,
      });
      window.location.assign("/studio");
    } catch (failure) {
      setError(`That didn't save. ${messageOf(failure)}`);
      setBusy("");
    }
  }
  async function readAgain() {
    setBusy("again");
    setError("");
    try {
      await api.analyzeBrand(brand.id, { style });
      window.location.reload();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy("");
    }
  }

  const shown = assets.map(asset => (asset.id in hidden ? { ...asset, meta: { ...asset.meta, hidden: hidden[asset.id], hiddenBy: hidden[asset.id] ? asset.meta.hiddenBy ?? ("owner" as const) : undefined } } : asset));
  return (
    <>
      <BrandSentence brand={brand} words={words} disabled={Boolean(busy)} onChange={setWords} />
      {error && <Problem>{error}</Problem>}
      <div className="k-go">
        <Button busy={busy === "confirm"} busyLabel="Saving…" disabled={Boolean(busy) || facts.length === 0 || !isComplete(words, brand)} onClick={() => void confirm()}>Looks right</Button>
        {host && <Button variant="link" busy={busy === "again"} busyLabel="Starting…" disabled={Boolean(busy)} onClick={() => void readAgain()}>Read the site again</Button>}
      </div>

      <section className="k-sec" style={{ gap: 0 }} aria-labelledby="facts-title">
        <p id="facts-title">{host ? "Facts from your site that I can quote. Take out any that are wrong:" : "Facts I can quote. Take out any that are wrong:"}</p>
        <ul className="k-chips" style={{ paddingTop: 18 }}>
          {(all ? facts : facts.slice(0, CHIPS_SHOWN)).map(fact => (
            <li key={fact.id} className="k-chip" title={fact.source === "user" ? undefined : `“${fact.quote}”`}>
              {fact.claim}
              <button type="button" className="k-chip-x" aria-label={`Take out: ${fact.claim}`} disabled={Boolean(busy)} onClick={() => setFacts(list => list.filter(item => item.id !== fact.id))}>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>
              </button>
            </li>
          ))}
        </ul>
        {facts.length > CHIPS_SHOWN && <div style={{ paddingTop: 10 }}><Button variant="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${facts.length}`}</Button></div>}
        {facts.length === 0 && <Problem small live={false}>I need at least one fact to write from. Read the site again to get them back.</Problem>}
      </section>

      <details className="k-sec k-more">
        <summary>Pictures, logo and how posts are written</summary>
        <div className="k-more-body">
          {brand.kit && <div className="k-row"><Logo brand={brand} assets={assets} />{!brand.kit.logo.assetId && <p>I couldn&apos;t find a logo, so slides use the name in text. You can add one later on the brand page.</p>}</div>}
          {brand.kit?.origin?.colors === "default" && <p>{host ? `I couldn't find colours on ${host}, so slides start in neutral colours.` : "Slides start in neutral colours."} You can change them later on the brand page.</p>}
          <ImageGrid assets={shown} onToggle={asset => setHidden(current => ({ ...current, [asset.id]: !asset.meta.hidden }))} />
          {brandImages(assets).some(asset => asset.meta.hiddenBy === "model") && <p>Pictures I kept off look like stock or decoration.</p>}
          <VoiceControls brand={brand} style={style} language={language} onStyle={setStyle} onLanguage={setLanguage} />
        </div>
      </details>
      <ReadingNotes notes={brand.readingNotes} host={host} />
    </>
  );
}

// ---------- The settled brand ----------

const descriptionOf = (brand: BrandVM) => ({ audience: plain(brand.brief?.audience ?? ""), voice: plain(brand.brief?.voice ?? "") });

/** Fields after a save: the saved form and every untouched field take the stored value, the rest keep what was typed. */
const following = <T extends Record<string, string>>(typed: T, before: T, after: T, saved: boolean): T =>
  Object.fromEntries(Object.keys(typed).map(key => [key, saved || typed[key] === before[key] ? after[key] : typed[key]])) as T;

function BrandPage({ brand, assets, onBrand, onAssets }: { brand: BrandVM; assets: AssetVM[]; onBrand: (brand: BrandVM) => void; onAssets: (assets: AssetVM[]) => void }) {
  const router = useRouter();
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyImage, setBusyImage] = useState("");
  const [reading, setReading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [words, setWords] = useState(() => wordsOf(brand));
  const [brief, setBrief] = useState(() => descriptionOf(brand));
  const host = hostOf(brand.website);
  const style = styleOf(brand);
  const clearToast = useCallback(() => setToast(""), []);
  const wordChanges = changedWords(words, brand);
  const wordsDirty = Object.keys(wordChanges).length > 0;

  async function patch(input: UpdateBrandRequest, done: string, saved?: "words" | "description") {
    setSaving(true);
    setError("");
    try {
      const next = toBrandVM((await api.updateBrand(brand.id, input)).brand);
      onBrand(next);
      // The sentence and the full description are saved apart: what is still being typed in the other one stays.
      setWords(typed => following(typed, wordsOf(brand), wordsOf(next), saved === "words"));
      setBrief(typed => following(typed, descriptionOf(brand), descriptionOf(next), saved === "description"));
      setToast(done);
    } catch (failure) {
      setError(`That didn't save. ${messageOf(failure)}`);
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
      <BrandSentence brand={brand} words={words} disabled={saving} onChange={setWords} />
      {failedRead && <Problem>I couldn&apos;t read {host || "the site"} this time. {errorDetail(brand.error)} Your facts, voice and pictures are as they were.</Problem>}
      {error && <Problem>{error}</Problem>}
      <div className="k-go">
        {wordsDirty && <Button busy={saving} busyLabel="Saving…" disabled={!isComplete(words, brand)} onClick={() => void patch(wordChanges, "Saved. New posts will use it.", "words")}>Save the change</Button>}
        {host && <Button variant={wordsDirty ? "link" : "plain"} busy={reading} busyLabel="Starting…" onClick={() => void readAgain()}>Read the site again</Button>}
        <p suppressHydrationWarning>{host ? `Read from ${host}, last changed ${updated}.` : `Last changed ${updated}.`} Changes apply to new posts.</p>
      </div>
      <ReadingNotes notes={brand.readingNotes} host={host} />

      <section className="k-sec" aria-labelledby="facts-title">
        <h2 id="facts-title">{brand.facts.length} fact{brand.facts.length === 1 ? "" : "s"} I can quote</h2>
        <FactList facts={brand.facts} limit={showAll ? undefined : 6} disabled={saving} onRemove={id => void patch({ facts: brand.facts.filter(fact => fact.id !== id) }, "Fact removed. New posts won't use it.")} />
        <div className="k-row">{brand.facts.length > 6 && <Button variant="link" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${brand.facts.length}`}</Button>}</div>
        <details className="k-more is-small">
          <summary>Add a fact</summary>
          <div className="k-more-body"><AddFact brand={brand} disabled={saving} onAdded={facts => patch({ facts }, "Fact added. New posts can use it.")} /></div>
        </details>
      </section>

      <section className="k-sec" aria-labelledby="voice-title">
        <h2 id="voice-title">How posts are written</h2>
        {(brand.voiceSample ?? brand.brief?.sample) && <p className="k-lead" style={{ padding: 0 }}>&ldquo;{brand.voiceSample ?? brand.brief?.sample}&rdquo;</p>}
        <VoiceControls brand={brand} style={style} language={brand.language} disabled={saving}
          onStyle={next => brand.kit && void patch({ kit: { ...brand.kit, style: next } }, "Voice saved. New posts will use it.")}
          onLanguage={next => void patch({ language: next }, "Language saved. New posts will use it.")} />
        {brand.brief && (
          <details className="k-more is-small">
            <summary>The full description the writer works from</summary>
            <div className="k-more-body">
              <div className="k-field"><label className="k-label" htmlFor="b-audience">Who it&apos;s for</label><textarea className="k-textarea" id="b-audience" maxLength={600} value={brief.audience} onChange={event => setBrief({ ...brief, audience: event.target.value })} /></div>
              <div className="k-field"><label className="k-label" htmlFor="b-voice">How posts should sound</label><textarea className="k-textarea" id="b-voice" maxLength={600} value={brief.voice} onChange={event => setBrief({ ...brief, voice: event.target.value })} /></div>
              <div><Button variant="plain" small disabled={saving || !brief.audience.trim() || !brief.voice.trim()}
                onClick={() => brand.brief && void patch({ brief: { ...brand.brief, audience: brief.audience.trim(), voice: brief.voice.trim() } }, "Saved. Check that the sentence at the top still fits.", "description")}>Save the description</Button></div>
            </div>
          </details>
        )}
      </section>

      <section className="k-sec" aria-labelledby="look-title">
        <h2 id="look-title">Colours, logo and pictures</h2>
        {brand.kit && (
          <div className="k-row">
            <Swatches kit={brand.kit} onChange={setColor} disabled={saving} />
            <Logo brand={brand} assets={assets} />
            <UploadButton label="Replace logo" kind="logo" brandId={brand.id} onError={setError} onUploaded={() => { router.refresh(); void api.getBrand(brand.id).then(next => onBrand(toBrandVM(next.brand))); setToast("Logo saved. New slides will use it."); }} />
          </div>
        )}
        {brand.kit && <ColourSave brand={brand} onSave={saveColors} saving={saving} />}
        {brand.kit && <p>Slides use the {LOOK_NAMES[brand.kit.look]} look{brand.kit.postStyle?.decisions.lookApplied ? ", read from your published posts" : ""}.</p>}
        <ImageGrid assets={assets} busyId={busyImage} onToggle={asset => void toggleImage(asset)} />
        <div><UploadButton label="Add photos" kind="photo" multiple brandId={brand.id} onError={setError} onUploaded={({ asset }) => { onAssets([...assets, asset]); setToast("Photo added. Kely can put it on slides."); }} /></div>
      </section>
      <PublishedPosts brandId={brand.id} look={brand.kit?.look ?? "editorial"} onBrandChanged={() => void api.getBrand(brand.id).then(next => onBrand(toBrandVM(next.brand))).catch(() => undefined)} />
      <Toast message={toast} onDone={clearToast} />
    </>
  );
}

function ReadingNotes({ notes, host }: { notes: string[]; host: string }) {
  if (!notes.length) return null;
  return (
    <div className="k-aside" role="note" aria-label={host ? `Notes from reading ${host}` : "Notes from reading"}>
      {notes.map(note => <p key={note}>{note}</p>)}
    </div>
  );
}

/** Colour changes stay local until saved, so dragging through the picker doesn't send a request per step. */
function ColourSave({ brand, onSave, saving }: { brand: BrandVM; onSave: () => void; saving: boolean }) {
  const saved = useRef(JSON.stringify(brand.kit?.colors));
  const dirty = JSON.stringify(brand.kit?.colors) !== saved.current;
  if (!dirty) return null;
  return (
    <div className="k-row">
      <Button small busy={saving} busyLabel="Saving…" onClick={() => { saved.current = JSON.stringify(brand.kit?.colors); onSave(); }}>Save colours</Button>
      <span>New slides use them; slides already drawn keep theirs.</span>
    </div>
  );
}
