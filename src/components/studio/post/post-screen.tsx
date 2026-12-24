"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { PostResponse } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { StudioShell, type ShellUser } from "../shell";
import { useTabSignal } from "../tab-signal";
import { CannedStrip, Problem } from "../ui";
import { usePolling } from "../use-polling";
import { titleOf, toPostVM, type BrandForPost, type PostVM } from "../view";
import { Questions, QuestionsStart } from "./questions";
import { Result } from "./edit";
import { Variants, WritingWait } from "./variants";

/** Runs one request that returns the post, applies it, and reports failure on the screen; true when it worked. */
export type PostUpdate = { busy: boolean; run: (work: () => Promise<PostResponse>) => Promise<boolean> };
/** Puts a step into the page: what stands at the right of the header, then the step itself. */
export type Frame = (aside: ReactNode, children: ReactNode) => ReactNode;

type View = "questions" | "variants" | null;

const RUNNING = new Set(["generating", "rendering"]);

export function PostScreen({ user, initial, brand }: { user: ShellUser; initial: PostVM; brand: BrandForPost }) {
  const [post, setPost] = useState(initial);
  const [view, setView] = useState<View>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  usePolling(RUNNING.has(post.status), () => api.getPost(post.id), value => setPost(toPostVM(value.post)));
  useTabSignal(post.status === "generating", "Writing your post…", "Post ready", "Your post is ready to read.");
  useTabSignal(post.status === "rendering", "Drawing the slides…", "Slides ready", "Your slides are drawn.");

  const run = useCallback(async (work: () => Promise<PostResponse>) => {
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
  const update: PostUpdate = { busy, run };
  const show = (next: View) => { setView(next); setError(""); };

  const { status } = post;
  const failedStep = status === "failed" ? post.error?.step : undefined;
  // Another version is written beside the finished ones, so they stay open meanwhile.
  const keepsVersions = post.variants.length > 0 && (post.progress?.counts.version ?? 1) > 1;
  const step = view === "questions" && post.questions.length ? "revise"
    : view === "variants" && post.variants.length && status !== "generating" ? "versions-again"
    : post.questions.length === 0 || failedStep === "questions" ? "start"
    : status === "questions_ready" || failedStep === "generate" ? "questions"
    : status === "generating" && !keepsVersions ? "writing"
    : status === "generating" || status === "variants_ready" ? "versions" : "result";
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  const frame: Frame = (aside, children) => (
    <StudioShell user={user} brand={brand} title={titleOf(post)} heading aside={aside}>
      {error && <div className="k-alert"><Problem>{error}</Problem></div>}
      {children}
      <CannedStrip canned={post.canned} />
    </StudioShell>
  );
  switch (step) {
    case "revise": return <Questions key="revise" post={post} update={update} frame={frame} revising onDone={() => show(null)} />;
    case "start": return <QuestionsStart post={post} update={update} frame={frame} />;
    case "questions": return <Questions key={`ask-${post.job}`} post={post} update={update} frame={frame} />;
    case "writing": return <WritingWait post={post} brand={brand} frame={frame} />;
    case "versions": return <Variants key="versions" post={post} brand={brand} update={update} frame={frame} onRevise={() => show("questions")} />;
    case "versions-again": return <Variants key="again" post={post} brand={brand} update={update} frame={frame} onRevise={() => show("questions")} onBack={() => show(null)} />;
    case "result": return <Result post={post} brand={brand} update={update} frame={frame} onVersions={() => show("variants")} />;
  }
}
