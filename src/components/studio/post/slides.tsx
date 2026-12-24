"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import { ARCHETYPE_SLOTS, isDesign, MAX_SLIDE_REDESIGNS, type LookId, type RenderRequest, type SlideSpec } from "../../../shared/studio";
import { api, PHOTO_TYPES } from "../client";
import { Blank, Button, Pick, Problem, Segmented } from "../ui";
import { gapsIn, type PostVM } from "../view";
import type { PostUpdate } from "./post-screen";

const LOOKS: { value: LookId; label: string }[] = [{ value: "editorial", label: "Editorial" }, { value: "index", label: "Index" }, { value: "block", label: "Block" }];
const SLOT_LABELS: Record<string, string> = {
  eyebrow: "Label above", headline: "Headline", sub: "Supporting line", value: "Number", context: "Unit", label: "What it counts",
  value2: "Second number", context2: "Second unit", label2: "What the second counts", body: "Body", quote: "Quote", attribution: "Who said it",
  title: "Title", items: "Points", action: "Action", caption: "Caption",
};
const ORDER = ["first", "second", "third", "fourth", "fifth", "sixth"];
const IDEAS = ["make the headline shorter", "use another picture", "change the background"];
const MAX_REQUEST = 440;

/** A slide's index, or every slide. */
export type SlideTarget = `${number}` | "all";

/** Words typed on slides and not drawn yet, by the slide's drawing, so looking at another slide does not lose them. */
export type SlideDrafts = Record<string, { texts?: string[]; slots?: Record<string, string> }>;

/** "On the first slide, make the headline shorter.": one paid change of the drawn slides, in the owner's words. */
export function ChangeSentence({ post, update, count, target, onTarget, disabled, ideas }: { post: PostVM; update: PostUpdate; count: number; target: SlideTarget; onTarget: (target: SlideTarget) => void; disabled: boolean; ideas?: boolean }) {
  const [request, setRequest] = useState("");
  const [error, setError] = useState("");
  const left = post.slideChanges.wordEdits;
  const places: { value: SlideTarget; label: string }[] = [...Array.from({ length: count }, (_, index) => ({ value: `${index}` as const, label: `the ${ORDER[index]} slide` })), { value: "all", label: "every slide" }];

  async function change() {
    if (disabled || update.busy) return;
    if (!request.trim()) return setError("Say what should change on the slide.");
    setError("");
    const where = count === 1 ? "On the slide" : target === "all" ? "On every slide" : `On slide ${Number(target) + 1} only`;
    if (await update.run(() => api.reviseSlides(post.id, `${where}: ${request.trim()}`))) setRequest("");
  }

  if (left === 0) return <p className="k-h">This post has used its changes by request. You can still type over the words on each slide.</p>;
  return (
    <>
      <p className="k-h">
        On {count === 1 ? "the slide" : <span className="k-nowrap"><Pick label="Which slide" value={target} options={places} disabled={disabled} onChange={onTarget} />,</span>}{count === 1 ? ", " : " "}
        <Blank label="What to change on the slide" value={request} placeholder={IDEAS[0]} disabled={disabled} invalid={Boolean(error)} describedBy={error ? "change-error" : undefined} maxLength={MAX_REQUEST}
          onChange={value => { setRequest(value); setError(""); }} onEnter={() => void change()} />.
      </p>
      {error && <Problem small id="change-error">{error}</Problem>}
      <div className={ideas ? "k-go" : "k-row"}>
        <Button disabled={disabled} busy={update.busy} busyLabel="Starting…" onClick={() => void change()}>Change it</Button>
        {left <= 5 && <span>{left === 1 ? "One change" : `${left} changes`} left for this post</span>}
      </div>
      {ideas && <div className="k-chips" role="group" aria-label="Things you can ask for">{IDEAS.filter(idea => post.withPictures || !idea.includes("picture")).map(idea => <button key={idea} type="button" className="k-chip" disabled={disabled} onClick={() => { setRequest(idea); setError(""); }}>{idea}</button>)}</div>}
    </>
  );
}

