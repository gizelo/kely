"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PostResponse } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { StudioShell, type ShellUser } from "../shell";
import { useTabSignal } from "../tab-signal";
import { usePolling } from "../use-polling";
import { useStored } from "../use-stored";
import { isSettled, titleOf, toPostVM, type BrandForPost, type PostVM } from "../view";
import { Questions } from "./questions";
import { Result } from "./edit";
import { Creation } from "./variants";

export type PostUpdate = {
  busy: boolean;
  error: string;
  run: (work: () => Promise<PostResponse>, continuePost?: boolean) => Promise<boolean>;
};

export type PostStageProps = { post: PostVM; brand: BrandForPost; update: PostUpdate };

export function PostScreen({ user, initial, brand }: { user: ShellUser; initial: PostVM; brand: BrandForPost }) {
  const [post, setPost] = useState(initial);
  const [going, setGoing] = useStored(`kely:going:${initial.id}`);
  const proceed = going === "1";
  const setProceed = useCallback((on: boolean) => setGoing(on ? "1" : ""), [setGoing]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const runs = useRef(0);

  // A history visit must not spend allowance. Only a request made in this tab goes on by itself, also after a reload.
  useEffect(() => {
    let left = false;
    const url = new URL(window.location.href);
    const start = url.searchParams.get("start") === "1";
    api.getPost(initial.id).then(({ post: stored }) => {
      if (left || runs.current) return;
      setPost(toPostVM(stored));
      if (start && stored.status === "questions_ready" && !stored.questions.length) setProceed(true);
    }).catch(() => { /* Keep the served post and offer a manual start. */ }).finally(() => {
      if (left || !start) return;
      url.searchParams.delete("start");
      window.history.replaceState(window.history.state, "", url);
    });
    return () => { left = true; };
  }, [initial.id, setProceed]);

  const working = post.status === "generating" || post.status === "rendering";
  usePolling(working, () => api.getPost(post.id), value => {
    setPost(toPostVM(value.post));
    if (value.post.status === "failed") setProceed(false);
  });
  const creating = working || (proceed && post.status === "variants_ready");
  useTabSignal(creating, "Working on your post…", post.status === "ready" ? "Post ready" : "Check your post",
    post.status === "ready" ? "Your post is ready." : "Open your post to continue.");

  const run = useCallback(async (work: () => Promise<PostResponse>, continuePost = false) => {
    if (active.current) return false;
    active.current = true;
    runs.current += 1;
    setBusy(true);
    setError("");
    try {
      const result = await work();
      setPost(toPostVM(result.post));
      setProceed(continuePost && result.post.status !== "failed");
      return true;
    } catch (failure) {
      // A compound action may have saved an answer or caption before failing. Read once, never repeat a write.
      setProceed(false);
      setError(messageOf(failure));
      const stored = await api.getPost(initial.id).catch(() => null);
      if (stored) setPost(toPostVM(stored.post));
      return false;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }, [initial.id, setProceed]);
  useEffect(() => { if (proceed && post.status === "ready") setProceed(false); }, [proceed, post.status, setProceed]);

  const props = { post, brand, update: { busy, run, error } };
  const question = post.status === "questions_ready" ? post.questions.find(item => !isSettled(post, item)) : null;
  const drawn = Boolean(post.slides?.assetIds.length) && (post.status === "ready" || post.status === "rendering");
  return (
    <StudioShell user={user} brand={brand} pictures={brand.pictures?.map(picture => picture.url)}>
      <main id="main" className="post-workspace" tabIndex={-1}>
        <h1 className="k-visually-hidden">{titleOf(post)}</h1>
        {question ? <Questions {...props} key={question.id} question={question} />
          : drawn ? <Result {...props} user={user} />
          : <Creation {...props} proceed={proceed} />}
      </main>
    </StudioShell>
  );
}
