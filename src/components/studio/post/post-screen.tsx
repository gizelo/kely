"use client";

import { useCallback, useRef, useState } from "react";
import { PLATFORMS, type PostResponse } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { useTabSignal } from "../tab-signal";
import { CannedStrip, InlineError } from "../ui";
import { usePolling } from "../use-polling";
import { titleOf, toPostVM, type PostVM } from "../view";
import { Edit } from "./edit";
import { Export } from "./export";
import { Questions, QuestionsStart } from "./questions";
import { Variants, WritingWait, type BrandForPost } from "./variants";

/** Runs one request that returns the post, applies it, and reports failure on the screen; true when it worked. */
export type PostUpdate = { busy: boolean; run: (work: () => Promise<PostResponse>) => Promise<boolean> };

type View = "questions" | "variants" | "export" | null;

const RUNNING = new Set(["generating", "rendering"]);

function stepOf(post: PostVM, view: View): number {
  if (view === "export") return 5;
  if (view === "variants" || post.status === "generating" || post.status === "variants_ready") return 3;
  if (["text_final", "rendering", "ready"].includes(post.status) || post.error?.step === "render") return 4;
  return 2;
}

export function PostScreen({ initial, brand }: { initial: PostVM; brand: BrandForPost }) {
  const [post, setPost] = useState(initial);
  const [view, setView] = useState<View>(null);
  const [openAt, setOpenAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = RUNNING.has(post.status);
  const top = useRef<HTMLDivElement>(null);

  usePolling(running, () => api.getPost(post.id), value => setPost(toPostVM(value.post)));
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
  const show = (next: View) => {
    setView(next);
    setError("");
    top.current?.scrollIntoView({ block: "start" });
  };

  const status = post.status;
  const failedStep = status === "failed" ? post.error?.step : undefined;
  // Another version is written beside the finished ones, so they stay open meanwhile.
  const keepsVersions = post.variants.length > 0 && (post.progress?.counts.version ?? 1) > 1;
  let body;
  if (view === "questions" && post.questions.length) body = <Questions post={post} update={update} revising onDone={() => show(null)} />;
  else if (view === "variants" && post.variants.length && status !== "generating") body = <Variants post={post} brand={brand} update={update} onRevise={() => show("questions")} onBack={() => show(null)} openAt={openAt} onOpen={setOpenAt} />;
  else if (view === "export" && status === "ready") body = <Export post={post} onBack={() => show(null)} />;
  else if (post.questions.length === 0) body = <QuestionsStart post={post} update={update} />;
  else if (status === "questions_ready" || failedStep === "generate" || failedStep === "questions") body = <Questions post={post} update={update} />;
  else if (status === "generating" && !keepsVersions) body = <WritingWait post={post} brand={brand} />;
  else if (status === "generating" || status === "variants_ready") body = <Variants post={post} brand={brand} update={update} onRevise={() => show("questions")} openAt={openAt} onOpen={setOpenAt} />;
  else body = <Edit post={post} brand={brand} update={update} onBack={() => show("variants")} onExport={() => show("export")} />;

  const narrowStep = post.questions.length > 0 && (status === "questions_ready" || failedStep === "generate" || view === "questions");
  const wide = body.type === Edit;
  return (
    <div ref={top} className={`s-stack${wide ? " s-breakout" : ""}`} style={{ gap: 18, scrollMarginTop: 16 }}>
      <div className={narrowStep ? "s-col is-narrow" : undefined} style={narrowStep ? { paddingTop: 0, width: "100%" } : undefined}>
        <div className="s-head">
          <h1 className="s-title">{titleOf(post)}</h1>
          <span className="s-meta">{PLATFORMS[post.platform]} · step {stepOf(post, view)} of 5</span>
        </div>
      </div>
      {error && <InlineError title="That didn't work.">{error}</InlineError>}
      {body}
      <CannedStrip canned={post.canned} />
    </div>
  );
}
