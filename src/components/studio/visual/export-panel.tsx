"use client";

import { studioApi } from "../api";
import type { PostPanelProps } from "../types";
import styles from "./visual.module.css";

/** Downloads of the last render. Every link serves stored files; none of them calls a model. */
export function ExportPanel({ post }: PostPanelProps) {
  if (post.status !== "ready" || !post.slides?.assetIds.length) return null;
  const count = post.slides.assetIds.length;
  const errors = post.slides.checks?.flat().filter(check => check.severity === "error").length ?? 0;
  return (
    <section className="studio-card" aria-labelledby="export-title">
      <h2 id="export-title">Export</h2>
      <p className="studio-muted">
        {post.platform === "linkedin" && count > 1 ? "For a LinkedIn document post, upload the PDF. " : ""}
        {post.platform === "instagram" && count > 1 ? "For an Instagram carousel, upload the PNGs in order. " : ""}
        Paste the caption as the post text.
        {errors > 0 ? ` ${errors} check${errors > 1 ? "s" : ""} still flag a problem on the slides.` : ""}
      </p>
      <div className={styles.downloads}>
        <a className="button primary" href={studioApi.exportUrl(post.id, "zip")} download>{count > 1 ? "All slides" : "Slide"} and caption (ZIP)</a>
        <a className="button secondary" href={studioApi.exportUrl(post.id, "pdf")} download>PDF document</a>
        <a className="button secondary" href={studioApi.exportUrl(post.id, "caption")} download>Caption (TXT)</a>
      </div>
      <div className={styles.downloads} aria-label="Single slides as PNG">
        {post.slides.assetIds.map((id, index) => <a key={id} className="button secondary" href={studioApi.exportUrl(post.id, "png", index)} download>PNG {count > 1 ? index + 1 : ""}</a>)}
      </div>
    </section>
  );
}
