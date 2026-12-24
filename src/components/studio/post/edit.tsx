"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { isDesign, PLATFORMS } from "../../../shared/studio";
import { api } from "../client";
import { startedAtOf, stagesFor } from "../progress";
import { Icon, PLATFORM_ICON } from "../icons";
import { Button, GrowingText, Problem, Steps, Toast, WaitActions } from "../ui";
import { errorDetail, fillGap, gapsIn, showsPictures, type BrandForPost, type PostVM } from "../view";
import { copyText, downloadsFor } from "./export";
import type { Frame, PostUpdate } from "./post-screen";
import { ChangeSentence, SlideEditor, type SlideDrafts, type SlideTarget } from "./slides";
import { Byline } from "./variants";

/** What the owner typed and has not saved, kept while other stages of the post are open. `text` belongs to the saved text it was typed over. */
export type Unsaved = { text?: { over: string; typed: string }; slides: SlideDrafts };

/** One gap in the text: the owner types the detail, or leaves it out. */
function GapField({ ask, onFill, onLeave, index }: { ask: string; onFill: (value: string) => void; onLeave: () => void; index: number }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const id = `gap-${index}`;
  const fill = () => (value.trim() ? onFill(value) : setError("Type the detail, or leave it out."));
  return (
    <div className="k-field k-fill">
      <label className="k-label" htmlFor={id}>Only you know this: {ask.replace(/\?*$/u, "")}?</label>
      <input className="k-input" id={id} value={value} maxLength={300} onChange={event => { setValue(event.target.value); setError(""); }}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); fill(); } }} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
      {error && <Problem small id={`${id}-error`}>{error}</Problem>}
      <div className="k-row"><Button variant="plain" small icon="check" onClick={fill}>Put it in</Button><Button variant="link" onClick={onLeave}>Leave it out</Button></div>
    </div>
  );
}

/**
 * The finished post in blocks: the slides with a sentence that changes one, what to take away, and the text, which can be
 * typed over. Opening a slide replaces the page with its editor. Download waits until gaps are filled and the slides match the text.
 */
