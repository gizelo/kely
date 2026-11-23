"use client";

import { useState } from "react";
import { api } from "../client";
import { startedAtOf, stagesFor } from "../progress";
import { Button, Checkbox, KelySays, Note, WaitPanel } from "../ui";
import { angleLabel, answerText, type BrandForPost, errorDetail, firstSentences, gapsIn, paragraphs, sourcesOf, useLabel, wordCount, type PostVM, type VariantVM } from "../view";

export type { BrandForPost };
import type { PostUpdate } from "./post-screen";


/** The owner's three answers as quiet chips, with a way back to change one. */
export function AnswersFold({ post, onChange }: { post: PostVM; onChange?: () => void }) {
  const answers = post.questions.map(question => answerText(post, question.id)).filter(Boolean);
  return (
    <div className="s-fold">
      <span>You answered {answers.length} question{answers.length === 1 ? "" : "s"}</span>
      <span className="s-fold-group">
        <span className="s-chips">{answers.map((answer, index) => <span key={index} className="s-chip-quiet" title={answer}>{firstSentences(answer, 40)}</span>)}</span>
        {onChange && <button type="button" className="k-link" onClick={onChange}>Change an answer</button>}
      </span>
    </div>
  );
}

/** Two versions built the same way are told apart: the second story becomes "Another story". */
export function setLabels(variants: VariantVM[]): Map<string, string> {
  const seen = new Set<string>();
  return new Map(variants.map(variant => {
    const label = angleLabel(variant);
    const repeated = seen.has(label);
    seen.add(label);
    return [variant.id, repeated ? `Another ${label.replace(/^The /u, "").toLowerCase()}` : label];
  }));
}

const fromLabel = (title: string) => (title.startsWith("Your answer") ? `From ${title.toLowerCase()}` : title.startsWith("From") ? "From your site" : "From what you told Kely");

function Pitch({ variant, index, label, post, brand, selected, onSelect }: { variant: VariantVM; index: number; label: string; post: PostVM; brand: BrandForPost; selected: boolean; onSelect: () => void }) {
  const gaps = gapsIn(variant.text).length;
  const source = sourcesOf(variant, post, brand.facts)[0];
  return (
    <label className={`k-pitch${selected ? " is-selected" : ""}`}>
      <span className="k-pitch-top"><span>{index + 1} · {label}</span><input type="radio" name="variant" checked={selected} onChange={onSelect} /></span>
      <span className="k-pitch-title">{variant.angle.idea}</span>
      <span className="k-pitch-hook">&ldquo;{firstSentences(variant.text.replace(/\[NEEDS:[^\]]*\]/gu, "…"), 110)}&rdquo;</span>
      <span className="k-pitch-meta">{source ? `${fromLabel(source.title)} · ` : ""}{wordCount(variant.text)} words{gaps ? <> · <span className="k-gap-tag">{gaps} detail{gaps === 1 ? "" : "s"} to add</span></> : null}</span>
    </label>
  );
}

/** Post text with each [NEEDS: …] shown as a gap the owner fills later. */
export function PostText({ text }: { text: string }) {
  return (
    <>
      {paragraphs(text).map((paragraph, index) => (
        <p key={index}>{paragraph.split(/(\[NEEDS:[^\]]*\])/u).map((part, at) => (at % 2 === 1 ? <span key={at} className="k-gap">{part.replace(/^\[NEEDS:\s*/u, "").replace(/\]$/u, "")}?</span> : part))}</p>
      ))}
    </>
  );
}

function OpenVariant({ variant, label, post, brand, onRewrite, busy }: { variant: VariantVM; label: string; post: PostVM; brand: BrandForPost; onRewrite?: () => void; busy?: boolean }) {
  const sources = sourcesOf(variant, post, brand.facts);
  const cut = variant.spans.filter(span => span.applied);
  return (
    <article className="k-variant" aria-labelledby={`open-${variant.id}`}>
      <div className="k-variant-text">
        <div className="s-label-row">
          <span className="caption muted" id={`open-${variant.id}`}>Version {variant.position + 1} · {label}</span>
          {onRewrite && <Button variant="quiet" size="small" icon="refresh" disabled={busy} onClick={onRewrite}>Write this one again</Button>}
        </div>
        <PostText text={variant.text} />
      </div>
      <aside className="k-variant-side" aria-label="Where this comes from">
        {sources.map((source, index) => (
          <div key={source.ref} className="k-source">
            <b>{index === 0 ? "Built on · " : ""}{source.href ? <a className="k-link" href={source.href} target="_blank" rel="noreferrer noopener">{source.title}</a> : source.title}</b>
            <q>{firstSentences(source.quote, 220)}</q>
          </div>
        ))}
        {variant.draft.length_note && <Note>{variant.draft.length_note}</Note>}
        {cut.length > 0 && (
          <details className="k-note">
            <summary style={{ cursor: "pointer" }}>Kely cut {cut.length} stock phrase{cut.length === 1 ? "" : "s"}. <span className="k-link">See what changed</span></summary>
            <ul className="k-diff">{cut.map(span => <li key={span.id}><s>{span.text}</s>{span.replacement ? <> → {span.replacement}</> : " (removed)"}</li>)}</ul>
          </details>
        )}
      </aside>
    </article>
  );
}

