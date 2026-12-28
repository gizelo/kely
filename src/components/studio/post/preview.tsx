"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { isPlan, PLATFORMS, type Platform, type PostResponse } from "../../../shared/studio";
import { api } from "../client";
import { Icon, PLATFORM_ICON } from "../icons";
import { PLATFORM_OPTIONS } from "../platform";
import { Popover } from "../select";
import { BrandMark, Button, GrowingText, IconButton, Modal, Problem } from "../ui";
import { gapsIn, isMaking, makingLine, thingsToCheck, type BrandRef, type PostVM } from "../view";
import { copyText, downloadFile, downloadsFor } from "./export";

/** Runs one write and shows what came back; the message of a failure, or "" when it worked. */
export type Write = (work: () => Promise<PostResponse>) => Promise<string>;

const slideName = (index: number, count: number) => (count > 1 ? `Picture ${index + 1} of ${count}` : "Picture");

function Carousel({ post, current, onStep, enlarge }: { post: PostVM; current: number; onStep: (amount: number) => void; enlarge?: () => void }) {
  const touch = useRef<{ x: number; y: number } | null>(null);
  const slides = post.slides!;
  const count = slides.assetIds.length;
  const url = post.assets.find(asset => asset.id === slides.assetIds[current])?.url;
  const name = slideName(current, count);
  const words = isPlan(slides) ? "" : slides.texts[current]?.join(" ");
  const image = url ? <img src={url} alt={words ? `${name}. ${words}` : name} width={1080} height={1350} /> : <p>This picture is unavailable.</p>;
  return (
    <div className="post-carousel"
      onTouchStart={event => { const finger = event.touches[0]; touch.current = event.touches.length === 1 ? { x: finger.clientX, y: finger.clientY } : null; }}
      onTouchEnd={event => {
        if (!touch.current) return;
        const finger = event.changedTouches[0];
        const dx = finger.clientX - touch.current.x;
        if (Math.abs(dx) > Math.max(50, Math.abs(finger.clientY - touch.current.y) * 1.5)) onStep(dx < 0 ? 1 : -1);
        touch.current = null;
      }}>
      {enlarge ? <button className="post-zoom" type="button" onClick={enlarge} title="View full size" aria-label={`Enlarge: ${words ? `${name}. ${words}` : name}`}
        onKeyDown={event => {
          if (event.key === "ArrowLeft") onStep(-1);
          if (event.key === "ArrowRight") onStep(1);
        }}>{image}</button> : image}
      {count > 1 && <>
        <span aria-live="polite" aria-atomic="true">{current + 1}/{count}</span>
        <IconButton label="Previous picture" icon="left" onClick={() => onStep(-1)} />
        <IconButton label="Next picture" icon="right" onClick={() => onStep(1)} />
      </>}
      {post.status === "rendering" && <p className="post-over" role="status"><span className="k-spin" aria-hidden="true" />{makingLine(post)}…</p>}
    </div>
  );
}

function Caption({ post, disabled, write, notify, editing, setEditing }: { post: PostVM; disabled: boolean; write: Write; notify: (message: string) => void; editing: boolean; setEditing: (on: boolean) => void }) {
  const caption = post.finalText ?? "";
  // Words typed over a caption that has changed since are not offered again.
  const [edited, setEdited] = useState<{ of: string; text: string } | null>(null);
  const [full, setFull] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [clipped, setClipped] = useState(false);
  const shown = useRef<HTMLSpanElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const text = edited?.of === caption ? edited.text : caption;
  useEffect(() => { if (editing) field.current?.focus(); }, [editing]);
  useEffect(() => { if (!full && shown.current) setClipped(shown.current.scrollHeight > shown.current.clientHeight + 2); }, [caption, full, editing]);

  function close() { setEditing(false); setEdited(null); setError(""); }
  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (saving || !text.trim()) return;
    if (text.trim() === caption) return close();
    if (gapsIn(text).length) return setError("Fill in or remove the part in square brackets first.");
    setSaving(true);
    const problem = await write(() => api.updateText(post.id, text.trim(), caption));
    setSaving(false);
    if (problem) return setError(problem);
    close();
    notify("Caption saved");
  }

  if (editing) return (
    <form className="post-caption-edit" onSubmit={event => void save(event)}>
      <GrowingText fieldRef={field} aria-label="Caption" readOnly={saving} maxLength={10000} value={text}
        onChange={event => { setEdited({ of: caption, text: event.target.value }); setError(""); }}
        onKeyDown={event => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); }
          if (event.key === "Escape" && text === caption) close();
        }} />
      {error && <Problem small>{error}</Problem>}
      <div className="post-form-actions">
        <Button variant="link" disabled={saving} onClick={close}>Cancel</Button>
        <Button type="submit" small busy={saving} disabled={!text.trim() || text.trim() === caption}>Save</Button>
      </div>
    </form>
  );
  return (
    <div className="post-caption">
      <button type="button" disabled={disabled} title="Click to edit the caption" onClick={() => setEditing(true)}>
        <span className="k-visually-hidden">Edit the caption: </span>
        <span ref={shown} className={full ? undefined : "is-short"}>{full ? caption : caption.replace(/\s+/gu, " ")}</span>
        <Icon name="pen" size={16} />
      </button>
      {(clipped || full) && <Button variant="link" aria-expanded={full} onClick={() => setFull(!full)}>{full ? "Less" : "More"}</Button>}
    </div>
  );
}

