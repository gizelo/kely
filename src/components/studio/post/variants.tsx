"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { MAX_VERSIONS, PLATFORMS, type PostResponse, type VersionWish } from "../../../shared/studio";
import { api } from "../client";
import { startedAtOf, stagesFor } from "../progress";
import { Icon, PLATFORM_ICON } from "../icons";
import { BrandMark, Button, Problem, Segmented, Steps, Switch, Wait } from "../ui";
import { errorDetail, firstSentences, gapsIn, paragraphs, sourcesOf, type BrandForPost, type BrandRef, type PostVM, type VariantVM } from "../view";
import type { Frame, PostUpdate } from "./post-screen";

/** Post text with each [NEEDS: …] shown as a gap the owner fills later. */
function PostText({ text }: { text: string }) {
  return (
    <div className="k-text has-first">
      {paragraphs(text).map((paragraph, index) => (
        <p key={index}>{paragraph.split(/(\[NEEDS:[^\]]*\])/u).map((part, at) => (at % 2 === 1 ? <span key={at} className="k-gap">{part.replace(/^\[NEEDS:\s*/u, "").replace(/\]$/u, "")}?</span> : <Fragment key={at}>{part}</Fragment>))}</p>
      ))}
    </div>
  );
}

export function Byline({ brand, platform }: { brand: BrandRef; platform: PostVM["platform"] }) {
  return <div className="k-byline"><BrandMark brand={brand} size={44} /><b>{brand.name}</b><span><Icon name={PLATFORM_ICON[platform]} /><span className="k-visually-hidden">{PLATFORMS[platform]}</span></span></div>;
}

