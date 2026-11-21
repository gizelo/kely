"use client";

import { useEffect, useState } from "react";
import type { IllustrationQuote, PostResponse, PostView } from "../../../shared/studio";
import { StudioRequestError } from "../api";
import styles from "./visual.module.css";

async function call<T>(postId: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/studio/posts/${postId}/illustration`, { credentials: "same-origin", cache: "no-store", ...init });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new StudioRequestError(response.status, value?.error?.code ?? "request_failed", value?.error?.message ?? "The illustration could not be made.");
  return value as T;
}

/** A generated illustration is never made unless the person presses the button, which states the most it can cost. */
export function IllustrationOffer({ post, disabled, update }: { post: PostView; disabled: boolean; update: (work: () => Promise<PostResponse>) => Promise<void> }) {
  const [quote, setQuote] = useState<IllustrationQuote | null>(null);
  const [subject, setSubject] = useState("");
  const [working, setWorking] = useState(false);
  const planned = post.slides?.illustration;

  useEffect(() => {
    let current = true;
    call<{ quote: IllustrationQuote }>(post.id).then(({ quote }) => { if (current) { setQuote(quote); setSubject(quote.subject); } }).catch(() => undefined);
    return () => { current = false; };
  }, [post.id, planned]);

  if (!quote) return null;
  const price = quote.live ? `up to $${quote.worstCaseUsd.toFixed(2)}` : "$0, image calls are off";

  async function generate() {
    setWorking(true);
    try {
      await update(() => call<PostResponse>(post.id, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject: subject.trim() || undefined, acceptUsd: quote!.worstCaseUsd }) }));
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      <div className={styles.label}>Generated illustration (optional)</div>
      <p className="studio-muted" style={{ margin: "0 0 8px" }}>
        An abstract picture in your brand colours, with no text, people or real products. {quote.live
          ? `It costs ${price} with ${quote.model}, billed only when you press the button.`
          : "Image calls are off here, so you get a labelled placeholder drawn by code, at no cost."} Plan the slides again to place it.
      </p>
      <div className={styles.edit}>
        <label className={styles.field}>
          What it shows
          <input value={subject} maxLength={120} onChange={event => setSubject(event.target.value)} />
        </label>
        <div><button type="button" className="button secondary" disabled={disabled || working || subject.trim().length < 2} onClick={() => void generate()}>{working ? "Making the illustration…" : `Make an illustration (${price})`}</button></div>
      </div>
    </div>
  );
}
