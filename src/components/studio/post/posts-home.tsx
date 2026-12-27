"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MAX_SENT_PHOTOS, PLATFORMS, type BrandIdeas, type Platform } from "../../../shared/studio";
import { api, isReadablePhoto, messageOf, StudioRequestError, PHOTO_TYPES, UPLOAD_LIMIT_BYTES } from "../client";
import { Icon, PLATFORM_ICON, type IconName } from "../icons";
import { channelFor } from "../platform";
import { usePlan } from "../plan";
import { StudioShell, type ShellUser } from "../shell";
import { Button, IconButton, Problem } from "../ui";
import { usePolling } from "../use-polling";
import { FilePicture } from "./file-picture";
import { dayOf, postStatus, siteHost, titleOf, toPostRowVM, type BrandRef, type PostRowVM } from "../view";

const IN_PROGRESS = new Set(["generating", "rendering"]);
const MAX_IDEA = 2000;

export function NewPost({ brand, topics, withPictures, lastPlatform, posts, empty, heading, pending, fresh, canLook }: {
  fresh?: BrandIdeas | null; canLook?: boolean; heading?: ReactNode; pending?: boolean; brand: BrandRef; topics: string[]; withPictures: boolean; lastPlatform: Platform | null; posts: PostRowVM[]; empty: boolean }) {
  const used = new Set(posts.map(post => post.idea));
  const open = topics.filter(topic => !used.has(topic));
  const [idea, setIdea] = useState("");
  const openPlan = usePlan();
  const [queued, setQueued] = useState(false);
  const started = useRef(false);
  const [found, setFound] = useState(fresh ?? null);
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState("");
  const key = `kely:brief:${brand.id}`;
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState("");
  const [stranded, setStranded] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => { if (empty) document.getElementById("idea")?.focus(); }, [empty]);
  useEffect(() => {
    try { setIdea(sessionStorage.getItem(key) ?? ""); } catch { /* Storage is optional. */ }
  }, [key]);
  useEffect(() => {
    if (!pending && queued && !started.current) {
      setQueued(false);
      void start();
    }
  }, [queued, pending]);
  function saveDraft(text: string) {
    try { if (text) sessionStorage.setItem(key, text); else sessionStorage.removeItem(key); } catch { /* In-memory only. */ }
  }

  async function pick(chosen: FileList | null) {
    setFileError("");
    const next = [...chosen ?? []];
    if (!next.length) return;
    // After a failed upload the first one left is the photo to replace.
    const kept = stranded ? files.slice(1) : files;
    if (kept.length + next.length > MAX_SENT_PHOTOS) return setFileError(`Add up to ${MAX_SENT_PHOTOS} photos at a time.`);
    for (const file of next) {
      if (!PHOTO_TYPES.split(",").includes(file.type)) return setFileError(`${file.name} isn't a picture Kely can use. Add a PNG, JPEG or WebP file up to 10 MB.`);
      if (file.size > UPLOAD_LIMIT_BYTES) return setFileError(`${file.name} is larger than 10 MB.`);
      if (!await isReadablePhoto(file)) return setFileError(`${file.name} is damaged or isn’t really a picture. Try another file.`);
    }
    setFiles(stranded ? [...next, ...kept] : [...kept, ...next]);
  }

  async function askQuestions(postId: string) {
    setBusy("Reading your idea…");
    // A failure here is stored on the post, and its screen offers to ask again.
    const prepared = await api.prepareQuestions(postId).catch(() => null);
    window.location.assign(`/studio/post/${postId}${prepared ? "?start=1" : ""}`);
  }

  async function upload(postId: string, photos: File[]) {
    setBusy(photos.length > 1 ? "Adding your pictures…" : "Adding your picture…");
    setFileError("");
    for (const [index, photo] of photos.entries()) {
      try {
        await api.uploadPostImage(postId, photo);
      } catch (failure) {
        setBusy("");
        setStranded(postId);
        setFiles(photos.slice(index));
        setFileError(`The post is saved, but ${photo.name} wasn't added: ${messageOf(failure)}`);
        return;
      }
    }
    await askQuestions(postId);
  }

  async function start() {
    const brief = idea.trim() || (files.length ? "Create a post about the attached photo. Ask me about any details you need." : "");
    const problem = brief ? "" : "Tell me what’s new or add a photo.";
    setError(problem);
    if (problem || busy || started.current) return;
    if (pending) return setQueued(true);
    started.current = true;
    setBusy("Saving…");
    let postId: string;
    try {
      const platform = channelFor(brief, lastPlatform);
      postId = (await api.createPost({ brandId: brand.id, idea: brief, platform, withPictures: files.length > 0 || withPictures })).post.id;
      saveDraft("");
    } catch (failure) {
      setBusy("");
      started.current = false;
      if (failure instanceof StudioRequestError && failure.code === "trial_exhausted") return openPlan();
      setError(messageOf(failure));
      return;
    }
    if (files.length) return upload(postId, files);
    await askQuestions(postId);
  }

  async function look() {
    setLooking(true);
    setLookError("");
    try {
      setFound((await api.suggestIdeas(brand.id)).ideas);
    } catch (failure) {
      setLookError(messageOf(failure));
    } finally {
      setLooking(false);
    }
  }

  const say = (text: string) => { setIdea(text); saveDraft(text); setError(""); };
  const locked = queued || Boolean(busy) || Boolean(stranded);
  // Once the post exists its words are saved, but a photo that failed can still be replaced.
  const fixed = queued || Boolean(busy);
  const ideas = [...new Set(open)].slice(0, 3);
  const news = found?.items.filter(item => !used.has(item.idea)) ?? [];
  const choose = (text: string) => { say(text); document.getElementById("idea")?.focus(); };
  return (
    <>
      <section aria-label="New post">
        {heading === undefined ? <h1>What’s new at {brand.name}?</h1> : heading}
        <div className="butter-input" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!fixed) void pick(event.dataTransfer.files); }}>
          <textarea id="idea" aria-label="What the post says" value={idea} placeholder="Tell me what’s happening, or drop a photo here…"
            disabled={locked} maxLength={MAX_IDEA} onChange={event => say(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void start(); } }} />
          <div className="k-tools">
            <IconButton icon="plus" label={stranded ? "Choose another photo" : "Add a photo"} disabled={fixed} onClick={() => picker.current?.click()} />
            <input ref={picker} type="file" hidden multiple accept={PHOTO_TYPES} onChange={event => { void pick(event.target.files).finally(() => { event.target.value = ""; }); }} />
            {files.map((file, index) => <span className="k-chip k-file" key={index}><FilePicture file={file} alt="" /><span>{file.name}</span>
              <IconButton icon="x" label="Remove photo" disabled={locked} onClick={() => setFiles(files.filter(item => item !== file))} /></span>)}
            <span className="k-space" />
            {queued ? <Button small variant="plain" onClick={() => setQueued(false)}>Cancel</Button> : stranded && files.length ? <>
              <Button disabled={Boolean(busy)} onClick={() => void upload(stranded, files)}>Retry upload</Button>
              {idea.trim() && <Button busy={Boolean(busy)} busyLabel={busy} onClick={() => void askQuestions(stranded)}>Go on without the picture</Button>}</>
              : <Button aria-label="Start the post" className="butter-send" busy={Boolean(busy)} busyLabel={busy} onClick={() => void start()}><Icon name="back" /></Button>}
          </div>
        </div>
        {queued && <p className="k-small" role="status">I’ll start your post once I finish reading.</p>}
        {error && <Problem>{error}</Problem>}
        {fileError && <Problem small>{fileError}</Problem>}
        {!locked && news.length > 0 && <ul className="butter-ideas">{news.map(({ idea: text, url }) => <li key={text}>
          <button onClick={() => choose(text)}>{text}<Icon name="back" /></button>
          <a href={url} target="_blank" rel="noreferrer noopener"><Icon name="globe" size={15} />{siteHost(url)}, checked {dayOf(found!.checkedAt)}</a></li>)}</ul>}
        {!locked && !news.length && ideas.length > 0 && <ul className="butter-ideas">{ideas.map(topic =>
          <li key={topic}><button onClick={() => choose(topic)}>{topic}<Icon name="back" /></button></li>)}</ul>}
        {canLook && !locked && !pending && <div className="butter-look">
          {!found ? <Button variant="link" icon="globe" busy={looking} busyLabel="Looking at your site and the news…" onClick={() => void look()}>Suggest ideas from my news and offers</Button>
            : !news.length && <p className="k-small" role="status">I found nothing new on your site or in the news today.</p>}
          {lookError && <Problem small>{lookError}</Problem>}
        </div>}
      </section>
    </>
  );
}

