"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { PLATFORMS, postJobSchema, type Platform, type PostJob } from "../../../shared/studio";
import { api, messageOf, PHOTO_TYPES, UPLOAD_LIMIT_BYTES } from "../client";
import { Button, FieldError, Icon, KelySays, Segmented } from "../ui";
import { usePolling } from "../use-polling";
import { clock } from "../tab-signal";
import { postStatus, titleOf, toPostRowVM, when, type PostRowVM } from "../view";

const JOBS: Record<PostJob, string> = {
  launch: "a launch",
  case: "a customer story",
  hiring: "a hire",
  sales: "an offer",
  expertise: "know-how",
  update: "an update",
};

const IN_PROGRESS = new Set(["generating", "rendering"]);

function ideaProblem(idea: string): string {
  const words = idea.trim().split(/\s+/u).filter(Boolean).length;
  if (!idea.trim()) return "Write one sentence about what happened.";
  if (words < 4 || idea.trim().length < 20) return `Give me one full sentence: what happened and for whom. "We launched auto-tagging for interview notes" is enough.`;
  return "";
}

/** The idea field. The platform is remembered from the last post; the kind of post starts as news and can be changed. */
export function NewPostForm({ brand, lastPlatform, empty }: { brand: { id: string; name: string }; lastPlatform: Platform; empty: boolean }) {
  const [idea, setIdea] = useState("");
  const [platform, setPlatform] = useState<Platform>(lastPlatform);
  // null: Kely decides the kind from the idea with the questions; the owner may pick one instead.
  const [job, setJob] = useState<PostJob | null>(null);
  const [changing, setChanging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState("");
  const [stranded, setStranded] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  function pick(next: File | undefined) {
    setFileError("");
    if (!next) return;
    if (!PHOTO_TYPES.split(",").includes(next.type)) return setFileError(`${next.name} isn't a picture Kely can use. Add a PNG, JPEG or WebP file up to 10 MB.`);
    if (next.size > UPLOAD_LIMIT_BYTES) return setFileError(`${next.name} is larger than 10 MB.`);
    setFile(next);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = ideaProblem(idea);
    setError(problem);
    if (problem) return;
    setBusy("Saving…");
    let postId: string;
    try {
      postId = (await api.createPost({ brandId: brand.id, idea: idea.trim(), ...(platform !== lastPlatform || changing ? { platform } : {}), ...(job ? { job } : {}) })).post.id;
    } catch (failure) {
      setBusy("");
      setError(messageOf(failure));
      return;
    }
    if (file) {
      setBusy("Adding your picture…");
      try {
        await api.uploadPostImage(postId, file);
      } catch (failure) {
        setBusy("");
        setStranded(postId);
        setFileError(`The post is saved, but ${file.name} wasn't added: ${messageOf(failure)}`);
        return;
      }
    }
    await askQuestions(postId);
  }

  async function askQuestions(postId: string) {
    setBusy("Thinking of three questions…");
    await api.prepareQuestions(postId).catch(() => undefined);
    window.location.assign(`/studio/post/${postId}`);
  }

  const form = (
    <form className="s-stack" style={{ gap: 16 }} onSubmit={event => void submit(event)} noValidate>
      <label className={empty ? "k-visually-hidden" : "k-label"} htmlFor="idea">What is this post about?</label>
      <textarea className="k-textarea" id="idea" maxLength={2000} value={idea} placeholder="We launched auto-tagging: interviews get tagged in under a minute."
        style={{ minHeight: 120, fontSize: 20, lineHeight: "30px" }} onChange={event => { setIdea(event.target.value); setError(""); }}
        aria-invalid={error ? true : undefined} aria-describedby={error ? "idea-error" : undefined} />
      {error && <FieldError id="idea-error">{error}</FieldError>}
      {changing && (
        <div className="s-stack" style={{ gap: 14 }}>
          <Segmented label="For" value={platform} onChange={setPlatform} options={(Object.keys(PLATFORMS) as Platform[]).map(value => ({ value, label: PLATFORMS[value] }))} />
          <div className="k-field" style={{ maxWidth: 360 }}>
            <label className="k-label" htmlFor="job">What kind of post</label>
            <select className="k-select" id="job" value={job ?? ""} onChange={event => setJob(event.target.value ? event.target.value as PostJob : null)}>
              <option value="">Let Kely decide from the idea</option>
              {postJobSchema.options.map(value => <option key={value} value={value}>{JOBS[value].replace(/^(a|an) /u, "").replace(/^./u, letter => letter.toUpperCase())}</option>)}
            </select>
          </div>
        </div>
      )}
      <div className="s-row is-between" style={{ gap: 12 }}>
        <div className="s-row" style={{ gap: 14 }}>
          <Button variant="quiet" icon="source" onClick={() => picker.current?.click()}>{file ? "Change the picture" : "Add a screenshot or photo"}</Button>
          <input ref={picker} type="file" hidden accept={PHOTO_TYPES} onChange={event => pick(event.target.files?.[0])} />
          {!changing && <span className="ui-small muted">For {PLATFORMS[platform]} · Kely reads the kind of post from your idea <button type="button" className="k-link" onClick={() => setChanging(true)}>change</button></span>}
        </div>
        <Button type="submit" variant="primary" busy={Boolean(busy) && !stranded} busyLabel={busy} disabled={Boolean(stranded)}>Ask me the questions</Button>
      </div>
      {file && <p className="ui-small muted">{file.name} goes with this post. Kely looks at it and can put it on a slide. <button type="button" className="k-link" onClick={() => setFile(null)}>Remove</button></p>}
      {fileError && <p className="k-field-error" role="alert">{fileError}</p>}
      {stranded && <div><Button variant="dark" busy={Boolean(busy)} busyLabel={busy} onClick={() => void askQuestions(stranded)}>Go on without the picture</Button></div>}
    </form>
  );

  if (empty) {
    return (
      <section className="k-empty" aria-labelledby="first-title" style={{ alignSelf: "center" }}>
        <h1 id="first-title" className="k-empty-title">Your first post starts with one sentence.</h1>
        <p className="ui-body muted">Say what happened at {brand.name} this week. I&apos;ll ask three questions and write three versions, with slides in {brand.name}&apos;s colours.</p>
        {form}
      </section>
    );
  }
  return <section className="s-sheet" aria-label="New post">{form}</section>;
}

export function PostsHome({ brand, initialPosts }: { brand: { id: string; name: string }; initialPosts: PostRowVM[] }) {
  const [posts, setPosts] = useState(initialPosts);
  usePolling(posts.some(post => IN_PROGRESS.has(post.status)), api.listPosts, value => setPosts(value.posts.map(toPostRowVM)), 4000);
  const lastPlatform = posts[0]?.platform ?? "linkedin";

  if (posts.length === 0) {
    return (
      <div className="s-stack" style={{ alignItems: "center", gap: 18, paddingTop: 30 }}>
        <NewPostForm brand={brand} lastPlatform={lastPlatform} empty />
        <p className="ui-small muted" style={{ maxWidth: 640, textAlign: "center" }}>Not sure what to post about? A launch, a customer&apos;s result, a hire, a mistake you fixed: each works.</p>
      </div>
    );
  }
  return (
    <>
      <KelySays>What happened at {brand.name} that&apos;s worth a post? One sentence is enough. I&apos;ll ask the rest.</KelySays>
      <NewPostForm brand={brand} lastPlatform={lastPlatform} empty={false} />
      <div className="s-label-row"><h1 className="s-section-title">Your posts</h1><span className="ui-small muted">{posts.length} post{posts.length === 1 ? "" : "s"}</span></div>
      <ul className="k-postrows">
        {posts.map(post => {
          const status = postStatus(post);
          return (
            <li key={post.id}>
              <Link className="k-postrow" href={`/studio/post/${post.id}`}>
                <span className="k-postrow-main">
                  <span className="k-postrow-title">{titleOf(post)}</span>
                  <span className="ui-small faint" suppressHydrationWarning>{PLATFORMS[post.platform]} · {when(post.createdAt)}</span>
                </span>
                <span className={`k-status k-status-${status.tone}`} suppressHydrationWarning>{status.label}{post.progress && IN_PROGRESS.has(post.status) ? ` · ${clock(Math.max(0, Math.floor((Date.now() - Date.parse(post.progress.startedAt)) / 1000)))}` : ""}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="ui-small muted" style={{ display: "flex", gap: 8, alignItems: "center" }}><Icon name="clock" size={16} />Posts still being written update here on their own.</p>
    </>
  );
}