function About({ variant, post, brand }: { variant: VariantVM; post: PostVM; brand: BrandForPost }) {
  const sources = sourcesOf(variant, post, brand.facts);
  const fixed = variant.spans.filter(span => span.applied);
  return (
    <div className="k-about">
      {variant.angle.reader && <div><h3><Icon name="people" size={20} />Who it&apos;s for</h3><p>{variant.angle.reader}</p></div>}
      <div><h3><Icon name="bulb" size={20} />What it says</h3><p>{variant.angle.idea}</p></div>
      {variant.draft.length_note && <p>{variant.draft.length_note}</p>}
      {sources.length > 0 && (
        <div>
          <h3><Icon name="text" size={20} />Where the facts come from</h3>
          <ul className="k-sources">
            {sources.map(source => (
              <li key={source.ref}>
                <Icon name={source.href ? "globe" : "answer"} size={18} />
                <p><b>{source.href ? <a href={source.href} target="_blank" rel="noreferrer noopener">{source.title}</a> : source.title}</b>{firstSentences(source.quote, 220)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {fixed.length > 0 && (
        <details className="k-more">
          <summary>{fixed.length === 1 ? "One phrase was fixed" : `${fixed.length} phrases were fixed`}<Icon name="down" size={18} /></summary>
          <ul className="k-more-body k-small">{fixed.map(span => <li key={span.id}><s>{span.text}</s> {span.replacement || "(removed)"}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

const TextArt = ({ brand, platform }: { brand: BrandRef; platform: PostVM["platform"] }) => (
  <div className="k-card"><Byline brand={brand} platform={platform} /><div className="k-bones"><i className="is-title" style={{ width: "80%" }} /><i /><i style={{ width: "92%" }} /><i style={{ width: "64%" }} /><i /><i style={{ width: "38%" }} /></div></div>
);

export function WritingWait({ post, brand, frame }: { post: PostVM; brand: BrandForPost; frame: Frame }) {
  return frame(<Wait title="Writing your post" stages={stagesFor("generate", post.progress, brand.name)} since={startedAtOf(post.progress)} usually="usually under a minute" art={<TextArt brand={brand} platform={post.platform} />} />);
}

/** Generating replaces the versions, the chosen text and its slides, so it starts only while nothing has been written; otherwise the stored post is shown. */
async function writeOnce(postId: string) {
  const waiting = ({ post }: PostResponse) => post.status === "questions_ready" || (post.status === "failed" && post.error?.step === "generate");
  const stored = await api.getPost(postId);
  if (!waiting(stored)) return stored;
  try {
    return await api.generate(postId);
  } catch (failure) {
    const now = await api.getPost(postId);
    if (waiting(now)) throw failure;
    return now;
  }
}

/** Kely had nothing to ask, so the writing starts by itself, once; after a failure the owner starts it. */
export function WriteNow({ post, brand, update, frame }: { post: PostVM; brand: BrandForPost; update: PostUpdate; frame: Frame }) {
  const started = useRef(false);
  const [stopped, setStopped] = useState(post.status === "failed");
  const { run } = update;
  useEffect(() => {
    if (started.current || post.status !== "questions_ready") return;
    started.current = true;
    void run(() => writeOnce(post.id)).then(ok => { if (!ok) setStopped(true); });
  }, [post.id, post.status, run]);
  if (!stopped && post.status !== "failed") return <WritingWait post={post} brand={brand} frame={frame} />;
  return frame(
    <section className="k-box" aria-label="Your idea">
      <p className="k-h is-m">{post.idea}</p>
      <Problem>Writing stopped. {errorDetail(post.error)} Your idea is saved.</Problem>
      <div className="k-go"><Button icon="pen" busy={update.busy} busyLabel="Starting…" onClick={() => void run(() => writeOnce(post.id))}>Write the post</Button></div>
    </section>,
  );
}

const WISHES: { value: VersionWish | "other"; label: string }[] = [
  { value: "shorter", label: "Shorter" }, { value: "longer", label: "Longer" }, { value: "more_personal", label: "More personal" }, { value: "more_direct", label: "More direct" }, { value: "other", label: "Told another way" },
];

/** Every version open in full side by side; taking one starts its slides. */
export function Variants({ pictures, onPictures, post, brand, update, frame, onRevise, onBack }: { pictures: boolean; onPictures: (on: boolean) => void; post: PostVM; brand: BrandForPost; update: PostUpdate; frame: Frame; onRevise?: () => void; onBack?: () => void }) {
  const variants = [...post.variants].sort((a, b) => a.position - b.position);
  const [wish, setWish] = useState<VersionWish | "other">("shorter");
  const [taking, setTaking] = useState("");
  const writing = post.status === "generating";
  const chosen = post.chosenVariantId;
  const only = variants.length === 1;
  const gaps = variants.some(variant => gapsIn(variant.text).length);

  function take(variant: VariantVM) {
    if (chosen === variant.id && post.slides) return onBack?.();
    if (chosen && chosen !== variant.id && !window.confirm("Take this version instead? Your edits to the current text and its slides are replaced by this version.")) return;
    setTaking(variant.id);
    void update.run(async () => {
      const next = await api.choose(post.id, variant.id, pictures);
      // Slides are drawn once, from text the owner has completed.
      return gapsIn(variant.text).length ? next : api.render(post.id, {});
    }).then(ok => { setTaking(""); if (ok) onBack?.(); });
  }

  function more() {
    if (!chosen) return void update.run(() => api.anotherVersion(post.id, wish === "other" ? {} : { wish }));
    if (!window.confirm("Write the post again? The version you chose and your edits to its text are replaced. What you have now stays stored.")) return;
    void update.run(() => api.generate(post.id)).then(ok => { if (ok) onBack?.(); });
  }

  return frame(
    <>
      <div className={`k-two${only ? " is-one" : ""}`}>
        {variants.map(variant => (
          <article key={variant.id} className="k-card" aria-label={`Version ${variant.position + 1}`}>
            <Byline brand={brand} platform={post.platform} />
            <PostText text={variant.text} />
            {!only && <details className="k-more"><summary>Where it comes from<Icon name="down" size={18} /></summary><div className="k-more-body"><About variant={variant} post={post} brand={brand} /></div></details>}
            <div className="k-card-end">
              <Button icon="check" disabled={writing || update.busy} busy={taking === variant.id} busyLabel="Starting the slides…" onClick={() => take(variant)}>{chosen === variant.id ? "Keep this one" : only ? "Use this post" : "Take this one"}</Button>
              {only && !writing && <p className="k-small">{gaps ? "You fill in the marked words next, then Kely draws the slides." : "Next, Kely draws the slides."}</p>}
            </div>
          </article>
        ))}
        {only && <aside aria-label="About this version"><About variant={variants[0]} post={post} brand={brand} /></aside>}
      </div>
      <section className="k-box is-low" aria-label="Another version">
        {post.error?.step === "generate" && post.status === "variants_ready" && <Problem small>Writing that version didn&apos;t work. {errorDetail(post.error)} The versions you have are as they were.</Problem>}
        {writing ? (
          <><h2>I&apos;m writing another version. The ones above stay as they are.</h2><Steps stages={stagesFor("generate", post.progress, brand.name)} /></>
        ) : (
          <>
            <h2>{chosen ? "Write the post again" : variants.length >= MAX_VERSIONS ? `That's all ${MAX_VERSIONS} versions` : "Write another version"}</h2>
            <div className="k-tools">
              {!chosen && variants.length < MAX_VERSIONS && <Segmented quiet label="How the next version differs" value={wish} options={WISHES} disabled={update.busy} onChange={setWish} />}
              {(chosen || variants.length < MAX_VERSIONS) && <Button variant="plain" small icon="pen" disabled={update.busy} onClick={more}>{chosen ? "Write it again from the same answers" : "Write it"}</Button>}
              {onRevise && <Button variant="link" icon="answer" disabled={update.busy} onClick={onRevise}>Change an answer</Button>}
              {(!post.slides || variants.some(variant => variant.id !== chosen)) && <Switch icon="picture" on={pictures} disabled={update.busy} onChange={onPictures}>Pictures on slides</Switch>}
              {onBack && chosen && <Button variant="link" icon="back" disabled={update.busy} onClick={onBack}>Back to the post</Button>}
            </div>
          </>
        )}
      </section>
    </>,
  );
}
