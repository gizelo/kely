"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PLATFORMS, platformSchema, postJobSchema, type Platform, type PostJob } from "../../../shared/studio";
import { api, messageOf, PHOTO_TYPES, UPLOAD_LIMIT_BYTES } from "../client";
import { Icon, PLATFORM_ICON, type IconName } from "../icons";
import { PLATFORM_OPTIONS, rememberedPlatform } from "../platform";
import { StudioShell, type ShellUser } from "../shell";
import { Blank, Button, IconButton, Problem, Segmented, Switch } from "../ui";
import { usePolling } from "../use-polling";
import { postStatus, titleOf, toPostRowVM, type BrandRef, type PostRowVM } from "../view";

const JOBS: Record<PostJob, string> = { launch: "A launch", case: "A customer story", hiring: "A hire", sales: "An offer", expertise: "Know-how", update: "An update" };

const IN_PROGRESS = new Set(["generating", "rendering"]);
const MAX_IDEA = 2000;

function ideaProblem(idea: string): string {
  if (!idea.trim()) return "Finish the sentence first: what happened, and for whom?";
  if (idea.trim().split(/\s+/u).length < 4 || idea.trim().length < 20) return "Give me a little more: what happened, and for whom?";
  return "";
}

/** The new post as one sentence. Kely offers the first thing it read that has no post yet, unless the owner asked for an empty one. */
function NewPost({ brand, topics, withPictures, lastPlatform, posts, empty }: { brand: BrandRef; topics: string[]; withPictures: boolean; lastPlatform: Platform | null; posts: PostRowVM[]; empty: boolean }) {
  const used = new Set(posts.map(post => post.idea));
  const open = topics.filter(topic => !used.has(topic));
  const [idea, setIdea] = useState(empty ? "" : open[0] ?? "");
  const [platform, setPlatform] = useState<Platform>(lastPlatform ?? "linkedin");
  const [pictures, setPictures] = useState(withPictures);
  // null: Kely decides the kind from the idea with the questions; the owner may pick one instead.
  const [job, setJob] = useState<PostJob | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState("");
  const [stranded, setStranded] = useState<string | null>(null);
  const [preview, setPreview] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) return setPreview("");
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => { if (empty) document.getElementById("idea")?.focus(); }, [empty]);
  useEffect(() => { if (!lastPlatform) setPlatform(platformSchema.catch("linkedin").parse(rememberedPlatform())); }, [lastPlatform]);

  function pick(next: File | undefined) {
    setFileError("");
    if (!next) return;
    if (!PHOTO_TYPES.split(",").includes(next.type)) return setFileError(`${next.name} isn't a picture Kely can use. Add a PNG, JPEG or WebP file up to 10 MB.`);
    if (next.size > UPLOAD_LIMIT_BYTES) return setFileError(`${next.name} is larger than 10 MB.`);
    setFile(next);
    setPictures(true);
  }

  async function askQuestions(postId: string) {
    setBusy("Reading your idea…");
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
      postId = (await api.createPost({ brandId: brand.id, idea: idea.trim(), platform, withPictures: pictures, ...(job ? { job } : {}) })).post.id;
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
  const ideas = open.filter(topic => topic !== idea).slice(0, 4);
  return (
    <>
      <section className="k-box" aria-label="New post">
        <h1 className="k-h">
          Tell {PLATFORMS[platform]} that{" "}
          <Blank id="idea" label="What the post says" value={idea} placeholder={`something new happened at ${brand.name}`} disabled={locked} invalid={Boolean(error)} describedBy={error ? "idea-error" : undefined}
            maxLength={MAX_IDEA} onChange={say} onEnter={() => void start()} />.
        </h1>
        {error && <Problem id="idea-error">{error}</Problem>}
        {fileError && <Problem small>{fileError}</Problem>}
        <div className="k-tools">
          <Segmented quiet label="Where the post goes" value={platform} disabled={locked} onChange={setPlatform} options={PLATFORM_OPTIONS.map(option => ({ ...option, icon: PLATFORM_ICON[option.value] }))} />
          <Switch icon="picture" on={pictures} disabled={locked} onChange={setPictures}>Pictures on slides</Switch>
          {file ? (
            <span className={`k-chip k-file${pictures ? "" : " is-off"}`}>
              {preview && <img src={preview} alt="" />}<span>{file.name}{pictures ? "" : ", not on slides"}</span>
              <IconButton icon="x" label={`Remove ${file.name}`} disabled={locked} onClick={() => setFile(null)} />
            </span>
          ) : <button type="button" className="k-chip" disabled={locked} onClick={() => picker.current?.click()}><Icon name="upload" size={20} />Add your own picture</button>}
          <input ref={picker} type="file" hidden accept={PHOTO_TYPES} onChange={event => { pick(event.target.files?.[0]); event.target.value = ""; }} />
          <label className="k-chip k-chip-select">
            <span className="k-visually-hidden">Kind of post</span>
            <select value={job ?? ""} disabled={locked} onChange={event => setJob(event.target.value ? event.target.value as PostJob : null)}>
              <option value="">Any kind of post</option>
              {postJobSchema.options.map(value => <option key={value} value={value}>{JOBS[value]}</option>)}
            </select>
            <Icon name="down" size={18} />
          </label>
        </div>
        <div className="k-go">
          {stranded
            ? <Button busy={Boolean(busy)} busyLabel={busy} onClick={() => void askQuestions(stranded)}>Go on without the picture</Button>
            : <Button icon="pen" busy={Boolean(busy)} busyLabel={busy} onClick={() => void start()}>Start the post</Button>}
          {idea.trim() && !locked && <Button variant="link" icon="x" onClick={() => { say(""); document.getElementById("idea")?.focus(); }}>Clear</Button>}
        </div>
      </section>
      {ideas.length > 0 && !locked && (
        <section className="k-sec" aria-labelledby="ideas-title">
          <h2 id="ideas-title">Ideas from what Kely read</h2>
          <ul className="k-ideas">
            {ideas.map(topic => <li key={topic}><button type="button" onClick={() => { say(topic); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Icon name="bulb" /><span>{topic[0].toUpperCase()}{topic.slice(1)}</span></button></li>)}
          </ul>
        </section>
      )}
    </>
  );
}

const STATUS_ICON: Record<PostRowVM["status"], IconName> = { draft: "answer", questions_ready: "answer", generating: "pen", variants_ready: "text", text_final: "slides", rendering: "slides", ready: "check", failed: "again" };

function PostCard({ post }: { post: PostRowVM }) {
  const working = IN_PROGRESS.has(post.status);
  return (
    <Link className="k-post" href={`/studio/post/${post.id}`}>
      <span className="k-post-cover">
        {post.cover ? <img src={post.cover} alt="" width={1080} height={1350} loading="lazy" /> : <span>{working ? <i className="k-spin" /> : <Icon name={STATUS_ICON[post.status]} size={34} />}</span>}
      </span>
      <b>{titleOf(post)}</b>
      <span className="k-post-state">{working ? <i className="k-spin" /> : <Icon name={STATUS_ICON[post.status]} size={18} />}{postStatus(post)}<Icon name={PLATFORM_ICON[post.platform]} size={20} /></span>
      <span className="k-visually-hidden">, for {PLATFORMS[post.platform]}</span>
    </Link>
  );
}

function thisMonth(posts: PostRowVM[]) {
  const month = new Date().toISOString().slice(0, 7);
  const count = posts.filter(post => post.createdAt.startsWith(month)).length;
  return `${count === 0 ? "None" : count} this month`;
}

export function PostsHome({ user, brand, topics, withPictures, initialPosts, empty }: { user: ShellUser; brand: BrandRef; topics: string[]; withPictures: boolean; initialPosts: PostRowVM[]; empty: boolean }) {
  const [posts, setPosts] = useState(initialPosts);
  usePolling(posts.some(post => IN_PROGRESS.has(post.status)), api.listPosts, value => setPosts(value.posts.map(toPostRowVM)), 4000);
  return (
    <StudioShell user={user} brand={brand} at="posts">
      <main id="main" className="k-main" tabIndex={-1}>
        <NewPost brand={brand} topics={topics} withPictures={withPictures} lastPlatform={posts[0]?.platform ?? null} posts={posts} empty={empty} />
        {posts.length > 0 && (
          <nav className="k-sec" aria-label="Your posts">
            <div className="k-sec-head"><h2>Your posts</h2><span>{thisMonth(posts)}</span></div>
            <ul className="k-posts">{posts.map(post => <li key={post.id}><PostCard post={post} /></li>)}</ul>
          </nav>
        )}
      </main>
    </StudioShell>
  );
}