const STATUS_ICON: Record<PostRowVM["status"], IconName> = { draft: "answer", questions_ready: "answer", generating: "pen", variants_ready: "text", text_final: "slides", rendering: "slides", ready: "check", failed: "again" };

function PostCard({ post }: { post: PostRowVM }) {
  const working = IN_PROGRESS.has(post.status);
  return (
    <Link className="k-post" href={`/studio/post/${post.id}`}>
      <span className="k-post-cover">
        <i><Icon name={PLATFORM_ICON[post.platform]} size={20} /></i>
        {post.cover ? <img src={post.cover} alt="" width={1080} height={1350} loading="lazy" /> : <span>{working ? <i className="k-spin" /> : <Icon name={STATUS_ICON[post.status]} size={34} />}</span>}
      </span>
      <b>{titleOf(post)}</b>
      <span className="k-post-state">{working ? <i className="k-spin" /> : <Icon name={STATUS_ICON[post.status]} size={18} />}{postStatus(post)}</span>
      <span className="k-visually-hidden">, for {PLATFORMS[post.platform]}</span>
    </Link>
  );
}

export function PostsHome({ user, brand, topics, fresh, canLook, withPictures, initialPosts, empty, saved }: { fresh: BrandIdeas | null; canLook: boolean; saved?: boolean; user: ShellUser; brand: BrandRef; topics: string[]; withPictures: boolean; initialPosts: PostRowVM[]; empty: boolean }) {
  const [notice, setNotice] = useState(saved);
  useEffect(() => {
    if (!saved) return;
    const url = new URL(location.href);
    url.searchParams.delete("saved");
    history.replaceState(history.state, "", url);
    const timer = setTimeout(() => setNotice(false), 5500);
    return () => clearTimeout(timer);
  }, [saved]);
  const [posts, setPosts] = useState(initialPosts);
  usePolling(posts.some(post => IN_PROGRESS.has(post.status)), () => api.listPosts(brand.id), value => setPosts(value.posts.map(toPostRowVM)), 4000);
  return (
    <StudioShell user={user} brand={brand} at="posts" pictures={posts.flatMap(post => post.cover ?? [])}>
      <main id="main" className="k-main butter-home" tabIndex={-1}>
        {notice && <p className="k-saved" role="status"><Icon name="check" size={16}/>Your work is saved to your account.</p>}
        <NewPost brand={brand} topics={topics} fresh={fresh} canLook={canLook} withPictures={withPictures} lastPlatform={posts[0]?.platform ?? null} posts={posts} empty={empty} />
        {posts.length > 0 && (
          <nav className="k-sec" aria-label="Your posts">
            <div className="k-sec-head"><h2>Recent posts</h2></div>
            <ul className="k-posts">{posts.map(post => <li key={post.id}><PostCard post={post} /></li>)}</ul>
          </nav>
        )}
      </main>
    </StudioShell>
  );
}
