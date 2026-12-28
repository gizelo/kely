"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_PLATFORM, PHOTO_ONLY_IDEA, PLATFORMS, type BrandIdeas, type Platform } from "../../../shared/studio";
import { api, messageOf, StudioRequestError } from "../client";
import { Icon, PLATFORM_ICON, type IconName } from "../icons";
import { usePlan } from "../plan";
import { PLATFORM_OPTIONS } from "../platform";
import { Select } from "../select";
import { StudioShell, type MenuBrand, type ShellUser } from "../shell";
import { Button, IconButton, Problem } from "../ui";
import { usePolling } from "../use-polling";
import { calendarDay, dayOf, isMaking, POST_STATUS_WORD, titleOf, toPostRowVM, type BrandRef, type PostRowVM } from "../view";
import { SourceLink } from "./cards";
import { PhotoInput, PhotoStrip, usePhotos } from "./photos";

const MAX_IDEA = 2000;
const MAX_IDEAS = 5;

type Idea = { idea: string; url?: string; ends?: string | null };

export function NewPost({ brand, topics, withPictures, lastPlatform, posts, empty, heading, pending, fresh, canLook }: {
  fresh?: BrandIdeas | null; canLook?: boolean; heading: ReactNode; pending?: boolean; brand: BrandRef; topics: string[]; withPictures: boolean; lastPlatform: Platform | null; posts: PostRowVM[]; empty: boolean }) {
  const openPlan = usePlan();
  const [text, setText] = useState("");
  const [platform, setPlatform] = useState<Platform>(lastPlatform ?? DEFAULT_PLATFORM);
  const [picked, setPicked] = useState<Idea | null>(null);
  const [queued, setQueued] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** The post exists, but not every photo or the message has reached it. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const [found, setFound] = useState(fresh ?? null);
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState("");
  const photos = usePhotos();
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const started = useRef(false);
  const key = `kely:brief:${brand.id}`;

  useEffect(() => { if (empty) field.current?.focus(); }, [empty]);
  useEffect(() => {
    try { setText(sessionStorage.getItem(key) ?? ""); } catch { /* Storage is optional. */ }
  }, [key]);
  useEffect(() => {
    if (!pending && queued) {
      setQueued(false);
      void start();
    }
  }, [queued, pending]);

  function say(next: string) {
    setText(next);
    setError("");
    try { if (next) sessionStorage.setItem(key, next); else sessionStorage.removeItem(key); } catch { /* In-memory only. */ }
  }
  const open = (postId: string) => window.location.assign(`/studio/post/${postId}`);

  async function start() {
    const said = text.trim();
    if (!said && !photos.photos.length) return setError("Tell me what’s new or add a photo.");
    if (busy || started.current) return;
    if (pending) return setQueued(true);
    started.current = true;
    setBusy(true);
    setError("");
    const withPhotos = photos.photos.length > 0;
    // The page belongs to the idea, not to other words typed over it.
    const url = picked && said.includes(picked.idea) ? picked.url : undefined;
    try {
      const { post } = await api.createPost({ brandId: brand.id, idea: said || PHOTO_ONLY_IDEA, platform, withPictures: withPhotos || withPictures, ...(url ? { url } : {}), ...(withPhotos ? { wait: true as const } : {}) });
      say("");
      setText(said);
      if (!withPhotos) return open(post.id);
      setWaiting(post.id);
      await sendPhotos(post.id, said);
    } catch (failure) {
      setBusy(false);
      started.current = false;
      if (failure instanceof StudioRequestError && failure.code === "trial_exhausted") return openPlan();
      setError(messageOf(failure));
    }
  }

  async function sendPhotos(postId: string, said: string) {
    setBusy(true);
    setError("");
    try {
      await api.sendMessage(postId, { text: "", assetIds: await photos.upload(postId, said) });
      open(postId);
    } catch (failure) {
      setBusy(false);
      setError(`Your post is saved, but the photo didn’t get through. ${messageOf(failure)}`);
    }
  }

  async function goOn(postId: string) {
    setBusy(true);
    const assetIds = photos.uploaded();
    try {
      // The idea already waits in the post; the server takes the same words as a sign to start on it.
      await api.sendMessage(postId, { text: assetIds.length ? "" : text.trim(), assetIds });
      open(postId);
    } catch (failure) {
      setBusy(false);
      setError(messageOf(failure));
    }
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

  const locked = queued || busy || Boolean(waiting);
  const used = new Set(posts.map(post => post.idea));
  const news: Idea[] = found?.items ?? [];
  const ideas = [...news, ...topics.map((idea): Idea => ({ idea }))].filter((item, index, all) => !used.has(item.idea) && all.findIndex(other => other.idea === item.idea) === index).slice(0, MAX_IDEAS);
  return (
    <section aria-label="New post">
      {heading}
      <form className="butter-input" onSubmit={event => { event.preventDefault(); void start(); }}
        onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!busy && !queued) void photos.pick(event.dataTransfer.files); }}>
        <textarea ref={field} aria-label="What’s new" value={text} placeholder="Tell me, send a photo, or ask me anything about your posts"
          disabled={locked} maxLength={MAX_IDEA} onChange={event => say(event.target.value)}
          onPaste={event => { if (event.clipboardData.files.length) { event.preventDefault(); void photos.pick(event.clipboardData.files); } }}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void start(); } }} />
        <PhotoStrip photos={photos} postId={waiting ?? undefined} disabled={busy || queued} />
        <div className="k-tools">
          <IconButton icon="plus" label="Add a photo" disabled={busy || queued} onClick={() => picker.current?.click()} />
          <PhotoInput photos={photos} input={picker} />
          <Select label="Post for" value={platform} options={PLATFORM_OPTIONS} disabled={locked} onChange={value => setPlatform(value as Platform)} />
          <span className="k-space" />
          {queued ? <Button small variant="plain" onClick={() => setQueued(false)}>Cancel</Button>
            : waiting && !busy ? <>
              {text.trim() && <Button small variant="plain" onClick={() => void goOn(waiting)}>Go on without it</Button>}
              {photos.photos.length > 0 && <Button small onClick={() => void sendPhotos(waiting, text.trim())}>Send again</Button>}
            </> : <Button type="submit" aria-label="Send" className="butter-send" busy={busy}><Icon name="back" /></Button>}
        </div>
      </form>
      {queued && <p className="k-small" role="status">I’ll start your post once I finish reading.</p>}
      {(error || photos.error) && <Problem small>{error || photos.error}</Problem>}
      {!locked && ideas.length > 0 && <div className="butter-ideas">
        <h2>{news.length ? "On your site and in the news" : "Ideas from your site"}</h2>
        <ul>{ideas.map(item => <li key={item.idea}>
          <button type="button" onClick={() => { setPicked(item); say(item.idea); field.current?.focus(); }}>{item.idea}</button>
          {item.url && <p>{item.ends && <span>Until {calendarDay(item.ends)}</span>}<SourceLink url={item.url} /><span suppressHydrationWarning>checked {dayOf(found!.checkedAt)}</span></p>}
        </li>)}</ul>
      </div>}
      {canLook && !locked && !pending && <div className="butter-look">
        {!found ? <Button variant="link" icon="globe" busy={looking} busyLabel="Looking at your site and the news…" onClick={() => void look()}>Look for news and offers</Button>
          : !news.length && <p className="k-small" role="status">I found nothing new on your site or in the news today.</p>}
        {lookError && <Problem small>{lookError}</Problem>}
      </div>}
    </section>
  );
}