export function WritingWait({ post, brand }: { post: PostVM; brand: BrandForPost }) {
  const variants = [...post.variants].sort((a, b) => a.position - b.position);
  const rewriting = post.progress?.rewriting ? variants.find(variant => variant.id === post.progress?.rewriting) ?? null : null;
  const labels = setLabels(variants);
  return (
    <>
      <AnswersFold post={post} />
      <WaitPanel title={rewriting ? `Kely is writing version ${rewriting.position + 1} again` : "Kely is writing three versions"} usually={rewriting ? "usually under a minute" : "usually 2–3 min"}
        since={startedAtOf(post.progress)} stages={stagesFor("generate", post.progress, brand.name)}
        leave={rewriting ? "The other two versions stay as they are. You can close the tab meanwhile." : "You can close the tab. The tab title changes when the three posts are ready, and your browser can tell you too."} />
      <div className="k-pitches" aria-hidden="true">
        {(rewriting ? variants : [null, null, null]).map((variant, index) => (variant && variant.id !== rewriting?.id
          ? <div key={variant.id} className="k-pitch is-static"><span className="k-pitch-top"><span>{index + 1} · {labels.get(variant.id)}</span></span><span className="k-pitch-title">{variant.angle.idea}</span></div>
          : (
            <div key={variant?.id ?? index} className="k-pitch is-static">
              <span className="k-skel" style={{ width: "45%" }} /><span className="k-skel" style={{ height: 22 }} /><span className="k-skel" style={{ width: `${80 - index * 8}%` }} /><span className="k-skel" style={{ width: `${60 - index * 5}%` }} />
            </div>
          )))}
      </div>
      <p className="ui-small muted">{rewriting ? "The new version takes the same place when it's ready." : "The three versions appear here when they're ready."}</p>
    </>
  );
}

/** Three short pitches, the selected one open in full, and one action: use it. */
export function Variants({ post, brand, update, onRevise, onBack, openAt, onOpen }: { post: PostVM; brand: BrandForPost; update: PostUpdate; onRevise: () => void; onBack?: () => void; openAt?: number | null; onOpen?: (position: number) => void }) {
  const variants = [...post.variants].sort((a, b) => a.position - b.position);
  // Kept by position, so a version written again stays open in its place.
  const [selectedAt, setSelectedAtState] = useState(openAt ?? variants.find(variant => variant.id === post.chosenVariantId)?.position ?? variants[0]?.position ?? 0);
  const setSelectedAt = (position: number) => { setSelectedAtState(position); onOpen?.(position); };
  const [withPictures, setWithPictures] = useState(post.withPictures);
  const selected = variants.find(variant => variant.position === selectedAt) ?? variants[0];
  if (!selected) return null;
  const labels = setLabels(variants);
  const chosenBefore = post.chosenVariantId;
  const keepsSlides = chosenBefore === selected.id && Boolean(post.slides);
  const setNote = variants[0]?.draft.set_note;

  function use() {
    if (keepsSlides) return onBack?.();
    if (chosenBefore && chosenBefore !== selected.id && !window.confirm("Use this version instead? Your edits to the current text and its slides are replaced by this version.")) return;
    void update.run(async () => {
      await api.choose(post.id, selected.id, withPictures);
      return api.render(post.id, {});
    }).then(ok => { if (ok) onBack?.(); });
  }

  function more() {
    if (chosenBefore && !window.confirm("Write three new versions? The version you chose and your edits to its text are replaced. The current three stay stored.")) return;
    void update.run(() => api.generate(post.id)).then(ok => { if (ok) onBack?.(); });
  }

  return (
    <>
      <AnswersFold post={post} onChange={onRevise} />
      {post.error?.step === "generate" && post.status === "variants_ready" && <div className="k-inline-error" role="alert"><span><b>Writing that version again didn&apos;t work.</b> {errorDetail(post.error)} The three versions are as they were.</span></div>}
      <KelySays sub={setNote ?? undefined}>
        {variants.length === 3 ? "Three ways to tell it. Each rests on a different part of what you told me. The one you pick is open below." : `${variants.length === 1 ? "One way" : `${variants.length} ways`} to tell it. The one you pick is open below.`}
      </KelySays>
      <div className="k-pitches" role="radiogroup" aria-label="Versions">
        {variants.map((variant, index) => <Pitch key={variant.id} variant={variant} index={index} label={labels.get(variant.id) ?? angleLabel(variant)} post={post} brand={brand} selected={variant.id === selected.id} onSelect={() => setSelectedAt(variant.position)} />)}
      </div>
      <OpenVariant variant={selected} label={labels.get(selected.id) ?? angleLabel(selected)} post={post} brand={brand} busy={update.busy}
        onRewrite={chosenBefore ? undefined : () => void update.run(() => api.rewriteVariant(post.id, selected.id))} />
      <div className="only-phone"><Button variant="quiet" disabled={update.busy} onClick={more}>Show me three more</Button></div>
      <div className="k-actionbar-dock">
        <div className="k-actionbar k-on-dark">
          <span className="s-stack" style={{ gap: 0 }}>
            <Checkbox checked={withPictures} disabled={keepsSlides || update.busy} onChange={setWithPictures}>With pictures from your site</Checkbox>
            {keepsSlides && <span className="ui-small" style={{ color: "var(--kely-muted)" }}>Set when the slides were drawn; plan them again to change it.</span>}
          </span>
          <div className="k-actionbar-buttons">
            {onBack && chosenBefore && <Button variant="ghost-dark" disabled={update.busy} onClick={onBack}>Back to editing</Button>}
            <Button variant="ghost-dark" className="no-phone" disabled={update.busy} onClick={more}>Show me three more</Button>
            <Button variant="primary" busy={update.busy} busyLabel="Starting the slides…" onClick={use}>{keepsSlides ? "Keep this one" : labels.get(selected.id)?.startsWith("Another") ? "Use this one" : useLabel(selected)}</Button>
          </div>
        </div>
      </div>
    </>
  );
}
