"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { MAX_SENT_PHOTOS } from "../../../shared/studio";
import { api, isReadablePhoto, PHOTO_TYPES, UPLOAD_LIMIT_BYTES } from "../client";
import { Icon } from "../icons";
import { FilePicture } from "./file-picture";
import { GrowingText, IconButton, Problem } from "../ui";

export type SentPhotos = { count: number; upload: () => Promise<string[]> };
export type SendMessage = (message: string, photos: SentPhotos) => Promise<boolean>;

/**
 * An upload starts only on Send. A later request failure keeps the asset IDs for a retry without a second upload.
 * Choosing or removing a photo also calls `setDraft`, so the parent drops what it asked about the earlier message.
 * `lead` is the start of a sentence the owner finishes; `sent` hides what is already shown in the conversation.
 */
export function Composer({ postId, busy, onSend, label, action, limit, draft, setDraft, hint, lead, sent = false, allowPhoto = true }: {
  postId: string; busy: boolean; onSend: SendMessage; label: string; action: string;
  limit: number; draft: string; setDraft: (value: string) => void; hint?: ReactNode; lead?: string; sent?: boolean; allowPhoto?: boolean;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const uploaded = useRef(new Map<File, string>());

  // Each question brings its own field; a keyboard user goes on typing in it. On a phone this would open the keyboard.
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body && matchMedia("(pointer: fine)").matches) field.current?.focus({ preventScroll: true });
  }, []);

  // In one column a hint makes the reply taller than the space under the preview, which would push the field off the screen.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (hint) form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [Boolean(hint)]);

  async function pick(chosen: FileList | null) {
    const next = [...chosen ?? []];
    if (!next.length || busy || !allowPhoto) return;
    if (files.length + next.length > MAX_SENT_PHOTOS) return setError(`Send up to ${MAX_SENT_PHOTOS} photos at a time.`);
    const readable = await Promise.all(next.map(file => PHOTO_TYPES.split(",").includes(file.type) && file.size <= UPLOAD_LIMIT_BYTES && isReadablePhoto(file)));
    if (readable.includes(false)) return setError("I can’t open that file. Choose a PNG, JPEG or WebP image up to 10 MB.");
    setError("");
    setDraft(draft);
    setFiles([...files, ...next]);
  }

  function unpick(file: File) {
    // Once uploaded it belongs to the post, where it would take a place and could reach a later design.
    const assetId = uploaded.current.get(file);
    if (assetId) void api.hidePostImage(postId, assetId).catch(() => undefined);
    uploaded.current.delete(file);
    setDraft(draft);
    setFiles(files.filter(item => item !== file));
  }

  const empty = !draft.trim() && !files.length;
  async function send() {
    if (busy || empty) return;
    setError("");
    const text = draft.trim();
    const upload = async () => {
      const ids: string[] = [];
      for (const file of files) {
        const id = uploaded.current.get(file) ?? (await api.uploadPostImage(postId, file, text)).asset.id;
        uploaded.current.set(file, id);
        ids.push(id);
      }
      return ids;
    };
    if (await onSend(text, { count: files.length, upload })) {
      setDraft("");
      setFiles([]);
      uploaded.current.clear();
    }
  }

  return (
    <div className="post-compose">
      {hint}
      {error && <Problem small>{error}</Problem>}
      <form ref={form} className="post-field" onSubmit={event => { event.preventDefault(); void send(); }}
        onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void pick(event.dataTransfer.files); }}>
        {lead && <p className="post-lead" id="post-lead">{lead}…</p>}
        {!sent && files.map((file, index) => <div className="post-attachment" key={index}>
          <FilePicture file={file} alt="Attached photo" />
          <span>{file.name}</span>
          <IconButton label="Remove photo" icon="x" disabled={busy} onClick={() => unpick(file)} />
        </div>)}
        <div>
          {allowPhoto && <>
            <input ref={input} hidden multiple type="file" accept={PHOTO_TYPES} onChange={event => { void pick(event.target.files).finally(() => { event.target.value = ""; }); }} />
            <IconButton icon="plus" label="Add a photo" disabled={busy} onClick={() => input.current?.click()} />
          </>}
          <GrowingText fieldRef={field} placeholder={lead ? "Finish the sentence…" : `${label}…`} aria-label={label} aria-describedby={lead ? "post-lead" : undefined} value={sent ? "" : draft} maxLength={limit} readOnly={busy}
            onPaste={event => { if (event.clipboardData.files.length) { event.preventDefault(); void pick(event.clipboardData.files); } }}
            onChange={event => { setDraft(event.target.value); setError(""); }}
            onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
          <button type="submit" className="post-send" disabled={busy || empty} title={action} aria-label={action}>
            {busy ? <span className="k-spin" aria-hidden="true" /> : <Icon name="back" />}
          </button>
        </div>
      </form>
    </div>
  );
}
