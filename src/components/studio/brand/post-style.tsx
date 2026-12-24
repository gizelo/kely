"use client";

import { useEffect, useRef, useState } from "react";
import type { IllustrationStyle, LookId, PostStyle } from "../../../shared/studio";
import { api, messageOf, PHOTO_TYPES, UPLOAD_LIMIT_BYTES, type ReferencesView } from "../client";
import { Button, IconButton, Problem } from "../ui";

const MAX_POSTS = 6;
const LOOK_NAMES: Record<LookId, string> = { editorial: "Editorial", index: "Index", block: "Block" };
const MADE_OF: Record<PostStyle["traits"]["made_of"], string> = { photos: "photo-led", illustration: "illustration-led", type_only: "type only", mixed: "photos and illustrations mixed" };
const BACKGROUND: Record<PostStyle["traits"]["background"], string> = { light: "light backgrounds", dark: "dark backgrounds", colour_fields: "colour fields" };
const WEIGHT: Record<PostStyle["traits"]["type_weight"], string> = { light: "light type", regular: "regular type", heavy: "bold type" };
const SHAPES: Record<PostStyle["traits"]["shapes"], string> = { rounded: "rounded shapes", sharp: "sharp shapes", mixed: "" };
const PICTURES: Record<IllustrationStyle, string> = {
  editorial_still: "quiet still-life pictures", swiss_geometric: "geometric pictures", bold_shapes: "bold flat illustrations", line_art: "line drawings",
  soft_3d: "soft 3D pictures", hand_drawn: "hand-drawn pictures", collage: "collage pictures", gradient_abstract: "abstract gradient pictures",
};

/** One plain line from what Kely read, in the words the brand page uses. */
function postStyleLine(style: PostStyle, currentLook: LookId): string {
  const { traits, decisions } = style;
  const seen = [MADE_OF[traits.made_of], traits.type_weight === "heavy" && traits.background === "colour_fields" ? "bold type on colour fields" : `${WEIGHT[traits.type_weight]}, ${BACKGROUND[traits.background]}`, SHAPES[traits.shapes]].filter(Boolean).join(", ");
  const use = decisions.lookApplied
    ? `New slides use the ${LOOK_NAMES[decisions.look]} look and ${PICTURES[decisions.illustration]}.`
    : `You chose the ${LOOK_NAMES[currentLook]} look, so Kely kept it; pictures follow your posts: ${PICTURES[decisions.illustration]}.`;
  return `Your posts: ${seen}. ${use}${decisions.colorsApplied ? " Colours taken from your posts, because your site gave none." : ""}`;
}

type Phase = { kind: "idle" } | { kind: "uploading"; at: number; of: number } | { kind: "reading" } | { kind: "failed" };

/**
 * The owner's published posts, read for their style. Uploads and "Don't use" settle first, then one read runs for the
 * whole batch; the brand's look comes back changed through `onBrandChanged`.
 */
export function PublishedPosts({ brandId, look, onBrandChanged }: { brandId: string; look: LookId; onBrandChanged: () => void }) {
  const [view, setView] = useState<ReferencesView | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [error, setError] = useState("");
  const [readOnce, setReadOnce] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    api.listReferences(brandId).then(next => { if (live) setView(next); }).catch(failure => { if (live) setError(messageOf(failure)); });
    return () => { live = false; };
  }, [brandId]);

  const references = (view?.references ?? []).filter(asset => asset.meta.role !== "page");
  const usable = references.filter(asset => !asset.meta.hidden);
  const full = usable.length >= MAX_POSTS;
  const busy = phase.kind === "uploading" || phase.kind === "reading";

  async function read() {
    setPhase({ kind: "reading" });
    setError("");
    try {
      setView(await api.readPostStyle(brandId));
      setReadOnce(true);
      setPhase({ kind: "idle" });
      onBrandChanged();
    } catch {
      setPhase({ kind: "failed" });
    }
  }

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    const list = Array.from(files).slice(0, Math.max(0, MAX_POSTS - usable.length));
    const problems: string[] = [];
    let added = 0;
    for (const [index, file] of list.entries()) {
      setPhase({ kind: "uploading", at: index + 1, of: list.length });
      if (!PHOTO_TYPES.split(",").includes(file.type)) { problems.push(`${file.name} isn't a picture Kely can use. Add PNG, JPEG or WebP files up to 10 MB.`); continue; }
      if (file.size > UPLOAD_LIMIT_BYTES) { problems.push(`${file.name} is larger than 10 MB.`); continue; }
      try {
        setView(await api.uploadReference(brandId, file));
        added++;
      } catch (failure) {
        problems.push(messageOf(failure));
      }
    }
    if (files.length > list.length) problems.push("Kely reads up to six of your posts. Remove one to add another.");
    if (input.current) input.current.value = "";
    setError(problems.join(" "));
    if (added) await read();
    else setPhase({ kind: "idle" });
  }

  async function toggle(assetId: string, hidden: boolean) {
    setError("");
    try {
      await api.updateAsset(assetId, { hidden });
      await read();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  const status = phase.kind === "uploading" ? `Uploading ${phase.at} of ${phase.of}…` : phase.kind === "reading" ? "Reading your posts…" : "";
  return (
    <section className="k-sec" aria-labelledby="posts-style-title">
      <h2 id="posts-style-title">Your published posts</h2>
      <p>Up to 6 posts you have already published, as screenshots or exported slides. New slides continue their style; the posts themselves are never put on slides.</p>
      <ul className="k-images is-tall">
        {references.map(asset => (
          <li key={asset.id} className={asset.meta.hidden ? "is-off" : undefined}>
            <figure>
              <img src={asset.url} alt={asset.meta.hidden ? "A published post, not used" : "A published post"} loading="lazy" />
              <IconButton icon={asset.meta.hidden ? "eyeOff" : "eye"} label={asset.meta.hidden ? "Use this post again" : "Don't use this post"} disabled={busy || (Boolean(asset.meta.hidden) && full)} onClick={() => void toggle(asset.id, !asset.meta.hidden)} />
            </figure>
          </li>
        ))}
        {!full && <li className="is-add"><Button variant="plain" small icon="plus" className="k-add" busy={busy} busyLabel={status} onClick={() => input.current?.click()}>Add posts</Button></li>}
      </ul>
      {phase.kind === "idle" && view?.postStyle && !view.stale && <p aria-live="polite">{postStyleLine(view.postStyle, look)}</p>}
      {phase.kind === "idle" && readOnce && !view?.postStyle && usable.length > 0 && <p aria-live="polite">These don&apos;t look like social media posts, so Kely kept the look from your site.</p>}
      {phase.kind === "failed" && <Problem small>Kely could not read your posts this time. Your brand is unchanged. <button type="button" className="k-link is-inline" onClick={() => void read()}>Try again</button></Problem>}
      {error && <Problem small>{error}</Problem>}
      <div className="k-row">
        <input ref={input} type="file" hidden multiple accept={PHOTO_TYPES} onChange={event => void add(event.target.files)} />
        {phase.kind === "idle" && view?.stale && usable.length > 0 && <Button variant="plain" small icon="again" onClick={() => void read()}>Read your posts again</Button>}
        {full && <span className="k-small">Switch one off to add another.</span>}
        {status && <span className="k-visually-hidden" aria-live="polite">{status}</span>}
      </div>
    </section>
  );
}
