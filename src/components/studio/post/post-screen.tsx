"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { PostResponse } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { StudioShell, type ShellUser } from "../shell";
import { useTabSignal } from "../tab-signal";
import { CannedStrip, Problem } from "../ui";
import { usePolling } from "../use-polling";
import { toPostVM, type BrandForPost, type PostVM } from "../view";
import { PostHead, type PostStage } from "./post-head";
import { Questions, QuestionsStart } from "./questions";
import { Result, type Unsaved } from "./edit";
import { Variants, WriteNow, WritingWait } from "./variants";

/**
 * `run` makes one request that returns the post, applies it, and reports failure on the screen; true when it worked.
 * `answered` takes over only the stored answers, so a late reply to a saved answer cannot undo a newer status.
 */
export type PostUpdate = { busy: boolean; run: (work: () => Promise<PostResponse>) => Promise<boolean>; answered: (value: PostResponse) => void };
export type Frame = (children: ReactNode) => ReactNode;

type View = "questions" | "variants" | null;

const RUNNING = new Set(["generating", "rendering"]);

export function PostScreen({ user, initial, brand }: { user: ShellUser; initial: PostVM; brand: BrandForPost }) {
  const [post, setPost] = useState(initial);
  const [view, setView] = useState<View>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pictures, setPictures] = useState(initial.withPictures);
  const [answersRead, setAnswersRead] = useState(0);
  const runs = useRef(0);
  const unsaved = useRef<Unsaved>({ slides: {} });

  // Browser Back restores this page as it was first served, so the stored post is read once on every opening.
  useEffect(() => {
    let left = false;
    api.getPost(initial.id).then(({ post: stored }) => {
      if (left || runs.current) return;
      setPost(toPostVM(stored));
      setPictures(stored.withPictures);
      if (JSON.stringify(stored.answers) !== JSON.stringify(initial.answers)) setAnswersRead(count => count + 1);
    }).catch(() => { /* The served post stays on the screen. */ });
    return () => { left = true; };
  }, [initial]);

  usePolling(RUNNING.has(post.status), () => api.getPost(post.id), value => setPost(toPostVM(value.post)));
  useTabSignal(post.status === "generating", "Writing your post…", "Post ready", "Your post is ready to read.");
  useTabSignal(post.status === "rendering", "Drawing the slides…", "Slides ready", "Your slides are drawn.");

  const run = useCallback(async (work: () => Promise<PostResponse>) => {
    runs.current += 1;
    setBusy(true);
    setError("");
    try {
      setPost(toPostVM((await work()).post));
      return true;
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const answered = useCallback((value: PostResponse) => setPost(current => ({ ...current, answers: value.post.answers })), []);
  const update: PostUpdate = { busy, run, answered };
  const show = (next: View) => { setView(next); setError(""); };

  const { status } = post;
  const failedStep = status === "failed" ? post.error?.step : undefined;
  // Another version is written beside the finished ones, so they stay open meanwhile.
  const keepsVersions = post.variants.length > 0 && (post.progress?.counts.version ?? 1) > 1;
  const step = view === "questions" && post.questions.length ? "revise"
    : view === "variants" && post.variants.length && status !== "generating" ? "versions-again"
    : status === "draft" || failedStep === "questions" ? "start"
    : status === "questions_ready" || failedStep === "generate" ? (post.questions.length ? "questions" : "write")
    : status === "generating" && !keepsVersions ? "writing"
    : status === "generating" || status === "variants_ready" ? "versions" : "result";
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  const free = !busy && !RUNNING.has(status);
  const at: PostStage = step === "result" ? "Slides" : step === "writing" || step === "versions" || step === "versions-again" || step === "write" ? "Text" : "Details";
  const open = {
    ...(free && post.variants.length && post.questions.length ? { Details: () => show("questions") } : {}),
    ...(free && post.variants.length ? { Text: () => show("variants") } : {}),
    ...(free && post.chosenVariantId && view ? { Slides: () => show(null) } : {}),
  };
  const frame: Frame = children => (
    <StudioShell user={user} brand={brand} head={<PostHead post={post} at={at} done={step === "result" && status === "ready"} open={open} />}>
      {error && <div className="k-alert"><Problem>{error}</Problem></div>}
      <main id="main" className="k-main is-post" tabIndex={-1}>{children}</main>
      <CannedStrip canned={post.canned} />
    </StudioShell>
  );
  const revise = post.questions.length ? () => show("questions") : undefined;
  switch (step) {
    case "revise": return <Questions key="revise" post={post} update={update} frame={frame} revising onDone={() => show(null)} />;
    case "start": return <QuestionsStart post={post} update={update} frame={frame} />;
    case "questions": return <Questions key={`ask-${post.job}-${answersRead}`} post={post} update={update} frame={frame} />;
    case "write": return <WriteNow post={post} brand={brand} update={update} frame={frame} />;
    case "writing": return <WritingWait post={post} brand={brand} frame={frame} />;
    case "versions": return <Variants key="versions" pictures={pictures} onPictures={setPictures} post={post} brand={brand} update={update} frame={frame} onRevise={revise} />;
    case "versions-again": return <Variants key="again" pictures={pictures} onPictures={setPictures} post={post} brand={brand} update={update} frame={frame} onRevise={revise} onBack={() => show(null)} />;
    case "result": return <Result unsaved={unsaved} post={post} brand={brand} update={update} frame={frame} onVersions={() => show("variants")} />;
  }
}