/** The words painted on the pictures, as fields. The server compares them with what is there and repaints only what differs. */
function WordsEditor({ post, texts, current, write, close, notify }: { post: PostVM; texts: string[][]; current: number; write: Write; close: () => void; notify: (message: string) => void }) {
  const [words, setWords] = useState(texts);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.querySelector("textarea")?.focus(); }, [current]);
  const changed = JSON.stringify(words) !== JSON.stringify(texts);
  const shown = words[current] ?? [];
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !changed) return;
    setSaving(true);
    const problem = await write(() => api.render(post.id, { texts: words.map((slide, at) => slide.map((text, index) => (text === texts[at][index] ? text : text.trim()))) }));
    setSaving(false);
    if (problem) return setError(problem);
    notify("Changing the words on the picture");
    close();
  }
  return (
    <form ref={form} className="post-words" aria-label="Words on the picture" onSubmit={event => void save(event)}>
      <h2>Words on the picture</h2>
      {texts.length > 1 && <p className="post-hint">{slideName(current, texts.length)}. Use the arrows to reach the others.</p>}
      {shown.map((text, index) => texts[current][index].trim() && (
        <GrowingText key={`${current}-${index}`} className="k-textarea" aria-label={`Words ${index + 1}, now “${texts[current][index].trim()}”`} maxLength={400} readOnly={saving} value={text}
          onChange={event => { setError(""); setWords(words.map((slide, at) => (at === current ? slide.map((old, position) => (position === index ? event.target.value.replace(/\n/gu, " ") : old)) : slide))); }} />
      ))}
      <p className="post-hint">Only the words you change are painted again. The rest of the picture stays as it is.</p>
      {error && <Problem small>{error}</Problem>}
      <div className="post-form-actions">
        <Button variant="link" disabled={saving} onClick={close}>Cancel</Button>
        <Button type="submit" small busy={saving} disabled={!changed}>Change the words</Button>
      </div>
    </form>
  );
}

/** This post on every network it was made for. */
export function Versions({ post }: { post: PostVM }) {
  if (!post.versions.length) return null;
  return (
    <nav className="post-versions" aria-label="This post on other networks">
      <span aria-current="page"><Icon name={PLATFORM_ICON[post.platform]} size={17} />{PLATFORMS[post.platform]}</span>
      {post.versions.map(({ id, platform }) => <Link key={id} href={`/studio/post/${id}`}><Icon name={PLATFORM_ICON[platform]} size={17} />{PLATFORMS[platform]}</Link>)}
    </nav>
  );
}

type PreviewProps = {
  post: PostVM; brand: BrandRef; busy: boolean; write: Write; notify: (message: string) => void;
  current: number; setCurrent: (index: number) => void; onDownload: () => void; makeVersion: (platform: Platform) => void;
};

