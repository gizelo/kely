"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ARCHETYPE_SLOTS, isDesign, MAX_SLIDE_REDESIGNS, PLATFORMS, type LookId, type RenderRequest, type SlideSpec } from "../../../shared/studio";
import { api, PHOTO_TYPES } from "../client";
import { copyText } from "./export";
import { startedAtOf, stagesFor } from "../progress";
import { Button, FieldError, InlineError, KelySays, Segmented, Toast, WaitPanel } from "../ui";
import { errorDetail, fillGap, gapsIn, versionTitle, wordCount, type PostVM } from "../view";
import type { PostUpdate } from "./post-screen";
import { setLabels, type BrandForPost } from "./variants";

const ARCHETYPE: Record<SlideSpec["archetype"], string> = { cover: "Cover", number: "Number", quote: "Quote", list: "List", cta: "Closing", image: "Picture" };
const LOOKS: { value: LookId; label: string }[] = [{ value: "editorial", label: "Editorial" }, { value: "index", label: "Index" }, { value: "block", label: "Block" }];
const SLOT_LABELS: Record<string, string> = {
  eyebrow: "Label above", headline: "Headline", sub: "Supporting line", value: "Number", context: "Unit", label: "What it counts",
  value2: "Second number", context2: "Second unit", label2: "What the second counts", body: "Body", quote: "Quote", attribution: "Who said it",
  title: "Title", items: "Points", action: "Action", caption: "Caption",
};

/** One gap in the text: the owner types the detail, or leaves it out. */
function GapField({ ask, onFill, onLeave, index }: { ask: string; onFill: (value: string) => void; onLeave: () => void; index: number }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const id = `gap-${index}`;
  return (
    <div className="k-gap-field">
      <label className="k-label" htmlFor={id}>Only you know this: {ask.replace(/\?*$/u, "")}?</label>
      <input className="k-input" id={id} value={value} maxLength={300} onChange={event => { setValue(event.target.value); setError(""); }}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); if (value.trim()) onFill(value); else setError("Type the detail, or leave it out."); } }}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      <div className="s-row">
        <Button variant="dark" size="small" onClick={() => (value.trim() ? onFill(value) : setError("Type the detail, or leave it out."))}>Put it in</Button>
        <Button variant="quiet" size="small" onClick={onLeave}>Leave it out</Button>
      </div>
    </div>
  );
}

