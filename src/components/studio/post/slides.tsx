"use client";

import { useRef, useState, type ReactNode } from "react";
import { ARCHETYPE_SLOTS, isDesign, MAX_SLIDE_REDESIGNS, type LookId, type RenderRequest, type SlideSpec } from "../../../shared/studio";
import { api, PHOTO_TYPES } from "../client";
import { Icon } from "../icons";
import { Blank, Button, GrowingText, IconButton, Pick, Problem, Segmented } from "../ui";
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
export function ChangeSentence({ post, update, count, target, onTarget, disabled }: { post: PostVM; update: PostUpdate; count: number; target: SlideTarget; onTarget: (target: SlideTarget) => void; disabled: boolean }) {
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

  if (left === 0) return <h2>This post has used its changes by request. You can still type over the words on each slide.</h2>;
  return (
    <>
      <p className="k-h is-s">
        On {count === 1 ? "the slide" : <span className="k-nowrap"><Pick label="Which slide" value={target} options={places} disabled={disabled} onChange={onTarget} />,</span>}{count === 1 ? ", " : " "}
        <Blank label="What to change on the slide" value={request} placeholder={IDEAS[0]} disabled={disabled} invalid={Boolean(error)} describedBy={error ? "change-error" : undefined} maxLength={MAX_REQUEST}
          onChange={value => { setRequest(value); setError(""); }} onEnter={() => void change()} />.
      </p>
      {error && <Problem small id="change-error">{error}</Problem>}
      <div className="k-chips" role="group" aria-label="Things you can ask for">{IDEAS.filter(idea => post.withPictures || !idea.includes("picture")).map(idea => <button key={idea} type="button" className="k-chip" aria-pressed={request.trim() === idea} disabled={disabled} onClick={() => { setRequest(idea); setError(""); }}>{idea[0].toUpperCase()}{idea.slice(1)}</button>)}</div>
      <div className="k-tools">
        <Button variant={request.trim() ? "primary" : "plain"} small icon="pen" disabled={disabled} busy={update.busy} busyLabel="Starting…" onClick={() => void change()}>Change it</Button>
        {left <= 5 && <span className="k-small">{left === 1 ? "One change" : `${left} changes`} left for this post</span>}
      </div>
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
      <div><Button type="submit" variant="plain" small icon="again" disabled={disabled || problems.length > 0}>Redraw this slide</Button></div>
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
      <div className="k-words">
        {draft.map((text, index) => <GrowingText key={index} className="k-input" aria-label={`Words on the slide, part ${index + 1}`} value={text} maxLength={1000} disabled={disabled} onChange={event => setDraft(draft.map((item, at) => (at === index ? event.target.value.replace(/\n+/gu, " ") : item)))} />)}
      </div>
      <div><Button type="submit" variant="plain" small icon="again" disabled={disabled || !changed}>Redraw this slide</Button></div>
    </form>
  );
}

/** One slide large, the others beside it, and everything that can change it. */
export function SlideEditor({ post, update, slides, index, onIndex, onClose, drafts, locked, wait, trouble }: { drafts: SlideDrafts; post: PostVM; update: PostUpdate; slides: (string | null)[]; index: number; onIndex: (index: number) => void; onClose: () => void; locked: boolean; wait: ReactNode; trouble: ReactNode }) {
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

  const show = (at: number) => { onIndex((at + count) % count); setEvery(false); };
  return (
    <div className="k-ed">
      <section className="k-ed-l" aria-label="Slides">
        <div className="k-ed-top">
          <Button variant="plain" small icon="back" onClick={onClose}>Back to the post</Button>
          {count > 1 && <span className="k-ed-turn"><IconButton icon="left" label="Previous slide" onClick={() => show(index - 1)} /><b>{index + 1} of {count}</b><IconButton icon="right" label="Next slide" onClick={() => show(index + 1)} /></span>}
        </div>
        <div className={`k-slide${old}`}><img src={slides[index] ?? ""} alt={`Slide ${index + 1} of ${count}`} width={1080} height={1350} /></div>
        {count > 1 && (
          <div className="k-thumbs">
            {slides.map((url, at) => <button key={at} type="button" className={`k-slide${old}`} aria-pressed={at === index} aria-label={`Slide ${at + 1} of ${count}`} onClick={() => show(at)}><img src={url ?? ""} alt="" /></button>)}
          </div>
        )}
      </section>
      <div className="k-ed-r">
        {trouble}
        {(wait || design) && (
          <section className="k-box is-low" aria-label="Change this slide">
            {wait || <ChangeSentence post={post} update={update} count={count} target={every ? "all" : `${index}`} onTarget={target => { setEvery(target === "all"); if (target !== "all") onIndex(Number(target)); }} disabled={off} />}
          </section>
        )}
        {!wait && (
          <>
            <section className="k-tile" aria-labelledby="words-title">
              <h2 id="words-title"><Icon name="text" />Words on this slide</h2>
              {template
                ? <SlotEditor key={version} kept={drafts[version]?.slots} onDraft={slots => { drafts[version] = { slots }; }} slide={template.slides[index]} disabled={off} onSave={slots => render({ slides: template.slides.map((spec, at) => (at === index ? { ...spec, slots } : spec)) })} />
                : design && <TextsEditor key={version} kept={drafts[version]?.texts} onDraft={texts => { drafts[version] = { texts }; }} texts={design.texts[index] ?? []} disabled={off} onSave={texts => render({ texts: design.texts.map((slide, at) => (at === index ? texts : slide)) })} />}
            </section>
            {template && <Segmented label="Look" value={template.look} disabled={off} options={LOOKS} onChange={look => { if (look !== template.look) render({ look }); }} />}
            <section className="k-tile" aria-labelledby="all-title">
              <h2 id="all-title"><Icon name="slides" />All slides</h2>
              {post.withPictures && photos.length > 0 && (
                <ul className="k-images is-small">
                  {photos.map(photo => <li key={photo.id}><figure><img src={photo.url} alt={photo.meta.label ?? "Your picture"} /><IconButton icon="x" label={`Don't use ${photo.meta.label ?? "this picture"}`} disabled={off} onClick={() => void update.run(() => api.hidePostImage(post.id, photo.id))} /></figure></li>)}
                </ul>
              )}
              {photoError && <Problem small>{photoError}</Problem>}
              <div className="k-tools">
                {post.withPictures && <Button variant="plain" small icon="upload" disabled={off} onClick={() => photoInput.current?.click()}>Add your own picture</Button>}
                <Button variant="plain" small icon="again" disabled={off || waiting || redesigns === 0} onClick={() => render({ replan: true })}>Design all slides again</Button>
                <input ref={photoInput} type="file" hidden accept={PHOTO_TYPES} onChange={event => void addPhoto(event.target.files?.[0])} />
              </div>
              <p className="k-small">{photos.length > 0 ? "Design the slides again to place a new picture. " : ""}New slides replace the changes you made on these. {redesigns} of {MAX_SLIDE_REDESIGNS} redesigns left.</p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
