"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, isReadablePhoto, PHOTO_TYPES, UPLOAD_LIMIT_BYTES } from "../client";
import { Icon } from "../icons";
import { GrowingText, IconButton, Problem } from "../ui";

export type SendMessage = (message: string, upload?: () => Promise<string>) => Promise<boolean>;

/**
 * An upload starts only on Send. A later request failure keeps its asset ID for a retry without a second upload.
 * `lead` is the start of a sentence the owner finishes; `sent` hides what is already shown in the conversation.
 */
export function Composer({ postId, busy, onSend, label, action, limit, draft, setDraft, hint, lead, sent = false, allowPhoto = true }: {
  postId: string; busy: boolean; onSend: SendMessage; label: string; action: string;
  limit: number; draft: string; setDraft: (value: string) => void; hint?: ReactNode; lead?: string; sent?: boolean; allowPhoto?: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const uploaded = useRef<string | null>(null);

  useEffect(() => {
    if (!file) return setPreview("");
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Each question brings its own field; a keyboard user goes on typing in it. On a phone this would open the keyboard.
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body && matchMedia("(pointer: fine)").matches) field.current?.focus({ preventScroll: true });
  }, []);

  // In one column a hint makes the reply taller than the space under the preview, which would push the field off the screen.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (hint) form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [Boolean(hint)]);

  async function pick(next: File | undefined) {
    if (!next || busy || !allowPhoto) return;
    if (!PHOTO_TYPES.split(",").includes(next.type) || next.size > UPLOAD_LIMIT_BYTES || !await isReadablePhoto(next)) {
      return setError("I can’t open that file. Choose a PNG, JPEG or WebP image up to 10 MB.");
    }
    setError("");
    uploaded.current = null;
    setFile(next);
  }

  function unpick() {
    // Once uploaded it belongs to the post, where it would take a place and could reach a later design.
    if (uploaded.current) void api.hidePostImage(postId, uploaded.current).catch(() => undefined);
    uploaded.current = null;
    setFile(null);
  }

  const empty = !draft.trim() && !file;
  async function send() {
    if (busy || empty) return;
    setError("");
    const upload = file ? async () => {
      if (!uploaded.current) uploaded.current = (await api.uploadPostImage(postId, file)).asset.id;
      return uploaded.current;
    } : undefined;
    if (await onSend(draft.trim(), upload)) {
      setDraft("");
      setFile(null);
      uploaded.current = null;
    }
  }

  return (
    <div className="post-compose">
      {hint}
      {error && <Problem small>{error}</Problem>}
      <form ref={form} className="post-field" onSubmit={event => { event.preventDefault(); void send(); }}
        onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void pick(event.dataTransfer.files[0]); }}>
        {lead && <p className="post-lead" id="post-lead">{lead}…</p>}
        {file && !sent && <div className="post-attachment">
          {preview && <img src={preview} alt="Attached photo" />}
          <span>{file.name}</span>
          <IconButton label="Remove photo" icon="x" disabled={busy} onClick={unpick} />
        </div>}
        <div>
          {allowPhoto && <>
            <input ref={input} hidden type="file" accept={PHOTO_TYPES} onChange={event => { void pick(event.target.files?.[0]); event.target.value = ""; }} />
            <IconButton icon="plus" label="Add a photo" disabled={busy} onClick={() => input.current?.click()} />
          </>}
          <GrowingText fieldRef={field} placeholder={lead ? "Finish the sentence…" : `${label}…`} aria-label={label} aria-describedby={lead ? "post-lead" : undefined} value={sent ? "" : draft} maxLength={limit} readOnly={busy}
            onPaste={event => { if (event.clipboardData.files.length) { event.preventDefault(); void pick(event.clipboardData.files[0]); } }}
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
