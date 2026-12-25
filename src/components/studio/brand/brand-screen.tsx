"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { BrandFact, BrandKit, BrandStyle, Language, UpdateBrandRequest } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { SiteStep } from "../onboarding/site-step";
import { startedAtOf, stagesFor } from "../progress";
import { StudioShell, type ShellUser } from "../shell";
import { useTabSignal } from "../tab-signal";
import { Icon } from "../icons";
import { Button, CannedStrip, Problem, SiteFrame, Toast, Wait } from "../ui";
import { usePolling } from "../use-polling";
import { brandRef, errorDetail, toBrandVM, type AssetVM, type BrandVM } from "../view";
import { AddFact, BrandBoard, brandImages, BrandPictures, FactList, hostOf, styleOf, UploadButton, VoiceControls } from "./parts";
import { plain } from "./plain";
import { PublishedPosts } from "./post-style";
import { BrandSentence, changedWords, isComplete, wordsOf } from "./sentence";

const FACTS_SHOWN = 6;

/** One brand page for the whole life of a brand: reading, a failed read, the first check, and the settled brand. */
export function BrandScreen({ user, initial, initialAssets, asked = "" }: { user: ShellUser; initial: BrandVM; initialAssets: AssetVM[]; asked?: string }) {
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
    <StudioShell user={user} brand={reading || failed || checking ? null : brandRef(brand)} at="brand">
      <main id="main" className="k-main" tabIndex={-1}>
        {reading ? <Reading brand={brand} /> : failed ? <ReadFailed brand={brand} asked={asked} onBrand={setBrand} /> : checking ? <BrandCheck brand={brand} assets={assets} asked={asked} onBrand={setBrand} />
          : <BrandPage brand={brand} assets={assets} asked={asked} onBrand={setBrand} onAssets={setAssets} />}
      </main>
      <CannedStrip canned={brand.canned} />
    </StudioShell>
  );
}

function Reading({ brand }: { brand: BrandVM }) {
  const host = hostOf(brand.website);
  return (
    <Wait title={host ? `Reading ${host}` : `Reading what you wrote about ${brand.name}`} since={startedAtOf(brand.progress)} usually="usually 1 to 2 minutes" art={<SiteFrame host={host || brand.name} />}
      stages={host ? stagesFor("analyze", brand.progress, brand.name) : [
        { label: "Split what you wrote into facts", state: brand.progress?.done.includes("facts") ? "done" : brand.progress?.stage === "facts" ? "now" : "todo" },
        { label: `Write down who ${brand.name} is for and how it sounds`, state: brand.progress?.stage === "brief" ? "now" : "todo" },
      ]} />
  );
}

function ReadFailed({ brand, asked, onBrand }: { brand: BrandVM; asked: string; onBrand: (brand: BrandVM) => void }) {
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
  if (brand.status === "draft" || asked) return <SiteStep brand={brand} initialSite={asked} />;
  const code = brand.error?.code;
  if (kept > 0 && (code === "interrupted" || code === "site_timeout" || code === "site_busy")) {
    return (
      <>
        <section className="k-box" aria-label="Reading stopped">
          <h1 className="k-h is-m">Reading stopped halfway. I kept the {kept === 1 ? "one fact" : `${kept} facts`} I&apos;d found.</h1>
          {error && <Problem>{error}</Problem>}
          <div className="k-go"><Button icon="again" busy={busy} busyLabel="Starting…" onClick={() => void finish()}>Finish reading</Button></div>
        </section>
        <Facts facts={brand.facts} title="Kept so far" open />
      </>
    );
  }
  return (
    <>
      <SiteStep brand={brand} failed={kept > 0 ? "I need a bit more to go on." : brand.website ? "That site didn't open." : "I couldn't finish reading."} detail={errorDetail(brand.error)} />
      {kept > 0 && <Facts facts={brand.facts} title="Kept so far" open />}
    </>
  );
}

