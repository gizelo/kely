"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { platformSchema, postJobSchema, type Platform, type PostJob } from "../../../shared/studio";
import { api, messageOf, PHOTO_TYPES, UPLOAD_LIMIT_BYTES } from "../client";
import { PLATFORM_OPTIONS, rememberedPlatform } from "../platform";
import { StudioShell, type ShellUser } from "../shell";
import { Blank, Button, Pick, Problem } from "../ui";
import { usePolling } from "../use-polling";
import { postStatus, titleOf, toPostRowVM, type PostRowVM } from "../view";

const JOBS: Record<PostJob, string> = { launch: "A launch", case: "A customer story", hiring: "A hire", sales: "An offer", expertise: "Know-how", update: "An update" };

const IN_PROGRESS = new Set(["generating", "rendering"]);
const MAX_IDEA = 2000;

function ideaProblem(idea: string): string {
  if (!idea.trim()) return "Finish the sentence first: what happened, and for whom?";
  if (idea.trim().split(/\s+/u).length < 4 || idea.trim().length < 20) return "Give me a little more: what happened, and for whom?";
  return "";
}

/** The new post as one sentence. Kely offers the first thing it read that has no post yet; the rest stand below. */
function NewPost({ brand, topics, withPictures, lastPlatform, posts }: { brand: { id: string; name: string }; topics: string[]; withPictures: boolean; lastPlatform: Platform | null; posts: PostRowVM[] }) {
  const used = new Set(posts.map(post => post.idea));
  const open = topics.filter(topic => !used.has(topic));
  const [idea, setIdea] = useState(open[0] ?? "");
  const [platform, setPlatform] = useState<Platform>(lastPlatform ?? "linkedin");
  const [pictures, setPictures] = useState<"with" | "without">(withPictures ? "with" : "without");
  // null: Kely decides the kind from the idea with the questions; the owner may pick one instead.
  const [job, setJob] = useState<PostJob | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState("");
  const [stranded, setStranded] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => { if (!lastPlatform) setPlatform(platformSchema.catch("linkedin").parse(rememberedPlatform())); }, [lastPlatform]);

  function pick(next: File | undefined) {
    setFileError("");
    if (!next) return;
    if (!PHOTO_TYPES.split(",").includes(next.type)) return setFileError(`${next.name} isn't a picture Kely can use. Add a PNG, JPEG or WebP file up to 10 MB.`);
    if (next.size > UPLOAD_LIMIT_BYTES) return setFileError(`${next.name} is larger than 10 MB.`);
    setFile(next);
    setPictures("with");
  }

  async function askQuestions(postId: string) {
    setBusy("Thinking of three questions…");
    // A failure here is stored on the post, and its screen offers to ask again.
    await api.prepareQuestions(postId).catch(() => undefined);
    window.location.assign(`/studio/post/${postId}`);
  }

  async function start() {
    const problem = ideaProblem(idea);
    setError(problem);
    if (problem || busy) return;
    setBusy("Saving…");
    let postId: string;
    try {
      postId = (await api.createPost({ brandId: brand.id, idea: idea.trim(), platform, withPictures: pictures === "with", ...(job ? { job } : {}) })).post.id;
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

  const say = (text: string) => { setIdea(text); setError(""); };
  const locked = Boolean(busy) || Boolean(stranded);
  return (
    <>
      <h1 className="k-h">
        Tell <Pick label="Where the post goes" value={platform} options={PLATFORM_OPTIONS} disabled={locked} onChange={setPlatform} /> that{" "}
        <Blank id="idea" label="What the post says" value={idea} placeholder={`something new happened at ${brand.name}`} disabled={locked} invalid={Boolean(error)} describedBy={error ? "idea-error" : undefined}
          maxLength={MAX_IDEA} onChange={say} onEnter={() => void start()} />,{" "}
        <span className="k-nowrap"><Pick label="Pictures on the slides" value={pictures} options={[{ value: "with", label: "with pictures" }, { value: "without", label: "without pictures" }]} disabled={locked} onChange={setPictures} />.</span>
      </h1>
      {error && <Problem id="idea-error">{error}</Problem>}
      {fileError && <Problem>{fileError}</Problem>}
      <div className="k-go">
        {stranded
          ? <Button busy={Boolean(busy)} busyLabel={busy} onClick={() => void askQuestions(stranded)}>Go on without the picture</Button>
          : <Button busy={Boolean(busy)} busyLabel={busy} onClick={() => void start()}>Start the post</Button>}
        {idea.trim() && !locked && <Button variant="link" onClick={() => { say(""); document.getElementById("idea")?.focus(); }}>Say something else</Button>}
      </div>
      {open.length > 0 && !locked && (
        <div className="k-chips" role="group" aria-label="Things from your site to post about">
          {open.filter(topic => topic !== idea).slice(0, 4).map(topic => <button key={topic} type="button" className="k-chip" onClick={() => say(topic)}>{topic}</button>)}
        </div>
      )}
      <details className="k-more is-small" style={{ paddingTop: 22 }}>
        <summary>{file ? pictures === "with" ? `${file.name} goes with this post` : `${file.name} is kept with the post, but the slides go without pictures` : "Add your own picture, or set the kind of post"}</summary>
        <div className="k-more-body" style={{ justifyItems: "start" }}>
          <div className="k-row">
            <Button variant="plain" small disabled={locked} onClick={() => picker.current?.click()}>{file ? "Change the picture" : "Add a screenshot or photo"}</Button>
            {file && <Button variant="link" disabled={locked} onClick={() => setFile(null)}>Remove it</Button>}
            <input ref={picker} type="file" hidden accept={PHOTO_TYPES} onChange={event => { pick(event.target.files?.[0]); event.target.value = ""; }} />
          </div>
          <div className="k-field">
            <label className="k-label" htmlFor="job">Kind of post</label>
            <select className="k-select" id="job" value={job ?? ""} disabled={locked} onChange={event => setJob(event.target.value ? event.target.value as PostJob : null)}>
              <option value="">Kely decides from the sentence</option>
              {postJobSchema.options.map(value => <option key={value} value={value}>{JOBS[value]}</option>)}
            </select>
          </div>
        </div>
      </details>
    </>
  );
}

function thisMonth(posts: PostRowVM[]) {
  const month = new Date().toISOString().slice(0, 7);
  const count = posts.filter(post => post.createdAt.startsWith(month)).length;
  return `${count === 0 ? "No" : count} post${count === 1 ? "" : "s"} this month`;
}

export function PostsHome({ user, brand, topics, withPictures, initialPosts }: { user: ShellUser; brand: { id: string; name: string }; topics: string[]; withPictures: boolean; initialPosts: PostRowVM[] }) {
  const [posts, setPosts] = useState(initialPosts);
  usePolling(posts.some(post => IN_PROGRESS.has(post.status)), api.listPosts, value => setPosts(value.posts.map(toPostRowVM)), 4000);
  return (
    <StudioShell user={user} brand={brand} breaks={false} aside={posts.length > 0 && <span>{thisMonth(posts)}</span>}>
      <main id="main" className="k-main" tabIndex={-1}><NewPost brand={brand} topics={topics} withPictures={withPictures} lastPlatform={posts[0]?.platform ?? null} posts={posts} /></main>
      {posts.length > 0 && (
        <nav aria-label="Your posts">
          <ul className="k-posts">
            {posts.map(post => (
              <li key={post.id}>
                <Link href={`/studio/post/${post.id}`}>
                  {post.cover ? <img src={post.cover} alt="" width={60} height={75} loading="lazy" /> : <i aria-hidden="true" />}
                  <span><b>{titleOf(post)}</b><br />{postStatus(post)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </StudioShell>
  );
}
