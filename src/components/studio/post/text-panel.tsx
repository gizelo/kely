"use client";

import { useEffect, useRef, useState } from "react";
import { studioApi } from "../api";
import type { PostPanelProps } from "../types";
import { placeholdersIn } from "./needs";
import styles from "./post.module.css";

export function PostTextPanel({ post, busy, update }: PostPanelProps) {
  const [text, setText] = useState(post.finalText ?? "");
  const editor = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<"" | "copied" | "failed">("");
  useEffect(() => setText(post.finalText ?? ""), [post.finalText]);
  useEffect(() => setCopied(""), [text]);
  if (!post.chosenVariantId || post.finalText === null) return null;

  const editable = post.status === "text_final" || post.status === "ready";
  const dirty = text !== post.finalText;
  const gaps = placeholdersIn(text);
  const save = () => void update(() => studioApi.updateText(post.id, text));
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("copied");
    } catch {
      // Embedded or non-secure contexts can refuse the async clipboard; the selection fallback still works there.
      editor.current?.select();
      setCopied(document.execCommand("copy") ? "copied" : "failed");
    }
  }

  return (
    <section className="studio-card" aria-labelledby="text-title">
      <h2 id="text-title">Your post</h2>
      <p className="studio-muted">Edit it until it sounds like you, then copy it.{post.slides ? " Saving a change clears the slides made from the earlier text." : ""}</p>
      <textarea
        ref={editor}
        className={styles.editor}
        style={{ marginTop: 12 }}
        aria-labelledby="text-title"
        value={text}
        disabled={!editable}
        maxLength={10000}
        onChange={event => setText(event.target.value)}
      />
      {gaps.length > 0 && (
        <div className={styles.gaps} role="note">
          {gaps.length === 1 ? "One detail is still missing" : `${gaps.length} details are still missing`}; replace {gaps.length === 1 ? "it" : "them"} before you post:
          <ul>{gaps.map((gap, index) => <li key={index}><mark className={styles.needs}>{gap}</mark></li>)}</ul>
        </div>
      )}
      <div className="studio-actions">
        {editable && dirty && <button className="button primary" disabled={busy || text.trim() === ""} onClick={save}>Save changes</button>}
        <button className={dirty ? "button secondary" : "button primary"} disabled={text.trim() === ""} onClick={() => void copy()}>Copy text</button>
        {dirty && <button className={styles.link} onClick={() => setText(post.finalText ?? "")}>Undo changes</button>}
        <span className={styles.quiet} aria-live="polite">{copied === "copied" ? "Copied to the clipboard." : copied === "failed" ? "Copy failed; select the text and copy it by hand." : dirty ? "Unsaved changes." : ""}</span>
      </div>
    </section>
  );
}
