"use client";

import { useRef, useState } from "react";
import type { PostResponse, PostView } from "../../../shared/studio";
import { StudioRequestError } from "../api";
import styles from "./visual.module.css";

const MAX_BYTES = 10 * 1024 * 1024;

async function send(postId: string, init: RequestInit): Promise<PostResponse> {
  const response = await fetch(`/api/studio/posts/${postId}/assets`, { credentials: "same-origin", cache: "no-store", ...init });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new StudioRequestError(response.status, value?.error?.code ?? "upload_failed", value?.error?.message ?? "The image could not be saved.");
  return value as PostResponse;
}

/** Optional: Kely picks and makes pictures itself; an owner's own photo is described by Kely and placed first on the next plan. */
export function PostImages({ post, disabled, update }: { post: PostView; disabled: boolean; update: (work: () => Promise<PostResponse>) => Promise<void> }) {
  const [problem, setProblem] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const images = post.assets.filter(asset => asset.kind === "photo" && !asset.meta.hidden);

  async function upload(file: File | undefined) {
    setProblem("");
    if (!file) return;
    if (file.size > MAX_BYTES) return setProblem(`${file.name} is larger than 10 MB.`);
    const form = new FormData();
    form.set("file", file);
    await update(() => send(post.id, { method: "POST", body: form }));
    if (input.current) input.current.value = "";
  }

  const hide = (assetId: string) => update(() => send(post.id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assetId, hidden: true }) }));

  return (
    <div>
      {images.length > 0 && (
        <ul className={styles.postImages}>
          {images.map(asset => (
            <li key={asset.id}>
              <img src={asset.url} alt="" />
              <span>{asset.meta.label}</span>
              <button type="button" className={styles.linkButton} disabled={disabled} onClick={() => void hide(asset.id)}>Don’t use</button>
            </li>
          ))}
        </ul>
      )}
      <label className={styles.linkButton} style={{ cursor: disabled ? "default" : "pointer" }}>
        Add your own photo
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} style={{ display: "none" }} onChange={event => void upload(event.target.files?.[0])} />
      </label>
      {images.length > 0 && <p className="studio-muted" style={{ margin: "6px 0 0", fontSize: 13 }}>Plan the slides again to place a new photo.</p>}
      {problem && <p className="studio-alert" role="alert" style={{ margin: "6px 0 0" }}>{problem}</p>}
    </div>
  );
}
