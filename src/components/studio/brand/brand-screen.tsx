"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { BrandFact, BrandKit, Language, UpdateBrandRequest } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { SiteStep } from "../onboarding/site-step";
import { postsPath } from "../paths";
import { NewPost } from "../post/posts-home";
import { SourceLink } from "../post/cards";
import { StudioShell, type ShellUser } from "../shell";
import { useTabSignal } from "../tab-signal";
import { useUnsaved } from "../use-unsaved";
import { Icon, type IconName } from "../icons";
import { Button, CannedStrip, Confirm, Problem, Toast } from "../ui";
import { usePolling } from "../use-polling";
import { brandRef, calendarDay, errorDetail, toBrandVM, type AssetVM, type BrandVM, type CurrentThingVM } from "../view";
import { DeleteBusiness } from "./delete-business";
import { AddFact, BrandBoard, brandImages, BrandPictures, FactList, hostOf, LanguageSelect, styleOf, UploadButton, VoiceControls } from "./parts";
import { PublishedPosts } from "./post-style";
import { descriptionOf, suggestions } from "./profile-helpers";
import { Highlights, Reading } from "./reading";
import { BrandFields, changedWords, isComplete, wordsOf } from "./sentence";

/** `posts`: how many the business has. `others`: another business is ready, so there are posts to go back to. */
type Screen = { user: ShellUser; initial: BrandVM; initialAssets: AssetVM[]; things: CurrentThingVM[]; posts: number; others: boolean };
type ProfileProps = {
  brand: BrandVM;
  assets: AssetVM[];
  things: CurrentThingVM[];
  posts: number;
  onBrand: (brand: BrandVM) => void;
  onAssets: Dispatch<SetStateAction<AssetVM[]>>;
  onBack?: () => void;
};

/** The first post can start while the site is being read. Reviewing the full profile is optional. */
export function BrandScreen({ user, initial, initialAssets, things, posts, others }: Screen) {
  const router = useRouter();
  const [brand, setBrand] = useState(initial);
  const [assets, setAssets] = useState(initialAssets);
  const [review, setReview] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pollError, setPollError] = useState("");
  const reading = brand.status === "analyzing";
  const failed = brand.status === "draft" || brand.status === "failed";
  const wasReading = useRef(reading);
  // Whoever watched the reading starts with a post; on every later visit this address is the profile.
  const [arriving] = useState(initial.status !== "ready");
  const showStarter = arriving || brand.status !== "ready";
  const profile = brand.status === "ready" && (review || !arriving);
  const host = hostOf(brand.website);
  const sawPictures = reading && Boolean(brand.progress?.done.includes("pictures"));

  useEffect(() => setAssets(initialAssets), [initialAssets]);
  usePolling(reading, async () => {
    try {
      return await api.getBrand(brand.id);
    } catch (failure) {
      return { failure: messageOf(failure) };
    }
  }, next => {
    if ("failure" in next) return setPollError(next.failure);
    setPollError("");
    setBrand(toBrandVM(next.brand));
  });
  // Refresh only at real milestones. Asset URLs are on the server-rendered page, not the progress endpoint.
  useEffect(() => { if (sawPictures) router.refresh(); }, [sawPictures, router]);
  useEffect(() => {
    if (reading) {
      wasReading.current = true;
      setError("");
      setReview(false);
    } else if (wasReading.current) {
      wasReading.current = false;
      router.refresh();
    }
  }, [reading, router]);
  const result = failed || brand.error ? "I need a little more information" : `${brand.name} is ready`;
  useTabSignal(reading, `Reading ${host || brand.name}…`, result, result);

  async function changeLanguage(language: Language) {
    if (language === brand.language) return;
    setSaving(true);
    setError("");
    try {
      setBrand(toBrandVM((await api.updateBrand(brand.id, { language })).brand));
    } catch (failure) {
      setError(`I couldn’t change the language. ${messageOf(failure)}`);
    } finally {
      setSaving(false);
    }
  }

  function showProfile(open: boolean) {
    setReview(open);
    setError("");
    window.scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true });
  }

  const images = brandImages(assets).length;
  const ideas = brand.status === "ready" ? suggestions(brand) : [];
  return (
    <StudioShell user={user} brand={brandRef(brand)} back={profile ? { href: postsPath(brand.id) } : others ? { href: "/studio" } : undefined}>
      <main id="main" className={`k-main ob-main ${profile ? "ob-profile" : "butter-home ob-setup"}`} tabIndex={-1}>
        {profile && <BrandPage brand={brand} assets={assets} things={things} posts={posts} onBrand={setBrand}
          onAssets={setAssets} onBack={showStarter ? () => showProfile(false) : undefined} />}
        {failed && <><ReadFailed brand={brand} onBrand={setBrand} /><DeleteBusiness brand={brand} posts={posts} /></>}
        {/* Leave the composer mounted through polling, inline retries and the optional business review. */}
        {showStarter && <div hidden={failed || profile}>
          {reading ? <>
            <Reading brand={brand} assets={assets} />
            {pollError && <Problem small>{pollError} I’ll keep checking.</Problem>}
          </> : <div className="ob-result">
            <Highlights assets={assets} />
            <div>
              <strong>{brand.name}</strong>
              <button type="button" disabled={saving} onClick={() => showProfile(true)}>See what I found</button>
              <Link href="/studio/brand/new">Not your business?</Link>
            </div>
          </div>}
          <NewPost brand={brandRef(brand)} topics={ideas} canLook={Boolean(host)} withPictures={brand.kit?.postStyle?.decisions.picturesDefault ?? true}
            lastPlatform={null} posts={[]} empty={false} pending={reading || failed || saving}
            heading={reading ? <h2>Already have a post in mind?</h2> : <>
              <h1>What’s new at {brand.name}?</h1>
              <p className="ob-intro">
                {images ? `I found ${images} ${images === 1 ? "image" : "images"} you can use. ` : ""}
                {ideas.length ? "Pick an idea or tell me your own." : "Share a little news or add a photo to get started."}
              </p>
              {brand.error?.step === "analyze" && <Problem small>I couldn’t read {host || "the site"} again. {errorDetail(brand.error)} What I found before is still here.</Problem>}
              <ReadingNotes notes={brand.readingNotes} host={host} concise />
            </>} />
          {reading ? <p className="ob-hint">You can also wait for ideas. This usually takes a minute or two.</p> :
            <div className="ob-language">
              <Icon name="globe" size={18} /> Post language
              <LanguageSelect language={brand.language} onChange={next => void changeLanguage(next)} disabled={saving} />
              {saving && <span role="status">Translating…</span>}
            </div>}
          {error && <Problem>{error}</Problem>}
        </div>}
      </main>
      <CannedStrip canned={brand.canned} />
    </StudioShell>
  );
}