function SlotEditor({ slide, kept, onDraft, disabled, onSave }: { slide: SlideSpec; kept?: Record<string, string>; onDraft: (draft: Record<string, string>) => void; disabled: boolean; onSave: (slots: SlideSpec["slots"]) => void }) {
  const rules = ARCHETYPE_SLOTS[slide.archetype];
  const [draft, keepDraft] = useState<Record<string, string>>(() => kept ?? Object.fromEntries(Object.keys(rules).map(name => {
    const value = slide.slots[name];
    return [name, Array.isArray(value) ? value.join("\n") : value ?? ""];
  })));
  const setDraft = (next: Record<string, string>) => { keepDraft(next); onDraft(next); };
  const problems = Object.entries(rules).flatMap(([name, rule]) => {
    const label = SLOT_LABELS[name] ?? name;
    if (rule.items) {
      const items = (draft[name] ?? "").split("\n").map(item => item.trim()).filter(Boolean);
      if (items.length < rule.items[0] || items.length > rule.items[1]) return [`${label}: ${rule.items[0]} to ${rule.items[1]} lines.`];
      return items.some(item => [...item].length > rule.maxChars) ? [`${label}: each line up to ${rule.maxChars} characters.`] : [];
    }
    const text = (draft[name] ?? "").trim();
    if (rule.required && !text) return [`${label} is needed.`];
    return [...text].length > rule.maxChars ? [`${label}: up to ${rule.maxChars} characters.`] : [];
  });
  function save(event: React.FormEvent) {
    event.preventDefault();
    if (problems.length) return;
    const slots: SlideSpec["slots"] = {};
    for (const [name, rule] of Object.entries(rules)) {
      const raw = draft[name] ?? "";
      if (rule.items) { const items = raw.split("\n").map(item => item.trim()).filter(Boolean); if (items.length) slots[name] = items; }
      else if (raw.trim()) slots[name] = raw.trim();
    }
    onSave(slots);
  }
  return (
    <form className="k-stack" onSubmit={save}>
      {Object.entries(rules).map(([name, rule]) => (
        <div key={name} className="k-field">
          <label className="k-label" htmlFor={`slot-${name}`}>{SLOT_LABELS[name] ?? name}{rule.required ? "" : " (optional)"}</label>
          {rule.items || rule.maxLines > 1
            ? <textarea className="k-textarea" id={`slot-${name}`} value={draft[name]} disabled={disabled} onChange={event => setDraft({ ...draft, [name]: event.target.value })} aria-describedby={`slot-${name}-help`} />
            : <input className="k-input" id={`slot-${name}`} value={draft[name]} disabled={disabled} onChange={event => setDraft({ ...draft, [name]: event.target.value })} aria-describedby={`slot-${name}-help`} />}
          <span className="k-small" id={`slot-${name}-help`}>{rule.items ? `One point per line, ${rule.items[0]} to ${rule.items[1]}, each up to ${rule.maxChars} characters.` : `Up to ${rule.maxChars} characters.`}</span>
        </div>
      ))}
      {problems.length > 0 && <Problem small>{problems.join(" ")}</Problem>}
      <div><Button type="submit" variant="plain" small disabled={disabled || problems.length > 0}>Redraw this slide</Button></div>
    </form>
  );
}

/** Every piece of text on one designed slide, editable by hand. */
function TextsEditor({ texts, kept, onDraft, disabled, onSave }: { texts: string[]; kept?: string[]; onDraft: (draft: string[]) => void; disabled: boolean; onSave: (texts: string[]) => void }) {
  const [draft, keepDraft] = useState(kept ?? texts);
  const setDraft = (next: string[]) => { keepDraft(next); onDraft(next); };
  const changed = draft.some((text, index) => text !== texts[index]);
  return (
    <form className="k-stack" onSubmit={event => { event.preventDefault(); if (changed) onSave(draft); }}>
      {draft.map((text, index) => <input key={index} className="k-input" aria-label={`Words on the slide, part ${index + 1}`} value={text} maxLength={1000} disabled={disabled} onChange={event => setDraft(draft.map((item, at) => (at === index ? event.target.value : item)))} />)}
      <div><Button type="submit" variant="plain" small disabled={disabled || !changed}>Redraw this slide</Button></div>
    </form>
  );
}

