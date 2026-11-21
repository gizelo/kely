"use client";

import { useRef, useState } from "react";
import type { ImageTreatment, PostResponse, PostView } from "../../../shared/studio";
import { StudioRequestError } from "../api";
import styles from "./visual.module.css";

const MAX_BYTES = 10 * 1024 * 1024;

async function send(postId: string, init: RequestInit): Promise<PostResponse> {
  const response = await fetch(`/api/studio/posts/${postId}/assets`, { credentials: "same-origin", cache: "no-store", ...init });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new StudioRequestError(response.status, value?.error?.code ?? "upload_failed", value?.error?.message ?? "The image could not be saved.");
  return value as PostResponse;
}

/** Photos and screenshots added to this one post; the slide planner offers them before the brand's images. */
export function PostImages({ post, disabled, update }: { post: PostView; disabled: boolean; update: (work: () => Promise<PostResponse>) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState("");
  const [treatment, setTreatment] = useState<ImageTreatment>("photo");
  const [problem, setProblem] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const images = post.assets.filter(asset => (asset.kind === "photo" || asset.kind === "illustration") && !asset.meta.hidden);

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    setProblem("");
    if (!file) return setProblem("Choose an image first.");
    if (file.size > MAX_BYTES) return setProblem(`${file.name} is larger than 10 MB.`);
    if (label.trim().length < 2) return setProblem("Say in a few words what it shows.");
    const form = new FormData();
    form.set("file", file);
    form.set("label", label.trim());
    form.set("treatment", treatment);
    await update(() => send(post.id, { method: "POST", body: form }));
    setFile(null);
    setLabel("");
    setTreatment("photo");
    if (input.current) input.current.value = "";
  }

  const hide = (assetId: string) => update(() => send(post.id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assetId, hidden: true }) }));

  return (
    <div>
      <div className={styles.label}>Images for this post</div>
      <p className="studio-muted" style={{ margin: "0 0 8px" }}>
        Photos and screenshots added here come first when Kely plans the slides. {images.length > 0 && "Plan the slides again to place a new one."}
      </p>
      {images.length > 0 && (
        <ul className={styles.postImages}>
          {images.map(asset => (
            <li key={asset.id}>
              <img src={asset.url} alt="" />
              <span>
                {asset.meta.label}
                <small className="studio-muted">{asset.kind === "illustration" ? "Illustration" : asset.meta.treatment === "screenshot" ? "Screenshot" : "Photo"}</small>
              </span>
              <button type="button" className={styles.linkButton} disabled={disabled} onClick={() => void hide(asset.id)}>Don’t use</button>
            </li>
          ))}
        </ul>
      )}
      <form className={styles.edit} onSubmit={event => void upload(event)} aria-label="Add an image to this post">
        <label className={styles.field}>
          Image (PNG, JPEG or WebP, up to 10 MB)
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={event => setFile(event.target.files?.[0] ?? null)} />
        </label>
        <label className={styles.field}>
          What it shows
          <input value={label} maxLength={120} placeholder="e.g. The card in the Girex app" onChange={event => setLabel(event.target.value)} />
        </label>
        <fieldset className={styles.looks} style={{ gap: 12 }}>
          <legend>Kind</legend>
          {(["photo", "screenshot"] as const).map(value => (
            <label key={value} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}>
              <input type="radio" name="treatment" value={value} checked={treatment === value} onChange={() => setTreatment(value)} />
              {value === "photo" ? "Photo (fills the frame)" : "Screenshot (shown whole in a window)"}
            </label>
          ))}
        </fieldset>
        {problem && <p className="studio-alert" role="alert" style={{ margin: 0 }}>{problem}</p>}
        <div><button type="submit" className="button secondary" disabled={disabled || !file}>Add image</button></div>
      </form>
    </div>
  );
}