function SlotEditor({ slide, disabled, onSave, onCancel }: { slide: SlideSpec; disabled: boolean; onSave: (slots: SlideSpec["slots"]) => void; onCancel: () => void }) {
  const rules = ARCHETYPE_SLOTS[slide.archetype];
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(rules).map(([name, rule]) => {
    const value = slide.slots[name];
    return [name, Array.isArray(value) ? value.join("\n") : value ?? (rule.items ? "" : "")];
  })));
  const problems = Object.entries(rules).flatMap(([name, rule]) => {
    const label = SLOT_LABELS[name] ?? name;
    if (rule.items) {
      const items = (draft[name] ?? "").split("\n").map(item => item.trim()).filter(Boolean);
      if (items.length < rule.items[0] || items.length > rule.items[1]) return [`${label}: ${rule.items[0]} to ${rule.items[1]} lines`];
      return items.some(item => [...item].length > rule.maxChars) ? [`${label}: each line up to ${rule.maxChars} characters`] : [];
    }
    const text = (draft[name] ?? "").trim();
    if (rule.required && !text) return [`${label} is needed`];
    return [...text].length > rule.maxChars ? [`${label}: up to ${rule.maxChars} characters`] : [];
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
    <form className="s-stack" style={{ gap: 12 }} onSubmit={save}>
      {Object.entries(rules).map(([name, rule]) => (
        <div key={name} className="k-field">
          <label className="k-label" htmlFor={`slot-${name}`}>{SLOT_LABELS[name] ?? name}{rule.required ? "" : " (optional)"}</label>
          {rule.items || rule.maxLines > 1
            ? <textarea className="k-textarea" id={`slot-${name}`} style={{ minHeight: 72 }} value={draft[name]} onChange={event => setDraft({ ...draft, [name]: event.target.value })} aria-describedby={`slot-${name}-help`} />
            : <input className="k-input" id={`slot-${name}`} value={draft[name]} onChange={event => setDraft({ ...draft, [name]: event.target.value })} aria-describedby={`slot-${name}-help`} />}
          <span className="k-help" id={`slot-${name}-help`}>{rule.items ? `One point per line, ${rule.items[0]} to ${rule.items[1]}, each up to ${rule.maxChars} characters.` : `Up to ${rule.maxChars} characters.`}</span>
        </div>
      ))}
      {problems.length > 0 && <p className="k-field-error" role="status">{problems.join(" · ")}</p>}
      <div className="s-row">
        <Button type="submit" variant="dark" size="small" disabled={disabled || problems.length > 0}>Redraw this slide</Button>
        <Button size="small" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

/** Every piece of text on one designed slide, editable by hand. */
function TextsEditor({ texts, disabled, onSave, onCancel }: { texts: string[]; disabled: boolean; onSave: (texts: string[]) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(texts);
  return (
    <form className="s-stack" style={{ gap: 12 }} onSubmit={event => { event.preventDefault(); onSave(draft); }}>
      {draft.map((text, index) => (
        <div key={index} className="k-field">
          <label className="k-label" htmlFor={`text-${index}`}>Text {index + 1}</label>
          <input className="k-input" id={`text-${index}`} value={text} maxLength={1000} onChange={event => setDraft(draft.map((item, at) => (at === index ? event.target.value : item)))} />
        </div>
      ))}
      <div className="s-row">
        <Button type="submit" variant="dark" size="small" disabled={disabled}>Redraw this slide</Button>
        <Button size="small" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

/** Slides beside the text: previews, the issues Kely could not fix itself, and a menu for the look and the plan. */
function Slides({ post, brand, update, stale }: { post: PostVM; brand: BrandForPost; update: PostUpdate; stale: boolean }) {
  const plan = post.slides;
  const design = isDesign(plan) ? plan : null;
  const template = isDesign(plan) ? null : plan;
  const redesigns = post.slideChanges.redesigns;
  const rendering = post.status === "rendering";
  const failed = post.status === "failed" && post.error?.step === "render";
  const [editing, setEditing] = useState<number | null>(null);
  const [photoError, setPhotoError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const assets = plan ? plan.assetIds.map(id => post.assets.find(asset => asset.id === id)) : [];
  const count = template?.slides.length ?? design?.assetIds.length ?? 0;
  const drawn = count > 0 && assets.length === count && assets.every(Boolean);
  const nameOf = (index: number) => (template ? ARCHETYPE[template.slides[index].archetype] : "");
  const photos = post.assets.filter(asset => asset.kind === "photo" && !asset.meta.hidden);
  const render = (input: RenderRequest) => update.run(() => api.render(post.id, input));
  const locked = update.busy || rendering;
  const waiting = gapsIn(post.finalText ?? "").length > 0;

  async function addPhoto(file: File | undefined) {
    setPhotoError("");
    if (!file) return;
    if (!PHOTO_TYPES.split(",").includes(file.type)) return setPhotoError(`${file.name} isn't a picture Kely can use. Add a PNG, JPEG or WebP file up to 10 MB.`);
    await update.run(() => api.uploadPostImage(post.id, file));
    if (photoInput.current) photoInput.current.value = "";
  }

  return (
    <section className="s-stack s-sticky" style={{ gap: 14 }} aria-labelledby="slides-title">
      <div className="s-label-row">
        <h2 id="slides-title" className="ui-label">{count ? `Slides · ${count}` : "Slides"}{post.withPictures ? " · with pictures" : ""}</h2>
      </div>
      {rendering && (
        <WaitPanel title={drawn ? "Kely is redrawing the slides" : "Kely is drawing the slides"} usually={post.progress?.counts.reuse ? "usually under a minute" : "usually 1–2 min"}
          slow={{ after: 20, text: "this can take a minute or two" }}
          since={startedAtOf(post.progress)} stages={stagesFor("render", post.progress, brand.name)}
          leave={drawn ? "The slides you see stay until the new ones are drawn. The text unlocks again then." : "The text unlocks again when the slides are drawn."} />
      )}
      {failed && <InlineError title="The slides didn't finish.">{errorDetail(post.error)} Your text is safe and you can copy it now. <button type="button" className="k-link" disabled={locked} onClick={() => void render({})}>Draw the slides again</button></InlineError>}
      {(!plan || (design && count === 0)) && !rendering && !failed && (
        <div className="s-stack">
          <KelySays small>The slides aren&apos;t drawn yet. I&apos;ll design them from your text, in {post.withPictures ? "your brand's colours, with pictures from your site" : "your brand's colours, without pictures"}.</KelySays>
          {waiting ? <p className="k-help">First fill in or leave out the gaps in the text, then save it.</p> : <div><Button variant="dark" busy={locked} busyLabel="Starting…" onClick={() => void render({})}>Draw the slides</Button></div>}
        </div>
      )}
      {plan?.problem && drawn && !rendering && <InlineError title="The slides didn't change.">{plan.problem.message}{design?.todo && <> <button type="button" className="k-link" disabled={locked} onClick={() => void render({})}>Finish the new ones</button></>}</InlineError>}
      {plan && count > 0 && (drawn || rendering) && (
        <div className={`k-slides-grid${count === 1 ? " is-single" : ""}`} aria-busy={rendering || undefined}>
          {Array.from({ length: count }, (_, index) => {
            const asset = assets[index];
            const issue = plan.checks?.[index]?.find(check => check.severity === "error") ?? plan.checks?.[index]?.find(check => check.severity === "warning");
            return (
              <figure key={index} className="k-slide-figure">
                {asset
                  ? <div className={`k-slide-frame${issue?.severity === "error" && !rendering ? " has-issue" : ""}${stale || rendering || plan.stale ? " is-stale" : ""}`}><img src={asset.url} alt={`Slide ${index + 1} of ${count}${template ? `: ${nameOf(index)}` : ""}`} width={1080} height={1350} /></div>
                  : <div className="k-slide-frame is-rendering" aria-hidden="true"><span className="k-skel" style={{ width: "50%" }} /><span className="k-skel" style={{ height: 30 }} /><span className="k-skel" style={{ width: "35%" }} /></div>}
                <figcaption className="k-slide-cap">{index + 1}{template ? ` · ${nameOf(index)}` : ""}{rendering ? (asset ? " · redrawing…" : " · drawing…") : issue?.severity === "error" ? ` · ${issue.message}` : ""}</figcaption>
              </figure>
            );
          })}
        </div>
      )}
      {stale && drawn && <KelySays small>You changed the text. {redesigns > 0 ? "Save it and I'll redraw the slides to match." : "Save it; the slides stay as they are, because this post has used its redesigns."}</KelySays>}
      {plan && drawn && !rendering && (
        <details className="s-details s-sheet" style={{ padding: "14px 20px" }}>
          <summary className="s-label-row ui-label">Slide options</summary>
          <div className="s-stack" style={{ gap: 18, paddingTop: 12 }}>
            {template && <Segmented label="Look" value={template.look} disabled={locked} options={LOOKS} onChange={look => { if (look !== template.look) void render({ look }); }} />}
            <div className="k-field">
              <span className="k-label">Text on one slide</span>
              {editing === null
                ? <div className="s-row">{(template?.slides ?? design?.texts ?? []).map((_, index) => <Button key={index} variant="quiet" size="tiny" disabled={locked} onClick={() => setEditing(index)}>Slide {index + 1}</Button>)}</div>
                : template
                  ? <SlotEditor key={`${editing}-${plan.assetIds[editing]}`} slide={template.slides[editing]} disabled={locked} onCancel={() => setEditing(null)}
                    onSave={slots => { const index = editing; setEditing(null); void render({ slides: template.slides.map((spec, at) => (at === index ? { ...spec, slots } : spec)) }); }} />
                  : <TextsEditor key={`${editing}-${plan.assetIds[editing]}`} texts={design?.texts[editing] ?? []} disabled={locked} onCancel={() => setEditing(null)}
                    onSave={texts => { const index = editing; setEditing(null); void render({ texts: design!.texts.map((slide, at) => (at === index ? texts : slide)) }); }} />}
            </div>
            {post.withPictures && (
              <div className="k-field">
                <span className="k-label">Your own pictures for this post</span>
                {photos.length > 0 && (
                  <ul className="s-images" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                    {photos.map(photo => (
                      <li key={photo.id}><figure className="s-img-figure"><div className="s-img"><img src={photo.url} alt={photo.meta.label ?? "Your picture"} /></div>
                        <figcaption>{photo.meta.label} <button type="button" className="k-link" disabled={locked} onClick={() => void update.run(() => api.hidePostImage(post.id, photo.id))}>Don&apos;t use</button></figcaption></figure></li>
                    ))}
                  </ul>
                )}
                <div><Button variant="quiet" size="small" disabled={locked} onClick={() => photoInput.current?.click()}>Add a photo or screenshot</Button></div>
                <input ref={photoInput} type="file" hidden accept={PHOTO_TYPES} onChange={event => void addPhoto(event.target.files?.[0])} />
                {photoError && <p className="k-field-error" role="alert">{photoError}</p>}
                {photos.length > 0 && <span className="k-help">Plan the slides again to place a new picture.</span>}
              </div>
            )}
            <div className="k-field">
              <span className="k-label">Plan again</span>
              <span className="k-help">Kely designs new slides from your text. Your hand edits on slides are replaced. {redesigns} of {MAX_SLIDE_REDESIGNS} left for this post.</span>
              <div><Button size="small" disabled={locked || waiting || redesigns === 0} onClick={() => void render({ replan: true })}>Plan the slides again</Button></div>
            </div>
          </div>
        </details>
      )}
    </section>
  );
}

/** Text on the left, slides on the right; download waits until gaps are filled and the slides match the text. */
export function Edit({ post, brand, update, onBack, onExport }: { post: PostVM; brand: BrandForPost; update: PostUpdate; onBack: () => void; onExport: () => void }) {
  const saved = post.finalText ?? "";
  const [text, setText] = useState(saved);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const clearToast = useCallback(() => setToast(""), []);
  const lastSaved = useRef(saved);
  useEffect(() => {
    if (saved !== lastSaved.current) { lastSaved.current = saved; setText(saved); }
  }, [saved]);
  const chosen = post.variants.find(variant => variant.id === post.chosenVariantId);
  const dirty = text !== saved;
  const gaps = gapsIn(text);
  const rendering = post.status === "rendering";
  const redraws = gaps.length === 0 && (!post.slides || post.slideChanges.redesigns > 0);
  const ready = post.status === "ready" && !dirty && gaps.length === 0;
  const editable = ["text_final", "ready"].includes(post.status) || (post.status === "failed" && post.error?.step === "render");

  async function save() {
    if (!text.trim()) return setError("The post needs some text.");
    setError("");
    await update.run(() => api.updateText(post.id, text.trim(), redraws));
  }

  const barText = rendering ? (post.slides?.assetIds.length ? "Redrawing the slides to match your text…" : "Drawing the slides…") : gaps.length ? `Fill in or leave out the ${gaps.length === 1 ? "one gap" : `${gaps.length} gaps`}, ${post.slides ? "then download" : "then I'll draw the slides"}.` : dirty ? (redraws ? "Save your changes so the slides match the text." : "Save your changes, then download.") : post.status === "ready" ? `Ready for ${PLATFORMS[post.platform]}.` : "The slides need drawing before the download.";
  return (
    <>
      <div className="s-fold">
        <span>{chosen ? versionTitle(chosen, setLabels([...post.variants].sort((a, b) => a.position - b.position)).get(chosen.id) ?? "") : "Your post"}</span>
        <span className="s-fold-group">{post.variants.length > 1 && <small>Chosen from {post.variants.length}</small>}<button type="button" className="k-link" onClick={onBack}>Back to {post.variants.length > 1 ? "the versions" : "Kely's text"}</button></span>
      </div>
      <div className="s-split">
        <section className="s-stack" style={{ gap: 16 }} aria-labelledby="text-title">
          <div className="s-sheet s-stack" style={{ gap: 14, padding: 36 }}>
            <div className="s-label-row"><h2 id="text-title" className="caption muted">Your post · edit anything</h2><span className="ui-small faint tabular">{wordCount(text)} words · {text.length} characters</span></div>
            <label className="k-visually-hidden" htmlFor="post-text">Post text</label>
            <textarea id="post-text" className="s-editor" value={text} maxLength={10000} disabled={!editable} onChange={event => { setText(event.target.value); setError(""); }} />
            {gaps.map((gap, index) => (
              <GapField key={`${gap.token}-${index}`} index={index} ask={gap.ask} onFill={value => setText(current => fillGap(current, gap.token, value))} onLeave={() => setText(current => fillGap(current, gap.token, ""))} />
            ))}
            {error && <p className="k-field-error" role="alert">{error}</p>}
          </div>
          <div className="s-row" style={{ gap: 14 }}>
            <span className="ui-small muted" aria-live="polite">{dirty ? "Unsaved changes" : "Saved"}</span>
            {dirty && <Button variant="dark" size="small" busy={update.busy} busyLabel="Saving…" disabled={!editable} onClick={() => void save()}>{redraws ? "Save and redraw the slides" : "Save"}</Button>}
            {dirty && <Button variant="quiet" size="small" onClick={() => setText(saved)}>Undo changes</Button>}
            {dirty && post.slides && redraws && <span className="ui-small muted" style={{ flexBasis: "100%" }}>Saving keeps these slides on screen and designs new ones from the new text; slide text you changed by hand is replaced.</span>}
            {chosen && text !== chosen.text && <Button variant="quiet" size="small" onClick={() => setText(chosen.text)}>Back to Kely&apos;s version</Button>}
          </div>
        </section>
        <Slides post={post} brand={brand} update={update} stale={dirty} />
      </div>
      <div className="k-actionbar-dock">
        <div className="k-actionbar k-on-dark">
          <span className="k-actionbar-text" aria-live="polite">{barText}</span>
          <div className="k-actionbar-buttons">
            {post.status === "failed" && <Button variant="ghost-dark" icon="copy" onClick={() => void copyText(text).then(ok => setToast(ok ? "Caption copied." : "Copy didn't work here; select the text and copy it."))}>Copy caption</Button>}
            <Button variant="primary" disabled={!ready} onClick={onExport} icon="download">Download for {PLATFORMS[post.platform]}</Button>
          </div>
        </div>
      </div>
      <Toast message={toast} onDone={clearToast} />
    </>
  );
}
