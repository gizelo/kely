"use client";

import { useState } from "react";
import { brandStyle, type Brand, type PostResponse, type PostView, type Variant } from "../../../shared/studio";
import { studioApi, StudioRequestError } from "../api";
import type { PostPanelProps } from "../types";
import { placeholdersIn, TextWithNeeds } from "./needs";
import styles from "./post.module.css";

function Source({ variant, post, brand }: { variant: Variant; post: PostView; brand: Brand }) {
  const ref = variant.angle.ref_id;
  const number = Number(ref.slice(1));
  const label = ref.startsWith("I")
    ? `Your answer to question ${post.questions.findIndex(question => question.id === `Q${number}`) + 1 || number}`
    : `From ${brand.facts.find(fact => fact.id === ref)?.url ?? "your website"}`;
  return (
    <blockquote className={styles.source}>
      <strong>Built on: {label}</strong>
      <span className={styles.sourceQuote}>“{variant.angle.ref_quote}”</span>
    </blockquote>
  );
}

function Edits({ variant }: { variant: Variant }) {
  const applied = variant.spans.filter(span => span.applied);
  if (applied.length === 0) return null;
  return (
    <details className={styles.edits}>
      <summary>{applied.length === 1 ? "1 phrase was tightened by the editor" : `${applied.length} phrases were tightened by the editor`}</summary>
      <ul>
        {applied.map(span => <li key={span.id}><s>{span.text}</s>{span.replacement ? <> → {span.replacement}</> : " (removed)"}</li>)}
      </ul>
    </details>
  );
}

async function choose(postId: string, variantId: string, withPictures: boolean): Promise<PostResponse> {
  const response = await fetch(`/api/studio/posts/${postId}/choose`, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId, withPictures }) });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new StudioRequestError(response.status, value?.error?.code ?? "request_failed", value?.error?.message ?? "The choice could not be saved.");
  return value as PostResponse;
}

/** On by default: Kely then picks brand and site images and makes illustrations for the slides by itself. */
function PicturesToggle({ checked, disabled, onChange }: { checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  return (
    <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 14, fontWeight: 600 }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      With pictures
      <span className="studio-muted" style={{ fontWeight: 400 }}>· Kely chooses photos from your site or draws illustrations in your colours</span>
    </label>
  );
}

const LENGTH_NAMES: Record<string, string> = { short: "Short", medium: "Medium", long: "Long" };

function VariantCard({ variant, props, withPictures }: { variant: Variant; props: PostPanelProps; withPictures: boolean }) {
  const { post, brand, busy, update } = props;
  const chosen = variant.id === post.chosenVariantId;
  const gaps = placeholdersIn(variant.text).length;
  return (
    <article className={styles.variant} data-chosen={chosen} aria-labelledby={`variant-${variant.id}`}>
      <p className={styles.variantLabel} id={`variant-${variant.id}`}>Variant {variant.position + 1}{gaps ? ` · ${gaps} gap${gaps > 1 ? "s" : ""} to fill` : ""}</p>
      {variant.draft.length_note && <p className="studio-muted" style={{ margin: 0, fontSize: 13 }}>Shorter than your {LENGTH_NAMES[String(brandStyle(brand).length)] ?? "chosen"} length: {variant.draft.length_note}</p>}
      <p className={styles.angle}>{variant.angle.idea}</p>
      <Source variant={variant} post={post} brand={brand} />
      <TextWithNeeds text={variant.text} />
      <Edits variant={variant} />
      <div>
        <button className={chosen ? "button secondary" : "button primary"} disabled={busy || chosen} onClick={() => void update(() => choose(post.id, variant.id, withPictures))}>
          {chosen ? "Chosen" : post.chosenVariantId ? "Switch to this one" : "Choose this one"}
        </button>
      </div>
    </article>
  );
}

export function PostVariantsPanel(props: PostPanelProps) {
  const { post, busy, update } = props;
  const [withPictures, setWithPictures] = useState(post.withPictures);
  if (post.status === "generating") {
    return (
      <section className="studio-card" aria-labelledby="variants-title">
        <h2 id="variants-title">Variants</h2>
        <p role="status" className="studio-muted">Writing three variants from your answers. This takes two to three minutes; you can leave this page and come back.</p>
      </section>
    );
  }
  if (post.variants.length === 0) return null;

  const regenerate = (
    <button className="button secondary" disabled={busy} onClick={() => {
      if (post.chosenVariantId && !window.confirm("Write a new set? Your chosen variant and any edits to it will be set aside; the current set stays stored.")) return;
      void update(() => studioApi.generate(post.id));
    }}>Write a new set</button>
  );
  const cards = <div className={styles.variants}>{post.variants.map(variant => <VariantCard key={variant.id} variant={variant} props={props} withPictures={withPictures} />)}</div>;

  if (post.chosenVariantId) {
    const chosen = post.variants.find(variant => variant.id === post.chosenVariantId);
    const chosenId = post.chosenVariantId;
    return (
      <section className="studio-card" aria-label="Variants">
        {!post.slides && post.status !== "rendering" && (
          <div style={{ marginBottom: 12 }}>
            <PicturesToggle checked={post.withPictures} disabled={busy} onChange={value => { setWithPictures(value); void update(() => choose(post.id, chosenId, value)); }} />
          </div>
        )}
        <details>
          <summary className={styles.summary}>Variants <span>· you chose variant {(chosen?.position ?? 0) + 1}</span></summary>
          {cards}
          <div className="studio-actions">{regenerate}</div>
        </details>
      </section>
    );
  }

  return (
    <section className="studio-card" aria-labelledby="variants-title">
      <h2 id="variants-title">Pick the one closest to what you would post</h2>
      <p className="studio-muted">Each variant is built on a different part of your material. You can edit the one you pick. <mark className={styles.needs}>[NEEDS: …]</mark> marks a detail only you can fill in.</p>
      {post.variants[0]?.draft.set_note && <p role="note" className="studio-muted">{post.variants[0].draft.set_note}</p>}
      <p className="studio-muted">Written {brandStyle(props.brand).person === "founder" ? "as you, the founder" : `as ${props.brand.name}`}; <a href={`/studio/brand/${props.brand.id}`}>change how posts sound</a> on the brand page.</p>
      <div style={{ margin: "12px 0" }}><PicturesToggle checked={withPictures} disabled={busy} onChange={setWithPictures} /></div>
      {cards}
      <div className="studio-actions">
        <span className="studio-muted">None of them fits?</span>
        {regenerate}
      </div>
    </section>
  );
}
