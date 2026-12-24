"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isDesign } from "../../../shared/studio";
import { api } from "../client";
import { startedAtOf, stagesFor } from "../progress";
import { Button, GrowingText, Problem, Steps, Toast, WaitActions } from "../ui";
import { errorDetail, fillGap, gapsIn, type BrandForPost, type PostVM } from "../view";
import { copyText, downloadsFor } from "./export";
import type { Frame, PostUpdate } from "./post-screen";
import { ChangeSentence, SlideEditor, type SlideDrafts, type SlideTarget } from "./slides";

/** One gap in the text: the owner types the detail, or leaves it out. */
function GapField({ ask, onFill, onLeave, index }: { ask: string; onFill: (value: string) => void; onLeave: () => void; index: number }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const id = `gap-${index}`;
  const fill = () => (value.trim() ? onFill(value) : setError("Type the detail, or leave it out."));
  return (
    <div className="k-field">
      <label className="k-label" htmlFor={id}>Only you know this: {ask.replace(/\?*$/u, "")}?</label>
      <input className="k-input" id={id} value={value} maxLength={300} onChange={event => { setValue(event.target.value); setError(""); }}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); fill(); } }} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
      {error && <Problem small id={`${id}-error`}>{error}</Problem>}
      <div className="k-row"><Button variant="plain" small onClick={fill}>Put it in</Button><Button variant="link" onClick={onLeave}>Leave it out</Button></div>
    </div>
  );
}

/**
 * The finished post: slides beside the text, which can be typed over, and a sentence that changes a slide. Opening a
 * slide replaces the page with its editor. Download waits until gaps are filled and the slides match the text.
 */
export function Result({ post, brand, update, frame, onVersions }: { post: PostVM; brand: BrandForPost; update: PostUpdate; frame: Frame; onVersions: () => void }) {
  const saved = post.finalText ?? "";
  const [text, setText] = useState(saved);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [target, setTarget] = useState<SlideTarget>("0");
  const clearToast = useCallback(() => setToast(""), []);
  const slideDrafts = useRef<SlideDrafts>({});
  const lastSaved = useRef(saved);
  useEffect(() => {
    if (saved !== lastSaved.current) { lastSaved.current = saved; setText(saved); }
  }, [saved]);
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

  const download = ready
    ? <a className="k-btn is-small" href={main.href} download>{main.label}</a>
    : <Button small disabled>{main.label}</Button>;
  const wait = rendering && (
    <>
      <Steps stages={stagesFor("render", post.progress, brand.name)} />
      <WaitActions since={startedAtOf(post.progress)} usually={post.progress?.counts.reuse ? "usually under a minute" : "usually 1 to 2 minutes"} slow={{ after: 20, text: "this can take a minute or two" }} />
    </>
  );
  const trouble = (
    <>
      {failed && <Problem small>The slides didn&apos;t finish. {errorDetail(post.error)} Your text is safe. <button type="button" className="k-link is-inline" disabled={locked} onClick={draw}>Draw the slides again</button></Problem>}
      {plan?.problem && drawn && !rendering && <Problem small>The slides didn&apos;t change. {plan.problem.message}{isDesign(plan) && plan.todo && <> <button type="button" className="k-link is-inline" disabled={locked} onClick={draw}>Finish the new ones</button></>}</Problem>}
      {!rendering && flagged.length > 0 && <Problem small live={false}>Look at the slides before you post. {flagged.slice(0, 3).join(" ")}</Problem>}
    </>
  );

  if (open !== null && drawn) {
    return frame(
      <><Button variant="link" onClick={() => setOpen(null)}>Back to the post</Button>{download}</>,
      <SlideEditor post={post} update={update} slides={slides} index={Math.min(open, count - 1)} onIndex={setOpen} drafts={slideDrafts} locked={locked} wait={wait} trouble={trouble} />,
    );
  }

  const aside = (
    <>
      <Button variant="link" disabled={locked} onClick={onVersions}>{post.variants.length > 1 ? "Other versions" : "Another version"}</Button>
      <Button variant="link" onClick={() => void copyText(text).then(ok => setToast(ok ? "Text copied." : "Copy didn't work here. Select the text and copy it."))}>Copy text</Button>
      {download}
    </>
  );
  return frame(aside, (
    <main id="main" className="k-flow" tabIndex={-1}>
      <div className="k-res">
        <section className="k-stack" aria-label="Slides" aria-busy={rendering || undefined}>
          {trouble}
          {!drawn && !failed && <p className="k-h is-s">{rendering ? "I'm drawing the slides from your text and brand." : gaps.length || dirty ? "Finish the text, and I'll draw the slides from it." : "The slides aren't drawn yet."}</p>}
          {wait}
          {!drawn && !failed && !rendering && !gaps.length && !dirty && <div><Button busy={update.busy} busyLabel="Starting…" onClick={draw}>Draw the slides</Button></div>}
          {drawn && (
            <div className="k-car" data-count={count}>
              {slides.map((url, index) => (
                <button key={index} type="button" className={`k-slide${dirty || rendering || plan?.stale ? " is-old" : ""}`} aria-label={`Change slide ${index + 1} of ${count}`} onClick={() => setOpen(index)}>
                  <img src={url ?? ""} alt="" width={1080} height={1350} />
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="k-stack" aria-label="Text">
          <label className="k-visually-hidden" htmlFor="post-text">Post text, type over it to change it</label>
          <GrowingText id="post-text" className="k-editor" value={text} maxLength={10000} disabled={!editable} onChange={event => { setText(event.target.value); setError(""); }} />
          {error && <Problem small>{error}</Problem>}
          {editable && gaps.map((gap, index) => (
            <GapField key={`${gap.token}-${index}`} index={index} ask={gap.ask} onFill={value => setText(current => fillGap(current, gap.token, value))} onLeave={() => setText(current => fillGap(current, gap.token, ""))} />
          ))}
          {dirty && (
            <>
              <div className="k-row">
                <Button small busy={update.busy} busyLabel="Saving…" disabled={!editable} onClick={() => void save()}>{!redraws ? "Save the text" : plan ? "Save and redraw the slides" : "Save and draw the slides"}</Button>
                <Button variant="link" disabled={!editable} onClick={() => setText(saved)}>Undo my changes</Button>
              </div>
              {plan && <p className="k-small">{redraws ? "New slides are designed from the new text; words you changed on slides by hand are replaced." : gaps.length ? "The slides stay as they are until the gaps are filled." : "The slides stay as they are: this post has used its redesigns."}</p>}
            </>
          )}
          {editable && !dirty && chosen && text !== chosen.text && <div><Button variant="link" onClick={() => setText(chosen.text)}>Go back to the text Kely wrote</Button></div>}
          {ready && (
            <details className="k-more is-small">
              <summary>How to post it, and other formats</summary>
              <div className="k-more-body"><p>{how}</p><div className="k-row">{more.map(item => <a key={item.href} href={item.href} download>{item.label}</a>)}</div></div>
            </details>
          )}
        </section>
      </div>
      {drawn && !dirty && isDesign(plan) && (
        <section className="k-fix is-tinted" aria-label="Change a slide">
          <ChangeSentence post={post} update={update} count={count} target={aimed} onTarget={setTarget} disabled={locked || post.status !== "ready"} />
        </section>
      )}
      <Toast message={toast} onDone={clearToast} />
    </main>
  ));
}
