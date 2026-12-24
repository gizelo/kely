"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_VERSIONS } from "../../../shared/studio";
import { api } from "../client";
import { startedAtOf, stagesFor } from "../progress";
import { Button, Checkbox, InlineError, Note, WaitPanel } from "../ui";
import { angleLabel, answeredCount, type BrandForPost, errorDetail, firstSentences, gapsIn, paragraphs, sourcesOf, type PostVM, type VariantVM } from "../view";
import type { PostUpdate } from "./post-screen";

export type { BrandForPost };

/** One quiet line on what the post was written from, with a way back to change an answer. */
function WrittenFrom({ post, brand, onChange }: { post: PostVM; brand: BrandForPost; onChange?: () => void }) {
  const answers = answeredCount(post);
  const page = brand.facts.find(fact => fact.source !== "user")?.url;
  const from = [answers ? `your ${answers === 1 ? "answer" : `${answers} answers`}` : null, page ? new URL(page).hostname.replace(/^www\./u, "") : null].filter(Boolean).join(" and ");
  return (
    <div className="k-from">
      {from && <span>Written from {from}.</span>}
      {onChange && <button type="button" className="k-link" onClick={onChange}>Change an answer</button>}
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

function OpenVariant({ variant, post, brand }: { variant: VariantVM; post: PostVM; brand: BrandForPost }) {
  const sources = sourcesOf(variant, post, brand.facts);
  const cut = variant.spans.filter(span => span.applied);
  return (
    <article className="k-variant" aria-label={`Version ${variant.position + 1}`}>
      <div className="k-variant-text"><PostText text={variant.text} /></div>
      <aside className="k-variant-side" aria-label="About this version">
        {variant.angle.reader && <div className="k-about"><b>Who it&apos;s for</b><p>{variant.angle.reader}</p></div>}
        <div className="k-about"><b>What it says</b><p>{variant.angle.idea}</p></div>
        {variant.draft.length_note && <Note>{variant.draft.length_note}</Note>}
        {sources.length > 0 && (
          <details className="k-note">
            <summary><span className="k-link">Where the facts come from</span></summary>
            <div className="s-stack" style={{ gap: 10, marginTop: 10 }}>
              {sources.map(source => (
                <div key={source.ref} className="k-source">
                  <b>{source.href ? <a className="k-link" href={source.href} target="_blank" rel="noreferrer noopener">{source.title}</a> : source.title}</b>
                  <q>{firstSentences(source.quote, 220)}</q>
                </div>
              ))}
            </div>
          </details>
        )}
        {cut.length > 0 && (
          <details className="k-note">
            <summary><span className="k-link">Kely fixed {cut.length} phrase{cut.length === 1 ? "" : "s"}</span></summary>
            <ul className="k-diff">{cut.map(span => <li key={span.id}><s>{span.text}</s>{span.replacement ? <> → {span.replacement}</> : " (removed)"}</li>)}</ul>
          </details>
        )}
      </aside>
    </article>
  );
}

export function WritingWait({ post, brand }: { post: PostVM; brand: BrandForPost }) {
  return (
    <>
      <WaitPanel title="Kely is writing your post" usually="usually under a minute" since={startedAtOf(post.progress)} stages={stagesFor("generate", post.progress, brand.name)}
        leave="You can close the tab. The tab title changes when the post is ready, and your browser can tell you too." />
      <div className="k-variant" aria-hidden="true">
        <div className="k-variant-text">{[70, 96, 88, 92, 54].map(width => <span key={width} className="k-skel" style={{ width: `${width}%` }} />)}</div>
        <div className="k-variant-side"><span className="k-skel" style={{ width: "45%" }} /><span className="k-skel" /><span className="k-skel" style={{ width: "70%" }} /></div>
      </div>
    </>
  );
}

/** The post Kely wrote, open in full, a switch between versions once there are several, and one action: use it. */
export function Variants({ post, brand, update, onRevise, onBack, openAt, onOpen }: { post: PostVM; brand: BrandForPost; update: PostUpdate; onRevise: () => void; onBack?: () => void; openAt: number | null; onOpen: (position: number) => void }) {
  const variants = [...post.variants].sort((a, b) => a.position - b.position);
  const [withPictures, setWithPictures] = useState(post.withPictures);
  const [starting, setStarting] = useState(false);
  const newest = variants.at(-1)?.position ?? 0;
  const seen = useRef(newest);
  useEffect(() => {
    if (newest > seen.current) onOpen(newest);
    seen.current = newest;
  }, [newest, onOpen]);

  // Kept by position, so a version written again stays open in its place.
  const selected = variants.find(variant => variant.position === openAt) ?? variants.find(variant => variant.id === post.chosenVariantId) ?? variants[0];
  if (!selected) return null;
  const writing = post.status === "generating";
  const chosenBefore = post.chosenVariantId;
  const keepsSlides = chosenBefore === selected.id && Boolean(post.slides);
  const setNote = variants.every(variant => variant.draft.set_note) ? selected.draft.set_note : undefined;
  const canAskMore = Boolean(chosenBefore) || variants.length < MAX_VERSIONS;

  function use() {
    if (keepsSlides) return onBack?.();
    if (chosenBefore && chosenBefore !== selected.id && !window.confirm("Use this version instead? Your edits to the current text and its slides are replaced by this version.")) return;
    setStarting(true);
    void update.run(async () => {
      const chosen = await api.choose(post.id, selected.id, withPictures);
      // Slides are drawn once, from text the owner has completed.
      return gapsIn(selected.text).length ? chosen : api.render(post.id, {});
    }).then(ok => { setStarting(false); if (ok) onBack?.(); });
  }

  function more() {
    if (!chosenBefore) return void update.run(() => api.anotherVersion(post.id));
    if (!window.confirm("Write the post again? The version you chose and your edits to its text are replaced. What you have now stays stored.")) return;
    void update.run(() => api.generate(post.id)).then(ok => { if (ok) onBack?.(); });
  }

  return (
    <>
      <WrittenFrom post={post} brand={brand} onChange={writing ? undefined : onRevise} />
      {post.error?.step === "generate" && post.status === "variants_ready" && <InlineError title="Writing that version didn't work.">{errorDetail(post.error)} The versions you have are as they were.</InlineError>}
      <div className="k-versions">
        {(variants.length > 1 || writing) && (
          <div className="k-versions" role="group" aria-label="Versions">
            {variants.map(variant => <button key={variant.id} type="button" className="k-version" aria-pressed={variant.id === selected.id} onClick={() => onOpen(variant.position)}>Version {variant.position + 1}</button>)}
          </div>
        )}
        {writing
          ? <span className="k-version is-writing" role="status"><span className="k-spin" aria-hidden="true" />Writing another version, under a minute</span>
          : canAskMore && <button type="button" className="k-version is-add" disabled={update.busy} onClick={more}>{chosenBefore ? "Write it again" : "Another version"}</button>}
      </div>
      {setNote && <Note>{setNote}</Note>}
      <OpenVariant variant={selected} post={post} brand={brand} />
      <div className="k-actionbar-dock">
        <div className="k-actionbar k-on-dark">
          <span className="s-stack" style={{ gap: 0 }}>
            <Checkbox checked={withPictures} disabled={keepsSlides || update.busy} onChange={setWithPictures}>With pictures from your site</Checkbox>
            {keepsSlides && <span className="ui-small" style={{ color: "var(--kely-muted)" }}>Set when the slides were drawn; plan them again to change it.</span>}
            {writing && <span className="ui-small" style={{ color: "var(--kely-muted)" }}>You can use a post as soon as the new version is written.</span>}
          </span>
          <div className="k-actionbar-buttons">
            {onBack && chosenBefore && <Button variant="ghost-dark" disabled={update.busy} onClick={onBack}>Back to editing</Button>}
            <Button variant="primary" disabled={writing || update.busy} busy={starting} busyLabel="Starting the slides…" onClick={use}>{keepsSlides ? "Keep this post" : "Use this post"}</Button>
          </div>
        </div>
      </div>
    </>
  );
}
