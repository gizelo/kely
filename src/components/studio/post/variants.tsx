"use client";

import { Fragment, useState } from "react";
import { MAX_VERSIONS, type VersionWish } from "../../../shared/studio";
import { api } from "../client";
import { startedAtOf, stagesFor } from "../progress";
import { Button, Pick, Problem, Steps, WaitActions } from "../ui";
import { errorDetail, firstSentences, gapsIn, paragraphs, sourcesOf, type BrandForPost, type PostVM, type VariantVM } from "../view";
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

function About({ variant, post, brand }: { variant: VariantVM; post: PostVM; brand: BrandForPost }) {
  const sources = sourcesOf(variant, post, brand.facts);
  const fixed = variant.spans.filter(span => span.applied);
  return (
    <>
      {variant.angle.reader && <div><h2>Who it&apos;s for</h2><p>{variant.angle.reader}</p></div>}
      <div><h2>What it says</h2><p>{variant.angle.idea}</p></div>
      {variant.draft.length_note && <p>{variant.draft.length_note}</p>}
      {sources.length > 0 && (
        <div>
          <h2>Where the facts come from</h2>
          {sources.map(source => (
            <p key={source.ref} className="k-quote" style={{ paddingTop: 8 }}>
              <b>{source.href ? <a href={source.href} target="_blank" rel="noreferrer noopener">{source.title}</a> : source.title}</b>
              &ldquo;{firstSentences(source.quote, 220)}&rdquo;
            </p>
          ))}
        </div>
      )}
      {fixed.length > 0 && (
        <details className="k-more is-small">
          <summary>{fixed.length === 1 ? "One phrase was fixed" : `${fixed.length} phrases were fixed`}</summary>
          <ul className="k-more-body k-quote">{fixed.map(span => <li key={span.id}><s>{span.text}</s> {span.replacement || "(removed)"}</li>)}</ul>
        </details>
      )}
    </>
  );
}

export function WritingWait({ post, brand, frame }: { post: PostVM; brand: BrandForPost; frame: Frame }) {
  return frame(null, (
    <main id="main" className="k-main" tabIndex={-1}>
      <p className="k-h">I&apos;m writing the post and checking every claim against your answers and your site.</p>
      <Steps stages={stagesFor("generate", post.progress, brand.name)} />
      <WaitActions since={startedAtOf(post.progress)} usually="usually under a minute" />
    </main>
  ));
}

const WISHES: { value: VersionWish | "other"; label: string }[] = [
  { value: "shorter", label: "shorter" }, { value: "longer", label: "longer" }, { value: "more_personal", label: "more personal" }, { value: "more_direct", label: "more direct" }, { value: "other", label: "told another way" },
];

function readiness(variants: VariantVM[]) {
  if (variants.some(variant => gapsIn(variant.text).length)) return "The marked words are for you to fill in after you choose";
  return variants.length === 1 ? "Ready to use" : variants.length === 2 ? "Both are ready to use" : `All ${variants.length} are ready to use`;
}

/** Every version open in full side by side; taking one starts its slides. */
export function Variants({ post, brand, update, frame, onRevise, onBack }: { post: PostVM; brand: BrandForPost; update: PostUpdate; frame: Frame; onRevise: () => void; onBack?: () => void }) {
  const variants = [...post.variants].sort((a, b) => a.position - b.position);
  const [pictures, setPictures] = useState<"with" | "without">(post.withPictures ? "with" : "without");
  const [wish, setWish] = useState<VersionWish | "other">("shorter");
  const [taking, setTaking] = useState("");
  const writing = post.status === "generating";
  const chosen = post.chosenVariantId;
  const only = variants.length === 1;

  function take(variant: VariantVM) {
    if (chosen === variant.id && post.slides) return onBack?.();
    if (chosen && chosen !== variant.id && !window.confirm("Take this version instead? Your edits to the current text and its slides are replaced by this version.")) return;
    setTaking(variant.id);
    void update.run(async () => {
      const next = await api.choose(post.id, variant.id, pictures === "with");
      // Slides are drawn once, from text the owner has completed.
      return gapsIn(variant.text).length ? next : api.render(post.id, {});
    }).then(ok => { setTaking(""); if (ok) onBack?.(); });
  }

  function more() {
    if (!chosen) return void update.run(() => api.anotherVersion(post.id, wish === "other" ? {} : { wish }));
    if (!window.confirm("Write the post again? The version you chose and your edits to its text are replaced. What you have now stays stored.")) return;
    void update.run(() => api.generate(post.id)).then(ok => { if (ok) onBack?.(); });
  }

  const aside = (
    <>
      {!writing && <span>{readiness(variants)}</span>}
      {!writing && <Button variant="link" disabled={update.busy} onClick={onRevise}>Change an answer</Button>}
      {onBack && chosen && <Button variant="link" disabled={update.busy} onClick={onBack}>Back to the post</Button>}
    </>
  );
  return frame(aside, (
    <main id="main" className="k-flow" tabIndex={-1}>
      <div className="k-two">
        {variants.map(variant => (
          <article key={variant.id} aria-label={`Version ${variant.position + 1}`}>
            <PostText text={variant.text} />
            <div className="k-go" style={{ paddingTop: 28 }}>
              <Button disabled={writing || update.busy} busy={taking === variant.id} busyLabel="Starting the slides…" onClick={() => take(variant)}>{chosen === variant.id ? "Keep this one" : only ? "Use this post" : "Take this one"}</Button>
            </div>
            {!only && <details className="k-more is-small" style={{ paddingTop: 14 }}><summary>Where it comes from</summary><div className="k-more-body k-about"><About variant={variant} post={post} brand={brand} /></div></details>}
          </article>
        ))}
        {only && <aside className="k-about" aria-label="About this version"><About variant={variants[0]} post={post} brand={brand} /></aside>}
      </div>
      <section className="k-fix is-tinted" aria-label="Another version">
        {post.error?.step === "generate" && post.status === "variants_ready" && <Problem>Writing that version didn&apos;t work. {errorDetail(post.error)} The versions you have are as they were.</Problem>}
        {writing ? (
          <div>
            <p className="k-h">I&apos;m writing another version. The ones above stay as they are.</p>
            <Steps stages={stagesFor("generate", post.progress, brand.name)} />
          </div>
        ) : chosen ? (
          <><p className="k-h">Or have the post written again from the same answers.</p><Button disabled={update.busy} onClick={more}>Write it again</Button></>
        ) : variants.length >= MAX_VERSIONS ? (
          <p className="k-h">That&apos;s all {MAX_VERSIONS} versions. Take one, or change an answer.</p>
        ) : (
          <><p className="k-h">Or write another version that is <span className="k-nowrap"><Pick label="How the next version differs" value={wish} options={WISHES} onChange={setWish} />.</span></p><Button disabled={update.busy} onClick={more}>Write it</Button></>
        )}
        {!writing && (!post.slides || variants.some(variant => variant.id !== chosen)) && (
          <p style={{ flex: "1 1 100%" }}>The slides will be drawn <Pick label="Pictures on the slides" value={pictures} options={[{ value: "with", label: "with pictures from your site" }, { value: "without", label: "without pictures" }]} disabled={update.busy} onChange={setPictures} />.</p>
        )}
      </section>
    </main>
  ));
}