function ReadFailed({ brand, onBrand }: { brand: BrandVM; onBrand: (brand: BrandVM) => void }) {
  const kept = brand.facts.length;
  const failed = brand.status === "draft" ? "" : kept ? "I need a little more to go on" : "I couldn’t finish the analysis";
  return (
    <>
      <SiteStep brand={brand} onReading={onBrand} failed={failed} detail={errorDetail(brand.error)} />
      {kept > 0 && <KeptFacts facts={brand.facts} />}
    </>
  );
}

function Section({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  return (
    <details className="ob-section">
      <summary><Icon name={icon} size={20} />{title}<Icon name="down" size={18} /></summary>
      <div>{children}</div>
    </details>
  );
}

function KeptFacts({ facts }: { facts: BrandFact[] }) {
  return <Section title="Kept so far" icon="text"><FactList facts={facts} /></Section>;
}

const FACTS_SHOWN = 6;

function LastingFacts({ facts, children, ...actions }: { facts: BrandFact[]; onRemove: (id: string) => void; onCorrect: (id: string, claim: string) => Promise<boolean>; disabled: boolean; children: ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <section aria-labelledby="facts-title">
      <h2 id="facts-title">Always true</h2>
      <p className="ob-intro">Not right? Click a line to correct it, or tell me in a conversation.</p>
      <FactList facts={facts} limit={all ? undefined : FACTS_SHOWN} {...actions} />
      {facts.length > FACTS_SHOWN && <Button variant="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${facts.length}`}</Button>}
      {children}
    </section>
  );
}

const THINGS_SHOWN = 8;

/** Offers, prices and news: they come from a page and stop being used when they end. */
function ForNow({ things }: { things: CurrentThingVM[] }) {
  if (!things.length) return null;
  return (
    <section className="ob-now" aria-labelledby="now-title">
      <h2 id="now-title">True for now</h2>
      <ul>{things.slice(0, THINGS_SHOWN).map((thing, index) => (
        <li key={index}><b>{thing.claim}</b><p><span>{thing.ends ? `until ${calendarDay(thing.ends)}` : "no end date found"}</span><SourceLink url={thing.url} /></p></li>
      ))}</ul>
      <p className="ob-intro">I stop using these when they end.</p>
    </section>
  );
}

function ReadingNotes({ notes, host, concise }: { notes: string[]; host: string; concise?: boolean }) {
  if (!notes.length) return null;
  const title = host ? `Notes from reading ${host}` : "Notes from reading";
  return (
    <div className="k-readnotes" role="note" aria-label={title}>
      <Icon name="globe" size={17} />
      <div>
        <p>{notes[0]}</p>
        {notes.length > 1 && <details open={!concise}><summary>More details</summary>{notes.slice(1).map((note, i) => <p key={i}>{note}</p>)}</details>}
      </div>
    </div>
  );
}

function BrandPage({ brand, assets, things, posts, onBrand, onAssets, onBack }: ProfileProps) {
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyImage, setBusyImage] = useState(false);
  const [deleted, setDeleted] = useState<AssetVM>();
  const [reading, setReading] = useState(false);
  const [words, setWords] = useState(() => wordsOf(brand));
  const [description, setDescription] = useState(() => descriptionOf(brand));
  const [colors, setColors] = useState<BrandKit["colors"]>();
  const [style, setStyle] = useState(() => styleOf(brand));
  const [language, setLanguage] = useState(brand.language);
  const host = hostOf(brand.website);
  const clearToast = useCallback(() => { setToast(""); setDeleted(undefined); }, []);
  const wordChanges = changedWords(words, brand);
  const previous = descriptionOf(brand);
  const brief = wordChanges.brief ?? brand.brief;
  const audienceChanged = description.audience !== previous.audience;
  const voiceChanged = description.voice !== previous.voice;
  const changedStyle = JSON.stringify(style) !== JSON.stringify(styleOf(brand));
  const changedColors = colors && JSON.stringify(colors) !== JSON.stringify(brand.kit?.colors);
  const dirty = Boolean(changedStyle || changedColors || language !== brand.language || voiceChanged || audienceChanged || JSON.stringify(words) !== JSON.stringify(wordsOf(brand)));
  const valid = isComplete(words, brand) && (!audienceChanged || description.audience.trim()) && (!voiceChanged || description.voice.trim());
  const locked = saving || reading;

  const { leaving, stay, leave } = useUnsaved(dirty);

  function reset(next: BrandVM) {
    setWords(wordsOf(next));
    setDescription(descriptionOf(next));
    setColors(undefined);
    setStyle(styleOf(next));
    setLanguage(next.language);
    setError("");
  }

  async function patch(input: UpdateBrandRequest, done: string, resetFields = false) {
    setSaving(true);
    setError("");
    try {
      const next = toBrandVM((await api.updateBrand(brand.id, input)).brand);
      onBrand(next);
      if (resetFields) reset(next);
      setToast(done);
      return true;
    } catch (failure) {
      setError(`That didn’t save. ${messageOf(failure)}`);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    const changes: UpdateBrandRequest = { ...wordChanges };
    if (language !== brand.language) changes.language = language;
    if (brief && (audienceChanged || voiceChanged)) changes.brief = {
      ...brief,
      ...(audienceChanged ? { audience: description.audience.trim() } : {}),
      ...(voiceChanged ? { voice: description.voice.trim() } : {}),
    };
    if (brand.kit && (changedColors || changedStyle)) changes.kit = {
      ...brand.kit,
      ...(changedStyle ? { style } : {}),
      ...(colors && changedColors ? { colors, origin: brand.kit.origin ? { ...brand.kit.origin, colors: "user" } : undefined } : {}),
    };
    if (!Object.keys(changes).length) return reset(brand);
    await patch(changes, "Saved. Kely will use these details for new posts.", true);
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

  async function hideImage(asset: AssetVM, hidden: boolean) {
    setBusyImage(true);
    setError("");
    try {
      const { asset: next } = await api.updateAsset(asset.id, { hidden });
      onAssets(current => current.map(item => (item.id === next.id ? { ...item, meta: next.meta } : item)));
      setToast(hidden ? "Picture deleted." : "Picture restored.");
      setDeleted(hidden ? asset : undefined);
      return true;
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    } finally {
      setBusyImage(false);
    }
  }
  const restore = useMemo(() => (deleted ? () => void hideImage(deleted, false) : undefined), [deleted]);

  const updated = new Date(brand.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <>
      <div className="ob-top">
        <h1>What I know about {brand.name}</h1>
        {onBack && <Button variant="plain" icon="back" small disabled={locked || dirty} onClick={onBack}>Back to my post</Button>}
      </div>
      <p className="ob-intro" suppressHydrationWarning>Updated {updated} · Changes apply to new posts.</p>
      {brand.error?.step === "analyze" && <Problem small>I couldn’t read {host || "the site"} this time. {errorDetail(brand.error)} Your saved details are still here.</Problem>}
      <ReadingNotes notes={brand.readingNotes} host={host} concise />
      <div className={`ob-known${things.length ? " has-now" : ""}`}>
        <LastingFacts facts={brand.facts} disabled={locked} onRemove={id => void patch({ facts: brand.facts.filter(fact => fact.id !== id) }, "Fact removed from future posts.")}
          onCorrect={(id, claim) => patch({ facts: brand.facts.map(fact => (fact.id === id ? { ...fact, claim, edited: true } : fact)) }, "Corrected. New posts will use it.")}>
          <details className="ob-add"><summary><Icon name="plus" size={18} />Add a fact</summary><AddFact brand={brand} disabled={locked} onAdded={facts => patch({ facts }, "Fact added.")} /></details>
        </LastingFacts>
        <ForNow things={things} />
      </div>

      <h2>In short</h2>
      <BrandFields brand={brand} words={words} disabled={locked} onChange={setWords} />

      <Section title="Language and writing style" icon="answer">
        <VoiceControls brand={brand} style={style} language={language} disabled={locked} onStyle={setStyle} onLanguage={setLanguage} />
        {brand.brief && <div className="k-pair">
          <label className="k-field"><span className="k-label">Audience details</span>
            <textarea className="k-textarea" disabled={locked} maxLength={600} value={description.audience} onChange={event => setDescription({ ...description, audience: event.target.value })} /></label>
          <label className="k-field"><span className="k-label">Voice and tone</span>
            <textarea className="k-textarea" disabled={locked} maxLength={600} value={description.voice} onChange={event => setDescription({ ...description, voice: event.target.value })} /></label>
        </div>}
        {(brand.voiceSample ?? brand.brief?.sample) && <blockquote className="k-quote">{brand.voiceSample ?? brand.brief?.sample}</blockquote>}
      </Section>

      <Section title="Photos and graphics" icon="picture">
        <BrandPictures assets={assets} busy={busyImage} onDelete={asset => hideImage(asset, true)}
          add={<UploadButton tile label="Add photos" kind="photo" multiple brandId={brand.id} onError={setError}
            onUploaded={({ asset }) => { onAssets(current => [...current, asset]); setToast("Photo added."); }} />} />
      </Section>
      <Section title="Logo, colors and fonts" icon="pen">
        <BrandBoard brand={colors && brand.kit ? { ...brand, kit: { ...brand.kit, colors } } : brand} assets={assets} disabled={locked}
          onColor={(role, value) => { if (brand.kit) setColors({ ...(colors ?? brand.kit.colors), [role]: value }); }}
          logoAction={<div><UploadButton label={brand.kit?.logo.assetId ? "Replace logo" : "Add logo"} kind="logo" brandId={brand.id} onError={setError}
            onUploaded={({ brand: next, asset }) => { if (next) onBrand(next); onAssets(current => [...current, asset]); setToast("Logo saved."); }} /></div>} />
      </Section>
      <Section title="Style references" icon="posts">
        <PublishedPosts brandId={brand.id} look={brand.kit?.look ?? "editorial"}
          onBrandChanged={() => void api.getBrand(brand.id).then(next => onBrand(toBrandVM(next.brand))).catch(failure => setError(messageOf(failure)))} />
      </Section>
      {host && <div className="ob-source">
        <a className="ob-host" href={brand.website} target="_blank" rel="noreferrer noopener"><Icon name="globe" size={18} /><span>{host}</span><Icon name="outside" size={15} /></a>
        <Button variant="link" icon="again" busy={reading} busyLabel="Starting…" disabled={locked || dirty} onClick={() => void readAgain()}>Read site again</Button>
      </div>}
      <DeleteBusiness brand={brand} posts={posts} leave={leave} />
      {leaving && <Confirm title="Leave without saving?" keep="Keep editing" act="Leave" onKeep={stay} onAct={() => leave(leaving)}>Your changes to {brand.name} aren’t saved yet.</Confirm>}
      {(dirty || error) && <div className="ob-save">
        {error && <Problem small>{error}</Problem>}
        {dirty && <>
          <p>{valid ? "Unsaved changes" : "Complete the empty fields to save."}</p>
          <Button small variant="link" disabled={locked} onClick={() => reset(brand)}>Discard</Button>
          <Button small busy={saving} busyLabel="Saving…" disabled={locked || !valid} onClick={() => void save()}>Save changes</Button>
        </>}
      </div>}
      <Toast message={toast} onDone={clearToast} undo={restore} />
    </>
  );
}