function Facts({ facts, title, open, onRemove, disabled, children }: { facts: BrandFact[]; title?: string; open?: boolean; onRemove?: (id: string) => void; disabled?: boolean; children?: ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <details className="k-tile k-fold" open={open}>
      <summary><Icon name="text" /><h2>{title ?? `${facts.length} fact${facts.length === 1 ? "" : "s"} I can quote`}</h2><Icon name="down" /></summary>
      <FactList facts={facts} limit={all ? undefined : FACTS_SHOWN} disabled={disabled} onRemove={onRemove} />
      {facts.length > FACTS_SHOWN && <div><Button variant="plain" small aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${facts.length}`}</Button></div>}
      {children}
    </details>
  );
}

// ---------- First check ----------

function BrandCheck({ brand, assets, asked, onBrand }: { brand: BrandVM; assets: AssetVM[]; asked: string; onBrand: (brand: BrandVM) => void }) {
  const router = useRouter();
  // Another site is another company, so it is read into a new brand and nothing found on this one follows it.
  const [another, setAnother] = useState(Boolean(asked));
  const [words, setWords] = useState(() => wordsOf(brand));
  const [style, setStyle] = useState<BrandStyle>(() => styleOf(brand));
  const [language, setLanguage] = useState<Language>(brand.language);
  const [facts, setFacts] = useState(brand.facts);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [colors, setColors] = useState(brand.kit?.colors);
  const [busy, setBusy] = useState<"" | "confirm" | "again" | "logo">("");
  const [error, setError] = useState("");
  const host = hostOf(brand.website);

  const recoloured = JSON.stringify(colors) !== JSON.stringify(brand.kit?.colors);
  const kit: BrandKit | null = brand.kit && colors ? { ...brand.kit, style, colors, ...(recoloured && brand.kit.origin ? { origin: { ...brand.kit.origin, colors: "user" as const } } : {}) } : null;
  const savePictures = async () => { for (const [assetId, value] of Object.entries(hidden)) await api.updateAsset(assetId, { hidden: value }); };

  async function confirm() {
    setBusy("confirm");
    setError("");
    try {
      await savePictures();
      await api.updateBrand(brand.id, {
        facts,
        ...changedWords(words, brand),
        ...(language !== brand.language ? { language } : {}),
        ...(kit ? { kit } : {}),
        confirm: true,
      });
      window.location.assign("/studio");
    } catch (failure) {
      setError(`That didn't save. ${messageOf(failure)}`);
      setBusy("");
    }
  }
  /** A new reading writes the description and the facts anew; the owner's name, language, colours, voice and picture choices are stored first and survive it. */
  async function readAgain() {
    const { name, brief } = changedWords(words, brand);
    if (brief && !window.confirm("Read the site again? What you changed in the description is written anew.")) return;
    setBusy("again");
    setError("");
    try {
      await savePictures();
      const kept = { ...(name ? { name } : {}), ...(language !== brand.language ? { language } : {}), ...(kit && recoloured ? { kit } : {}) };
      if (Object.keys(kept).length) await api.updateBrand(brand.id, kept);
      await api.analyzeBrand(brand.id, { style });
      window.location.assign(`/studio/brand/${brand.id}`);
    } catch (failure) {
      setError(messageOf(failure));
      setBusy("");
    }
  }

  if (another) return <SiteStep initialSite={asked} detail={`I read ${host || "what you wrote"} before. Another site starts afresh.`} onCancel={() => setAnother(false)} />;
  const shown = assets.map(asset => (asset.id in hidden ? { ...asset, meta: { ...asset.meta, hidden: hidden[asset.id], hiddenBy: hidden[asset.id] ? asset.meta.hiddenBy ?? ("owner" as const) : undefined } } : asset));
  return (
    <>
      <section className="k-box" aria-label="Check the brand">
        <BrandSentence brand={brand} words={words} disabled={Boolean(busy)} onChange={setWords} />
        {brand.error?.step === "analyze" && !error && <Problem small>I couldn&apos;t read {host || "it"} again. {errorDetail(brand.error)} What I found before is still here.</Problem>}
        {error && <Problem>{error}</Problem>}
        <div className="k-go">
          <Button icon="check" busy={busy === "confirm"} busyLabel="Saving…" disabled={Boolean(busy) || facts.length === 0 || !isComplete(words, brand)} onClick={() => void confirm()}>Looks right</Button>
          {host && <Button variant="plain" icon="again" busy={busy === "again"} busyLabel="Starting…" disabled={Boolean(busy)} onClick={() => void readAgain()}>Read the site again</Button>}
          <Button variant="link" icon="globe" disabled={Boolean(busy)} onClick={() => setAnother(true)}>{host ? "Wrong site" : "Give a site instead"}</Button>
          <p>Change anything that&apos;s wrong, here or below.</p>
        </div>
      </section>
      <ReadingNotes notes={brand.readingNotes} host={host} />
      <BrandBoard brand={brand.kit && colors ? { ...brand, kit: { ...brand.kit, colors } } : brand} assets={assets} disabled={Boolean(busy)} onColor={(role, value) => setColors(current => current && { ...current, [role]: value })}
        logoAction={<div><UploadButton label={brand.kit?.logo.assetId ? "Replace logo" : "Add your logo"} kind="logo" brandId={brand.id} onError={setError} onBusy={on => setBusy(on ? "logo" : "")} onUploaded={({ brand: next }) => { setError(""); onBrand(next); router.refresh(); }} /></div>} />
      {brandImages(assets).length > 0 && <BrandPictures assets={shown} onToggle={asset => setHidden(current => ({ ...current, [asset.id]: !asset.meta.hidden }))} />}
      <Facts open facts={facts} disabled={Boolean(busy)} onRemove={id => setFacts(list => list.filter(item => item.id !== id))}>
        {facts.length === 0 && <Problem small live={false}>I need at least one fact to write from. Read the site again to get them back.</Problem>}
      </Facts>
      <section className="k-sec" aria-labelledby="voice-title">
        <h2 id="voice-title">How posts are written</h2>
        <VoiceControls brand={brand} style={style} language={language} onStyle={setStyle} onLanguage={setLanguage} />
      </section>
    </>
  );
}

