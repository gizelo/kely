"use client";

import { useEffect, useRef, useState } from "react";
import { messageOf } from "../client";
import { Icon } from "../icons";
import { GrowingText, IconButton, Problem } from "../ui";
import { useStored } from "../use-stored";
import { PhotoInput, PhotoStrip, usePhotos } from "./photos";

const MAX_MESSAGE = 2000;

/** The one field an owner talks to Kely in. The words and photos stay in it until they have arrived. */
export function Composer({ postId, placeholder, onSend }: { postId: string; placeholder: string; onSend: (text: string, assetIds: string[]) => Promise<void> }) {
  const [draft, setDraft] = useStored(`kely:message:${postId}`);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const photos = usePhotos();
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // On a phone this would open the keyboard over the post.
  useEffect(() => { if (document.activeElement === document.body && matchMedia("(pointer: fine)").matches) field.current?.focus({ preventScroll: true }); }, []);

  const empty = !draft.trim() && !photos.photos.length;
  async function send() {
    if (sending || empty) return;
    const text = draft.trim();
    setSending(true);
    setError("");
    try {
      await onSend(text, await photos.upload(postId, text));
      setDraft("");
      photos.clear();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="post-compose">
      {(error || photos.error) && <Problem small>{error || photos.error}</Problem>}
      <form className="post-field" onSubmit={event => { event.preventDefault(); void send(); }}
        onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!sending) void photos.pick(event.dataTransfer.files); }}>
        <PhotoStrip photos={photos} postId={postId} disabled={sending} />
        <div>
          <PhotoInput photos={photos} input={picker} />
          <IconButton icon="plus" label="Add a photo" disabled={sending} onClick={() => picker.current?.click()} />
          <GrowingText fieldRef={field} placeholder={placeholder} aria-label="Message to Kely" value={draft} maxLength={MAX_MESSAGE} readOnly={sending}
            onPaste={event => { if (event.clipboardData.files.length) { event.preventDefault(); void photos.pick(event.clipboardData.files); } }}
            onChange={event => { setDraft(event.target.value); setError(""); }}
            onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
          <button type="submit" className="post-send" disabled={sending || empty} title="Send" aria-label="Send">
            {sending ? <span className="k-spin" aria-hidden="true" /> : <Icon name="back" />}
          </button>
        </div>
      </form>
    </div>
  );
}
