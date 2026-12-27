"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Problem } from "../ui";
import { isOpen, threadOf, type PostVM, type ThreadEntry } from "../view";
import { Card, Pictures, type CardActions } from "./cards";

function Said({ entry, post }: { entry: ThreadEntry; post: PostVM }) {
  const own = entry.author === "owner";
  if (!entry.text && !entry.assetIds.length) return null;
  return (
    <div className={own ? "post-bubble" : "post-said"}>
      <span className="k-visually-hidden">{own ? "You: " : "Kely: "}</span>
      <Pictures post={post} assetIds={entry.assetIds} />
      {entry.text && <p>{entry.text}</p>}
      {entry.undone && <p className="post-hint">Undone</p>}
    </div>
  );
}

const oneColumn = () => matchMedia("(max-width: 800px)").matches;

/** Everything said about one post. `cover` stands in for the conversation, whose field keeps its words meanwhile. */
export function Conversation({ post, busy, error, composer, cover, ...actions }: CardActions & { post: PostVM; busy: boolean; error: string; composer: ReactNode; cover?: ReactNode }) {
  const log = useRef<HTMLDivElement>(null);
  const covering = useRef<HTMLDivElement>(null);
  const thread = threadOf(post);
  const last = thread.at(-1)?.key;
  const opened = useRef(false);

  const toEnd = () => { if (log.current) log.current.scrollTop = log.current.scrollHeight; };
  useLayoutEffect(() => {
    toEnd();
    // In one column the page itself scrolls. A finished post is what an owner came back for, so it stays in view on arrival.
    if (oneColumn() && (opened.current || post.status !== "ready")) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: opened.current ? "smooth" : "auto" });
    opened.current = true;
  }, [last, post.thinking, error]);
  const covered = Boolean(cover);
  const wasCovered = useRef(false);
  useEffect(() => {
    if (covered) {
      covering.current?.focus({ preventScroll: true });
      covering.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (wasCovered.current) log.current?.focus({ preventScroll: true });
    wasCovered.current = covered;
  }, [covered]);

  return (
    <section className="post-conversation" aria-label="Conversation with Kely">
      {post.canned && <span className="post-canned" role="note" title="This server uses placeholder text and pictures. No AI model was called.">Sample output · AI off</span>}
      {cover && <div className="post-signup" ref={covering} tabIndex={-1}>{cover}</div>}
      <div className="post-log" ref={log} tabIndex={0} role="log" aria-label="Messages" hidden={covered}
        onLoadCapture={() => { const box = log.current; if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 400) toEnd(); }}>
        {thread.map(entry => (
          <div className="post-entry" key={entry.key} data-author={entry.author}>
            <Said entry={entry} post={post} />
            {entry.card && <Card {...actions} post={post} messageId={entry.key} card={entry.card} open={isOpen(post, entry.key)} busy={busy} />}
          </div>
        ))}
        {post.thinking && <p className="post-thinking">Kely is looking<span aria-hidden="true"><i /><i /><i /></span></p>}
        {error && <Problem small>{error}</Problem>}
      </div>
      <div className="post-compose-slot" hidden={covered}>{composer}</div>
    </section>
  );
}
