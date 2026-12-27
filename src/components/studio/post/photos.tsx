"use client";

import { useRef, useState, type RefObject } from "react";
import { MAX_SENT_PHOTOS } from "../../../shared/studio";
import { api, isReadablePhoto, PHOTO_TYPES, UPLOAD_LIMIT_BYTES } from "../client";
import { IconButton } from "../ui";
import { FilePicture } from "./file-picture";

type Picked = { file: File; assetId?: string; share?: number };

/**
 * Photos chosen for a message. They are sent only with it; one that is already up keeps its id, so a second try never
 * sends it again.
 */
export function usePhotos() {
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [error, setError] = useState("");
  const latest = useRef(photos);
  const store = (next: Picked[]) => { latest.current = next; setPhotos(next); };
  const note = (file: File, change: Partial<Picked>) => store(latest.current.map(photo => (photo.file === file ? { ...photo, ...change } : photo)));

  async function pick(chosen: FileList | null) {
    const files = [...chosen ?? []];
    if (!files.length) return;
    setError("");
    for (const file of files) {
      if (!PHOTO_TYPES.split(",").includes(file.type)) return setError(`I can’t use ${file.name}. Choose a PNG, JPEG or WebP picture up to 10 MB.`);
      if (file.size > UPLOAD_LIMIT_BYTES) return setError(`${file.name} is larger than 10 MB.`);
      if (!await isReadablePhoto(file)) return setError(`${file.name} is damaged or isn’t really a picture. Try another file.`);
    }
    if (latest.current.length + files.length > MAX_SENT_PHOTOS) return setError(`Send up to ${MAX_SENT_PHOTOS} photos at a time.`);
    store([...latest.current, ...files.map(file => ({ file }))]);
  }

  function remove({ file, assetId }: Picked, postId?: string) {
    // Once uploaded it belongs to the post, where it would take a place and could reach a later picture.
    if (assetId && postId) void api.hidePostImage(postId, assetId).catch(() => undefined);
    setError("");
    store(latest.current.filter(photo => photo.file !== file));
  }

  async function upload(postId: string, said: string): Promise<string[]> {
    const ids: string[] = [];
    for (const { file, assetId } of latest.current) {
      if (assetId) { ids.push(assetId); continue; }
      note(file, { share: 0 });
      try {
        const { asset } = await api.uploadPostImage(postId, file, said, share => note(file, { share }));
        note(file, { assetId: asset.id, share: undefined });
        ids.push(asset.id);
      } catch (failure) {
        note(file, { share: undefined });
        throw failure;
      }
    }
    return ids;
  }

  return { photos, error, pick, remove, upload, uploaded: () => latest.current.flatMap(photo => photo.assetId ?? []), clear: () => { setError(""); store([]); } };
}
export type Photos = ReturnType<typeof usePhotos>;

export function PhotoInput({ photos, input }: { photos: Photos; input: RefObject<HTMLInputElement | null> }) {
  return <input ref={input} hidden multiple type="file" accept={PHOTO_TYPES} aria-label="Photos" onChange={event => { void photos.pick(event.target.files).finally(() => { event.target.value = ""; }); }} />;
}

export function PhotoStrip({ photos, postId, disabled }: { photos: Photos; postId?: string; disabled?: boolean }) {
  if (!photos.photos.length) return null;
  return (
    <ul className="post-attachments" aria-label="Photos to send">
      {photos.photos.map((photo, index) => {
        const { file, share } = photo;
        return (
          <li key={index}>
            <FilePicture file={file} alt="" />
            <div>
              <span>{file.name}</span>
              {share !== undefined && (share < 1 ? <progress max={1} value={share} aria-label={`Uploading ${file.name}`} /> : <small role="status">Looking at it…</small>)}
            </div>
            <IconButton label={`Remove ${file.name}`} icon="x" disabled={disabled} onClick={() => photos.remove(photo, postId)} />
          </li>
        );
      })}
    </ul>
  );
}