/** One slide large, the others beside it, and everything that can change it. */
export function SlideEditor({ post, update, slides, index, onIndex, drafts, locked, wait, trouble }: { drafts: RefObject<SlideDrafts>; post: PostVM; update: PostUpdate; slides: (string | null)[]; index: number; onIndex: (index: number) => void; locked: boolean; wait: ReactNode; trouble: ReactNode }) {
  const plan = post.slides;
  const design = isDesign(plan) ? plan : null;
  const template = isDesign(plan) ? null : plan;
  const count = slides.length;
  const redesigns = post.slideChanges.redesigns;
  const [every, setEvery] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const photos = post.assets.filter(asset => asset.kind === "photo" && !asset.meta.hidden);
  const waiting = gapsIn(post.finalText ?? "").length > 0;
  const off = locked || post.status !== "ready";
  const render = (input: RenderRequest) => void update.run(() => api.render(post.id, input));
  const old = locked && post.status === "rendering" ? " is-old" : "";
  const version = plan?.assetIds[index] ?? "";

  async function addPhoto(file: File | undefined) {
    setPhotoError("");
    if (!file) return;
    if (!PHOTO_TYPES.split(",").includes(file.type)) return setPhotoError(`${file.name} isn't a picture Kely can use. Add a PNG, JPEG or WebP file up to 10 MB.`);
    await update.run(() => api.uploadPostImage(post.id, file));
    if (photoInput.current) photoInput.current.value = "";
  }

  return (
    <main id="main" className="k-ed" tabIndex={-1}>
      <section className="k-ed-l" aria-label="Slides">
        <div className="k-thumbs">
          {slides.map((url, at) => <button key={at} type="button" className={`k-slide${old}`} aria-pressed={at === index} aria-label={`Slide ${at + 1} of ${count}`} onClick={() => { onIndex(at); setEvery(false); }}><img src={url ?? ""} alt="" /></button>)}
        </div>
        <div className={`k-slide${old}`}><img src={slides[index] ?? ""} alt={`Slide ${index + 1} of ${count}`} width={1080} height={1350} /></div>
      </section>
      <section className="k-ed-r is-tinted" aria-label="Change this slide">
        {trouble}
        {wait || (design && <ChangeSentence ideas post={post} update={update} count={count} target={every ? "all" : `${index}`} onTarget={target => { setEvery(target === "all"); if (target !== "all") onIndex(Number(target)); }} disabled={off} />)}
        {!wait && (
          <div className="k-stack" style={{ paddingTop: 34 }}>
            <details className="k-more is-small" open={Boolean(template || drafts.current[version])}>
              <summary>Type over the words on this slide</summary>
              <div className="k-more-body">
                {template
                  ? <SlotEditor key={version} kept={drafts.current[version]?.slots} onDraft={slots => { drafts.current[version] = { slots }; }} slide={template.slides[index]} disabled={off} onSave={slots => render({ slides: template.slides.map((spec, at) => (at === index ? { ...spec, slots } : spec)) })} />
                  : design && <TextsEditor key={version} kept={drafts.current[version]?.texts} onDraft={texts => { drafts.current[version] = { texts }; }} texts={design.texts[index] ?? []} disabled={off} onSave={texts => render({ texts: design.texts.map((slide, at) => (at === index ? texts : slide)) })} />}
              </div>
            </details>
            {template && <Segmented label="Look" value={template.look} disabled={off} options={LOOKS} onChange={look => { if (look !== template.look) render({ look }); }} />}
            {post.withPictures && (
              <details className="k-more is-small">
                <summary>Add your own picture</summary>
                <div className="k-more-body">
                  {photos.length > 0 && (
                    <ul className="k-images">
                      {photos.map(photo => <li key={photo.id}><figure><img src={photo.url} alt={photo.meta.label ?? "Your picture"} /><figcaption>{photo.meta.label} <button type="button" className="k-link is-inline" disabled={off} onClick={() => void update.run(() => api.hidePostImage(post.id, photo.id))}>Don&apos;t use</button></figcaption></figure></li>)}
                    </ul>
                  )}
                  <div><Button variant="plain" small disabled={off} onClick={() => photoInput.current?.click()}>Add a photo or screenshot</Button></div>
                  <input ref={photoInput} type="file" hidden accept={PHOTO_TYPES} onChange={event => void addPhoto(event.target.files?.[0])} />
                  {photoError && <Problem small>{photoError}</Problem>}
                  {photos.length > 0 && <p>Design all slides again to place a new picture.</p>}
                </div>
              </details>
            )}
            <details className="k-more is-small">
              <summary>Design all slides again</summary>
              <div className="k-more-body">
                <p>New slides are designed from your text, and changes you made on slides are replaced. {redesigns} of {MAX_SLIDE_REDESIGNS} left for this post.</p>
                <div><Button variant="plain" small disabled={off || waiting || redesigns === 0} onClick={() => render({ replan: true })}>Design them again</Button></div>
              </div>
            </details>
          </div>
        )}
      </section>
    </main>
  );
}
