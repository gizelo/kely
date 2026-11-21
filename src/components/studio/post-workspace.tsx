"use client";

import { useCallback, useEffect, useState } from "react";
import { POST_IN_PROGRESS, PLATFORMS, type Brand, type PostResponse, type PostView } from "../../shared/studio";
import { studioApi } from "./api";
import { PostQuestionsPanel } from "./post/questions-panel";
import { PostTextPanel } from "./post/text-panel";
import { PostVariantsPanel } from "./post/variants-panel";
import { CannedNotice, StatusBadge } from "./status";
import type { PostPanelProps } from "./types";
import { ExportPanel } from "./visual/export-panel";
import { SlidesPanel } from "./visual/slides-panel";

export function PostWorkspace({ initial, brand }: { initial: PostView; brand: Brand }) {
  const [post, setPost] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const update = useCallback(async (work: () => Promise<PostResponse>) => {
    setBusy(true);
    setError("");
    try {
      setPost((await work()).post);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!POST_IN_PROGRESS.includes(post.status)) return;
    const timer = setTimeout(() => void studioApi.getPost(post.id).then(next => setPost(next.post)).catch(() => undefined), 1500);
    return () => clearTimeout(timer);
  }, [post]);

  const props: PostPanelProps = { post, brand, busy, update };
  return (
    <>
      <h1>{post.idea.length > 80 ? `${post.idea.slice(0, 79)}…` : post.idea}</h1>
      <p className="studio-lead"><StatusBadge status={post.status} /> {brand.name} · {PLATFORMS[post.platform]} · {post.job}</p>
      <CannedNotice canned={post.canned} />
      {error && <p className="studio-alert" role="alert">{error}</p>}
      {post.status === "failed" && post.error && <p className="studio-alert" role="alert">Step “{post.error.step}” failed: {post.error.message}</p>}
      <div className="studio-stack">
        <PostQuestionsPanel {...props} />
        <PostVariantsPanel {...props} />
        <PostTextPanel {...props} />
        <SlidesPanel {...props} />
        <ExportPanel {...props} />
      </div>
    </>
  );
}