const STATUS_ICON: Record<PostRowVM["status"], IconName> = { draft: "answer", questions_ready: "answer", variants_ready: "answer", text_final: "answer", generating: "pen", rendering: "slides", ready: "check", failed: "again" };

function PostCard({ post }: { post: PostRowVM }) {
  const working = isMaking(post);
  return (
    <Link className="k-post" href={`/studio/post/${post.id}`}>
      <span className="k-post-cover">
        <i><Icon name={PLATFORM_ICON[post.platform]} size={20} /></i>
        {post.cover ? <img src={post.cover} alt="" width={1080} height={1350} loading="lazy" /> : <span>{working ? <i className="k-spin" /> : <Icon name={STATUS_ICON[post.status]} size={34} />}</span>}
      </span>
      <b>{titleOf(post)}</b>
      <span className="k-post-state">{working ? <i className="k-spin" /> : <Icon name={STATUS_ICON[post.status]} size={18} />}{POST_STATUS_WORD[post.status]}</span>
      <span className="k-visually-hidden">, for {PLATFORMS[post.platform]}</span>
    </Link>
  );
}

export function PostsHome({ user, brand, brands, topics, fresh, canLook, withPictures, initialPosts, empty, saved }: { fresh: BrandIdeas | null; canLook: boolean; saved?: boolean; user: ShellUser; brand: BrandRef; brands: MenuBrand[]; topics: string[]; withPictures: boolean; initialPosts: PostRowVM[]; empty: boolean }) {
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
  usePolling(posts.some(post => isMaking(post)), () => api.listPosts(brand.id), value => setPosts(value.posts.map(toPostRowVM)), 4000);
  return (
    <StudioShell user={user} brand={brand} brands={brands} pictures={posts.flatMap(post => post.cover ?? [])}>
      <main id="main" className="k-main butter-home" tabIndex={-1}>
        {notice && <p className="k-saved" role="status"><Icon name="check" size={16}/>Your work is saved to your account.</p>}
        <NewPost brand={brand} topics={topics} fresh={fresh} canLook={canLook} withPictures={withPictures} lastPlatform={posts[0]?.platform ?? null} posts={posts} empty={empty}
          heading={<div className="butter-head">
            <h1>What’s new at {brand.name}?</h1>
            <Link className="k-round" href={`/studio/brand/${brand.id}`} aria-label={`${brand.name} settings`} title={`${brand.name} settings`}><Icon name="settings" /></Link>
          </div>} />
        {posts.length > 0 && (
          <nav className="k-sec" aria-label="Your posts">
            <div className="k-sec-head"><h2>Your posts</h2></div>
            <ul className="k-posts">{posts.map(post => <li key={post.id}><PostCard post={post} /></li>)}</ul>
          </nav>
        )}
      </main>
    </StudioShell>
  );
}
