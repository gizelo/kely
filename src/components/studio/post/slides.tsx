"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { isDesign, platformSchema } from "../../../shared/studio";
import { api } from "../client";
import { Icon, PLATFORM_ICON } from "../icons";
import { PLATFORM_OPTIONS } from "../platform";
import { Popover, Select } from "../select";
import { BrandMark, Button, IconButton, Problem } from "../ui";
import { useStored } from "../use-stored";
import { gapsIn, type PostVM } from "../view";
import { copyText, downloadFile, downloadsFor } from "./export";
import type { PostStageProps } from "./post-screen";

const channels = PLATFORM_OPTIONS.map(option => ({ ...option, icon: PLATFORM_ICON[option.value] }));

function Modal({ label, close, children, busy, onStep }: {
  label: string; close: () => void; children: ReactNode; busy?: boolean; onStep?: (amount: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Closed before it leaves the page, the dialog gives the focus back to the button that opened it.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector("textarea")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog className={onStep ? "post-dialog is-image" : "post-dialog"} aria-label={label} ref={ref}
      onCancel={event => { event.preventDefault(); if (!busy) close(); }}
      onClick={event => { if (!busy && event.target === ref.current) close(); }}
      onKeyDown={event => {
        if (event.key === "ArrowLeft") onStep?.(-1);
        if (event.key === "ArrowRight") onStep?.(1);
      }}>
      <div>
        <header><h2>{label}</h2><IconButton icon="x" label="Close" disabled={busy} onClick={close} /></header>
        {children}
      </div>
    </dialog>
  );
}

function CaptionEditor({ post, update, text, setText, close, cancel, saved }: Pick<PostStageProps, "post" | "update"> & {
  text: string; setText: (text: string) => void; close: () => void; cancel: () => void; saved: () => void;
}) {
  const invalid = gapsIn(text).length > 0;
  const canSave = !update.busy && !invalid && text.trim() && text.trim() !== post.finalText;
  const save = async () => {
    if (canSave && await update.run(() => api.updateText(post.id, text.trim(), post.finalText ?? undefined))) saved();
  };
  return (
    <Modal label="Edit caption" close={close} busy={update.busy}>
      <textarea id="post-text" aria-label="Caption" readOnly={update.busy} maxLength={10000} value={text}
        onChange={event => setText(event.target.value)} onKeyDown={event => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); }
        }} />
      {invalid && <Problem small>Remove the missing detail before saving.</Problem>}
      {update.error && <Problem small>{update.error}</Problem>}
      <div className="post-dialog-actions">
        <Button variant="link" disabled={update.busy} onClick={cancel}>Cancel</Button>
        <Button busy={update.busy} disabled={!canSave} aria-label="Save caption only" onClick={() => void save()}>Save caption</Button>
      </div>
    </Modal>
  );
}

function Carousel({ post, current, onStep, enlarge }: { post: PostVM; current: number; onStep: (amount: number) => void; enlarge?: () => void }) {
  const touch = useRef<{ x: number; y: number } | null>(null);
  const design = post.slides!;
  const count = design.assetIds.length;
  const url = post.assets.find(asset => asset.id === design.assetIds[current])?.url;
  const number = `Slide ${current + 1} of ${count}`;
  const alt = isDesign(design) ? design.texts[current]?.join(" ") : null;
  const image = url ? <img src={url} alt={alt ? `${number}. ${alt}` : number} width={1080} height={1350} /> : <p>Slide unavailable</p>;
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
      {enlarge ? <button className="post-zoom" type="button" onClick={enlarge} title="View full size" aria-label={`Enlarge slide ${current + 1} of ${count}`}
        onKeyDown={event => {
          if (event.key === "ArrowLeft") onStep(-1);
          if (event.key === "ArrowRight") onStep(1);
        }}>{image}</button> : image}
      {count > 1 && <>
        <span aria-live="polite" aria-atomic="true">{current + 1}/{count}</span>
        <IconButton label="Previous slide" icon="left" onClick={() => onStep(-1)} />
        <IconButton label="Next slide" icon="right" onClick={() => onStep(1)} />
      </>}
    </div>
  );
}

type PreviewProps = PostStageProps & {
  current: number; setPosition: (index: number) => void; onDownload: () => void; notify: (message: string) => void;
};

export function Preview({ post, brand, update, current, setPosition, onDownload, notify }: PreviewProps) {
  const [picked, setPicked] = useStored(`kely:channel:${post.id}`);
  const channel = platformSchema.safeParse(picked).data ?? post.platform;
  const [open, setOpen] = useState<"art" | "caption" | null>(null);
  const [exporting, setExporting] = useState(false);
  const caption = post.finalText ?? "";
  // Closing the editor by accident keeps the words. They are dropped on the next opening if the caption has changed since.
  const [edited, setEdited] = useState<{ of: string; text: string } | null>(null);
  const editCaption = () => {
    if (edited?.of !== caption) setEdited(null);
    setOpen("caption");
  };
  const count = post.slides!.assetIds.length;
  const { main, more, how } = downloadsFor({ ...post, platform: channel }, count);
  const ready = post.status === "ready" && caption && !gapsIn(caption).length && !update.busy;
  const move = (amount: number) => setPosition((current + count + amount) % count);
  const carousel = { post, current, onStep: move };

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

  return (
    <div className="post-preview" aria-busy={post.status === "rendering"}>
      <Select className="post-channel" label="Preview and download for" value={channel} options={channels}
        onChange={setPicked} />
      <article className="post-social">
        <div className="post-byline">
          <BrandMark brand={brand} size={32} />
          <b>{brand.name}</b>
          <Popover label="Other formats" align="right" disabled={!ready || exporting} className="post-formats"
            trigger={<svg width="20" height="6" viewBox="0 0 20 6" fill="currentColor" aria-hidden="true">
              {[3, 10, 17].map(cx => <circle key={cx} cx={cx} cy="3" r="2" />)}
            </svg>}>
            <p>{how}</p>
            {more.map(item => <a href={item.href} download key={item.href} onClick={download}><Icon name="download" size={16} />{item.label}</a>)}
          </Popover>
        </div>
        <Carousel {...carousel} enlarge={() => setOpen("art")} />
        {count > 1 && <div className="post-dots" aria-hidden="true">
          {post.slides!.assetIds.map((id, index) => <i key={id} className={index === current ? "is-current" : ""} />)}
        </div>}
        <button className="post-caption" type="button" disabled={!ready} aria-label="Edit caption" title="Read or edit the caption" onClick={editCaption}>
          <span>{caption.replace(/\s+/gu, " ")}</span><Icon name="pen" size={17} />
        </button>
      </article>
      <div className="post-deliver">
        <Button variant="plain" disabled={!ready} onClick={async () => {
          if (await copyText(caption)) notify("Caption copied");
          else { editCaption(); notify("Select the caption to copy it."); }
        }}>Copy caption</Button>
        {ready && !exporting ? <a className="k-btn" href={main.href} download title={how} onClick={download}>{main.label}</a>
          : <Button busy={exporting} busyLabel="Preparing…" disabled>{main.label}</Button>}
      </div>
      {open === "art" && <Modal label="Full size" close={() => setOpen(null)} onStep={move}><Carousel {...carousel} /></Modal>}
      {open === "caption" && <CaptionEditor post={post} update={update} text={edited?.text ?? caption} setText={text => setEdited({ of: caption, text })}
        close={() => setOpen(null)} cancel={() => { setEdited(null); setOpen(null); }} saved={() => { setEdited(null); setOpen(null); notify("Caption saved"); }} />}
    </div>
  );
}