export function Result({ post, brand, update, frame, onVersions, unsaved }: { unsaved: RefObject<Unsaved>; post: PostVM; brand: BrandForPost; update: PostUpdate; frame: Frame; onVersions: () => void }) {
  const saved = post.finalText ?? "";
  const [text, setText] = useState(() => (unsaved.current.text?.over === saved ? unsaved.current.text.typed : saved));
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [target, setTarget] = useState<SlideTarget>("0");
  const clearToast = useCallback(() => setToast(""), []);
  const lastSaved = useRef(saved);
  useEffect(() => {
    if (saved !== lastSaved.current) { lastSaved.current = saved; setText(saved); }
  }, [saved]);
  useEffect(() => { unsaved.current.text = { over: saved, typed: text }; }, [unsaved, saved, text]);
  const editing = open !== null;
  useEffect(() => { window.scrollTo(0, 0); }, [editing]);

  const plan = post.slides;
  const slides = (plan?.assetIds ?? []).map(id => post.assets.find(asset => asset.id === id)?.url ?? null);
  const count = slides.length;
  // Fewer slides may be drawn than when the slide was picked.
  const aimed: SlideTarget = target !== "all" && Number(target) >= count ? "0" : target;
  const drawn = count > 0 && slides.every(Boolean);
  const rendering = post.status === "rendering";
  const failed = post.status === "failed" && post.error?.step === "render";
  const locked = update.busy || rendering;
  const dirty = text !== saved;
  const gaps = gapsIn(text);
  const redraws = gaps.length === 0 && (!plan || post.slideChanges.redesigns > 0);
  const ready = post.status === "ready" && drawn && !dirty && gaps.length === 0;
  const editable = !locked && (["text_final", "ready"].includes(post.status) || failed);
  const chosen = post.variants.find(variant => variant.id === post.chosenVariantId);
  const { main, more, how } = downloadsFor(post, count);
  const flagged = plan?.checks?.flatMap((checks, index) => checks.filter(check => check.severity === "error").map(check => `Slide ${index + 1}: ${check.message}`)) ?? [];
  const draw = () => void update.run(() => api.render(post.id, {}));

  async function save() {
    if (!text.trim()) return setError("The post needs some text.");
    setError("");
    await update.run(() => api.updateText(post.id, text.trim(), redraws));
  }

  const wait = rendering && (
    <div className="k-stack">
      <Steps stages={stagesFor("render", post.progress, brand.name)} />
      <WaitActions since={startedAtOf(post.progress)} usually={post.progress?.counts.reuse ? "usually under a minute" : "usually 1 to 2 minutes"} slow={{ after: 20, text: "this can take a minute or two" }} />
    </div>
  );
  const trouble = (
    <>
      {failed && <Problem small>The slides didn&apos;t finish. {errorDetail(post.error)} Your text is safe. <button type="button" className="k-link is-inline" disabled={locked} onClick={draw}>Draw the slides again</button></Problem>}
      {plan?.problem && drawn && !rendering && <Problem small>The slides didn&apos;t change. {plan.problem.message}{isDesign(plan) && plan.todo && <> <button type="button" className="k-link is-inline" disabled={locked} onClick={draw}>Finish the new ones</button></>}</Problem>}
      {!rendering && flagged.length > 0 && <Problem small live={false}>Look at the slides before you post. {flagged.slice(0, 3).join(" ")}</Problem>}
    </>
  );

  if (open !== null && drawn) {
    return frame(<SlideEditor post={post} update={update} slides={slides} index={Math.min(open, count - 1)} onIndex={setOpen} onClose={() => setOpen(null)} drafts={unsaved.current.slides} locked={locked} wait={wait} trouble={trouble} />);
  }

  const copy = () => void copyText(text).then(ok => setToast(ok ? "Text copied." : "Copy didn't work here. Select the text and copy it."));
  const toDo = gaps.length ? "Fill in the marked words first." : dirty ? "Save the text first, so the slides match it." : rendering ? "The slides are being drawn." : "";
  return frame(
    <>
      <div className="k-res">
        <section className="k-res-slides" aria-label="Slides" aria-busy={rendering || undefined}>
          {trouble}
          {(wait || !drawn) && (
            <div className="k-box is-low">
              {!drawn && !failed && <h2>{rendering ? "Drawing the slides from your text and brand" : gaps.length || dirty ? "Finish the text, and Kely draws the slides from it" : "The slides aren't drawn yet"}</h2>}
              {wait}
              {!drawn && !failed && !rendering && !gaps.length && !dirty && <div><Button icon="slides" busy={update.busy} busyLabel="Starting…" onClick={draw}>Draw the slides</Button></div>}
            </div>
          )}
          {drawn ? (
            <div className="k-car" data-count={count}>
              {slides.map((url, index) => (
                <button key={index} type="button" className={`k-slide${dirty || rendering || plan?.stale ? " is-old" : ""}`} aria-label={`Change slide ${index + 1} of ${count}`} onClick={() => setOpen(index)}>
                  <img src={url ?? ""} alt="" width={1080} height={1350} />
                  <i aria-hidden="true"><Icon name="pen" size={18} /></i>
                </button>
              ))}
            </div>
          ) : <div className="k-car is-empty" data-count="3" aria-hidden="true">{[0, 1, 2].map(index => <span key={index} className="k-slide"><Icon name="slides" size={30} /></span>)}</div>}
          {drawn && showsPictures(plan) && <p className="k-small">Check that each photo shows who and what the slide says. Kely can&apos;t recognise people, animals or places by name.</p>}
        </section>
        <section className="k-box is-low k-take" aria-label="Take the post">
          <h2><Icon name={PLATFORM_ICON[post.platform]} size={24} />{ready ? `Ready for ${PLATFORMS[post.platform]}` : `For ${PLATFORMS[post.platform]}`}</h2>
          <div className="k-tools">
            {ready ? <a className="k-btn" href={main.href} download><Icon name="download" />{main.label}</a> : <Button icon="download" disabled>{main.label}</Button>}
            <Button variant="plain" icon="copy" onClick={copy}>Copy text</Button>
          </div>
          {toDo && <p className="k-small">{toDo}</p>}
          {ready && (
            <>
              <p className="k-small">{how}</p>
              <details className="k-more">
                <summary>Other formats<Icon name="down" size={18} /></summary>
                <div className="k-more-body k-files">{more.map(item => <a key={item.href} className="k-chip" href={item.href} download><Icon name="download" size={18} />{item.label}</a>)}</div>
              </details>
            </>
          )}
        </section>
        <section className="k-card k-res-text" aria-label="Text">
          <Byline brand={brand} platform={post.platform} />
          <label className="k-visually-hidden" htmlFor="post-text">Post text, type over it to change it</label>
          <GrowingText id="post-text" className="k-editor" value={text} maxLength={10000} disabled={!editable} onChange={event => { setText(event.target.value); setError(""); }} />
          {error && <Problem small>{error}</Problem>}
          {editable && gaps.map((gap, index) => (
            <GapField key={`${gap.token}-${index}`} index={index} ask={gap.ask} onFill={value => setText(current => fillGap(current, gap.token, value))} onLeave={() => setText(current => fillGap(current, gap.token, ""))} />
          ))}
          <div className="k-card-end">
            {dirty ? (
              <>
                <Button small icon="check" busy={update.busy} busyLabel="Saving…" disabled={!editable} onClick={() => void save()}>{!redraws ? "Save the text" : plan ? "Save and redraw the slides" : "Save and draw the slides"}</Button>
                <Button variant="link" icon="undo" disabled={!editable} onClick={() => setText(saved)}>Undo my changes</Button>
                {plan && <p className="k-small">{redraws ? "New slides are designed from the new text; words you changed on slides by hand are replaced." : gaps.length ? "The slides stay as they are until the gaps are filled." : "The slides stay as they are: this post has used its redesigns."}</p>}
              </>
            ) : (
              <>
                <Button variant="link" icon="text" disabled={locked} onClick={onVersions}>{post.variants.length > 1 ? "Other versions" : "Another version"}</Button>
                {editable && chosen && text !== chosen.text && <Button variant="link" icon="undo" onClick={() => setText(chosen.text)}>Back to the text Kely wrote</Button>}
              </>
            )}
          </div>
        </section>
        {drawn && !dirty && isDesign(plan) && (
          <section className="k-box is-low k-res-change" aria-label="Change a slide">
            <ChangeSentence post={post} update={update} count={count} target={aimed} onTarget={setTarget} disabled={locked || post.status !== "ready"} />
          </section>
        )}
      </div>
      <Toast message={toast} onDone={clearToast} />
    </>,
  );
}