export function Preview({ post, brand, busy, write, notify, current, setCurrent, onDownload, makeVersion }: PreviewProps) {
  const [large, setLarge] = useState(false);
  const [editing, setEditing] = useState<"caption" | "words" | null>(null);
  const [opened, setOpened] = useState(false);
  const [exporting, setExporting] = useState(false);
  const slides = post.slides!;
  const caption = post.finalText ?? "";
  const count = slides.assetIds.length;
  const { main, more, how } = downloadsFor(post, count);
  const ready = post.status === "ready" && Boolean(caption) && !gapsIn(caption).length;
  const move = (amount: number) => setCurrent((current + count + amount) % count);
  const texts = isPlan(slides) ? [] : slides.texts;
  const { faults, notes } = thingsToCheck(slides.checks);
  const missing = PLATFORM_OPTIONS.filter(({ value }) => value !== post.platform && !post.versions.some(version => version.platform === value));

  async function download(event: MouseEvent<HTMLAnchorElement>) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!ready || exporting) return;
    setExporting(true);
    try {
      await downloadFile(event.currentTarget.href);
      onDownload();
    } catch { notify("Download failed. Please try again."); }
    finally { setExporting(false); }
  }
  const downloadButton = (label: ReactNode) => (ready && !exporting ? <a className="k-btn" href={main.href} download title={how} onClick={download}>{label}</a>
    : <Button busy={exporting} busyLabel="Preparing…" disabled>{label}</Button>);

  return (
    <div className={`post-preview${opened ? " is-open" : ""}${editing === "words" ? " is-words" : ""}`} aria-busy={isMaking(post)}>
      <Versions post={post} />
      <div className="post-mini">
        <img src={post.assets.find(asset => asset.id === slides.assetIds[0])?.url} alt="" />
        <div>
          <b>{isMaking(post) ? `${makingLine(post)}…` : `Ready for ${PLATFORMS[post.platform]}`}</b>
          <Button variant="plain" onClick={() => setOpened(true)}>Open</Button>
          {downloadButton("Download")}
        </div>
      </div>
      <div className="post-shown">
        <article className="post-social" aria-label={`Your post for ${PLATFORMS[post.platform]}`}>
          <div className="post-byline">
            <BrandMark brand={brand} size={32} />
            <b>{brand.name}</b>
            <Icon name={PLATFORM_ICON[post.platform]} size={19} />
            <Popover label="Other formats" align="right" disabled={!ready || exporting} className="post-formats"
              trigger={<svg width="20" height="6" viewBox="0 0 20 6" fill="currentColor" aria-hidden="true">
                {[3, 10, 17].map(cx => <circle key={cx} cx={cx} cy="3" r="2" />)}
              </svg>}>
              <p>{how}</p>
              {more.map(item => <a href={item.href} download key={item.href} onClick={download}><Icon name="download" size={16} />{item.label}</a>)}
            </Popover>
          </div>
          <Carousel post={post} current={current} onStep={move} enlarge={() => setLarge(true)} />
          {count > 1 && <div className="post-dots" aria-hidden="true">
            {slides.assetIds.map((id, index) => <i key={id} className={index === current ? "is-current" : ""} />)}
          </div>}
          <Caption post={post} disabled={!ready || busy} write={write} notify={notify} editing={editing === "caption"} setEditing={on => setEditing(on ? "caption" : null)} />
        </article>
        {editing === "words" && <WordsEditor post={post} texts={texts} current={current} write={write} close={() => setEditing(null)} notify={notify} />}
      </div>
      {slides.problem && <Problem small>I kept the earlier picture. {slides.problem.message}</Problem>}
      {!isMaking(post) && faults.length > 0 && <Problem small live={false}>Look closely before you post. {faults.slice(0, 2).join(" ")}</Problem>}
      {!isMaking(post) && notes.length > 0 && <p className="post-hint post-notes">{notes.slice(0, 3).join(" ")}</p>}
      <div className="post-deliver">
        <Button variant="plain" disabled={!ready} onClick={async () => {
          if (await copyText(caption)) notify("Caption copied");
          else { setEditing("caption"); notify("Select the caption to copy it."); }
        }}>Copy caption</Button>
        {texts.some(slide => slide.some(text => text.trim())) && editing !== "words" && <Button variant="plain" disabled={!ready || busy} onClick={() => setEditing("words")}>Edit words</Button>}
        {downloadButton(main.label)}
      </div>
      {ready && missing.length > 0 && <div className="post-more">
        {missing.map(({ value, label, icon }) => <Button key={value} variant="link" icon={icon} disabled={busy} onClick={() => makeVersion(value)}>Make it for {label}</Button>)}
        {post.trial && <span className="post-hint">Counts as another post</span>}
      </div>}
      <Button variant="link" className="post-fold" onClick={() => setOpened(false)}>Close the post</Button>
      {large && <Modal label={slideName(current, count)} close={() => setLarge(false)} onStep={move}><Carousel post={post} current={current} onStep={move} /></Modal>}
    </div>
  );
}