// ---------- The settled brand ----------

const descriptionOf = (brand: BrandVM) => ({ audience: plain(brand.brief?.audience ?? ""), voice: plain(brand.brief?.voice ?? "") });

/** Fields after a save: the saved form and every untouched field take the stored value, the rest keep what was typed. */
const following = <T extends Record<string, string>>(typed: T, before: T, after: T, saved: boolean): T =>
  Object.fromEntries(Object.keys(typed).map(key => [key, saved || typed[key] === before[key] ? after[key] : typed[key]])) as T;

function BrandPage({ brand, assets, asked, onBrand, onAssets }: { brand: BrandVM; assets: AssetVM[]; asked: string; onBrand: (brand: BrandVM) => void; onAssets: Dispatch<SetStateAction<AssetVM[]>> }) {
  const router = useRouter();
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyImage, setBusyImage] = useState("");
  const [reading, setReading] = useState(false);
  const [words, setWords] = useState(() => wordsOf(brand));
  const [brief, setBrief] = useState(() => descriptionOf(brand));
  const host = hostOf(brand.website);
  const style = styleOf(brand);
  const clearToast = useCallback(() => setToast(""), []);
  const wordChanges = changedWords(words, brand);
  const stored = descriptionOf(brand);
  const briefDirty = brief.audience !== stored.audience || brief.voice !== stored.voice;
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
      onAssets(current => current.map(item => (item.id === next.id ? { ...item, meta: next.meta } : item)));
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
      <section className="k-box" aria-label="The brand">
        <BrandSentence brand={brand} words={words} disabled={saving} onChange={setWords} />
        {asked && <Problem small live={false}>This workspace already writes for {brand.name}, so I didn&apos;t read {asked}. One workspace holds one brand.</Problem>}
        {failedRead && <Problem small>I couldn&apos;t read {host || "the site"} this time. {errorDetail(brand.error)} Your facts, voice and pictures are as they were.</Problem>}
        {error && <Problem small>{error}</Problem>}
        <div className="k-go">
          {wordsDirty && <Button icon="check" busy={saving} busyLabel="Saving…" disabled={!isComplete(words, brand)} onClick={() => void patch(wordChanges, "Saved. New posts will use it.", "words")}>Save the change</Button>}
          {host && <Button variant="plain" icon="again" busy={reading} busyLabel="Starting…" onClick={() => void readAgain()}>Read the site again</Button>}
          {host && <a className="k-link" href={brand.website} target="_blank" rel="noreferrer noopener"><Icon name="outside" size={20} />{host}</a>}
          <p suppressHydrationWarning>Last changed {updated}. Changes apply to new posts.</p>
        </div>
      </section>
      <ReadingNotes notes={brand.readingNotes} host={host} />

      <BrandBoard brand={brand} assets={assets} onColor={setColor} disabled={saving}
        logoAction={<div><UploadButton label={brand.kit?.logo.assetId ? "Replace logo" : "Add your logo"} kind="logo" brandId={brand.id} onError={setError} onUploaded={() => { router.refresh(); void api.getBrand(brand.id).then(next => onBrand(toBrandVM(next.brand))); setToast("Logo saved. New slides will use it."); }} /></div>}
        colorAction={<ColourSave brand={brand} onSave={saveColors} saving={saving} />} />

      <BrandPictures assets={assets} busyId={busyImage} onToggle={asset => void toggleImage(asset)}
        add={<UploadButton tile label="Add photos" kind="photo" multiple brandId={brand.id} onError={setError} onUploaded={({ asset }) => { onAssets(current => [...current, asset]); setToast("Photo added. Kely can put it on slides."); }} />} />

      <section className="k-sec" aria-labelledby="voice-title">
        <h2 id="voice-title">How posts are written</h2>
        {(brand.voiceSample ?? brand.brief?.sample) && <blockquote className="k-quote">{brand.voiceSample ?? brand.brief?.sample}</blockquote>}
        <VoiceControls brand={brand} style={style} language={brand.language} disabled={saving}
          onStyle={next => brand.kit && void patch({ kit: { ...brand.kit, style: next } }, "Voice saved. New posts will use it.")}
          onLanguage={next => void patch({ language: next }, "Language saved. New posts will use it.")} />
        {brand.brief && (
          <div className="k-pair">
            <div className="k-field"><label className="k-label" htmlFor="b-audience"><Icon name="people" size={20} />Who it&apos;s for</label><textarea className="k-textarea" id="b-audience" maxLength={600} value={brief.audience} onChange={event => setBrief({ ...brief, audience: event.target.value })} /></div>
            <div className="k-field"><label className="k-label" htmlFor="b-voice"><Icon name="answer" size={20} />How posts should sound</label><textarea className="k-textarea" id="b-voice" maxLength={600} value={brief.voice} onChange={event => setBrief({ ...brief, voice: event.target.value })} /></div>
            {briefDirty && <div><Button variant="plain" small icon="check" disabled={saving || !brief.audience.trim() || !brief.voice.trim()}
              onClick={() => brand.brief && void patch({ brief: { ...brand.brief, audience: brief.audience.trim(), voice: brief.voice.trim() } }, "Saved. Check that the sentence at the top still fits.", "description")}>Save the description</Button></div>}
          </div>
        )}
      </section>

      <Facts facts={brand.facts} disabled={saving} onRemove={id => void patch({ facts: brand.facts.filter(fact => fact.id !== id) }, "Fact removed. New posts won't use it.")}>
        <AddFact brand={brand} disabled={saving} onAdded={facts => patch({ facts }, "Fact added. New posts can use it.")} />
      </Facts>
      <PublishedPosts brandId={brand.id} look={brand.kit?.look ?? "editorial"} onBrandChanged={() => void api.getBrand(brand.id).then(next => onBrand(toBrandVM(next.brand))).catch(() => undefined)} />
      <Toast message={toast} onDone={clearToast} />
    </>
  );
}

function ReadingNotes({ notes, host }: { notes: string[]; host: string }) {
  if (!notes.length) return null;
  return (
    <div className="k-readnotes" role="note" aria-label={host ? `Notes from reading ${host}` : "Notes from reading"}>
      <Icon name="globe" />
      <div>{notes.map(note => <p key={note}>{note}</p>)}</div>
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
      <Button small icon="check" busy={saving} busyLabel="Saving…" onClick={() => { saved.current = JSON.stringify(brand.kit?.colors); onSave(); }}>Save colours</Button>
      <span className="k-small">New slides use them; slides already drawn keep theirs.</span>
    </div>
  );
}
