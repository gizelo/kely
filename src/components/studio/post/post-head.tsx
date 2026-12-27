"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Problem } from "../ui";
import { finishedSentence, type PostVM } from "../view";
import type { PostStageProps } from "./post-screen";

/** A request on its way: its words come from the field, its photos from the post once they are uploaded. */
export type PendingRequest = { text: string; photos: number };

function History({ post, pending }: { post: PostVM; pending?: PendingRequest | null }) {
  const { changes } = post;
  const written = post.variants[0]?.createdAt;
  const loose = post.assets.filter(asset => asset.kind === "photo" && !asset.meta.hidden && !asset.meta.from && !changes.some(change => change.assetIds?.includes(asset.id)));
  const early = loose.filter(asset => !written || asset.createdAt < written);
  const photos = early.filter(asset => !asset.meta.replyTo);
  const sent = pending?.photos ? loose.filter(asset => !early.includes(asset)).slice(-pending.photos) : [];
  const noted = (asset: PostVM["assets"][number]) => asset.meta.reads ? `I read this in your photo, please check it: ${asset.meta.reads}`
    : asset.meta.use === "example" ? "I’ll take your picture as an example of the look and won’t put it on a slide." : null;
  const photoOnly = photos.length && post.idea === "Create a post about the attached photo. Ask me about any details you need.";
  return (
    <>
      <div className="post-bubble">
        {photos.map(photo => <img src={photo.url} key={photo.id} alt={photo.meta.label || "Your photo"} />)}
        {!photoOnly && post.idea}
      </div>
      {photos.map(photo => noted(photo) && <p key={photo.id}>{noted(photo)}</p>)}
      {post.questions.map(question => {
        const answer = post.answers.find(item => item.questionId === question.id);
        const said = answer && !answer.skipped ? answer.answer : "";
        const replies = early.filter(asset => asset.meta.replyTo === question.id);
        return said || replies.length ? (
          <Fragment key={question.id}>
            <p>{question.question}</p>
            <div className="post-bubble">
              {replies.map(photo => <img src={photo.url} key={photo.id} alt={photo.meta.label || "Your photo"} />)}
              {said && finishedSentence(question, said)}
            </div>
            {replies.map(photo => noted(photo) && <p key={photo.id}>{noted(photo)}</p>)}
          </Fragment>
        ) : null;
      })}
      {changes.map(({ request, result, assetIds, undone }, index) => {
        const images = post.assets.filter(asset => assetIds?.includes(asset.id) && !asset.meta.hidden);
        return (
          <Fragment key={index}>
            {(request || images.length > 0) && <div className="post-bubble">{images.map(image => <img src={image.url} key={image.id} alt={image.meta.label || "Your photo"} />)}{request}</div>}
            {undone ? <p className="post-undone">Undone. I put back what was there before.</p> : <p>{result}</p>}
          </Fragment>
        );
      })}
      {pending && <div className="post-bubble">{sent.map(photo => <img src={photo.url} key={photo.id} alt={photo.meta.label || "Your photo"} />)}{pending.text}</div>}
    </>
  );
}

type Panels = Pick<PostStageProps, "post" | "update"> & {
  children?: ReactNode; composer?: ReactNode; preview: ReactNode; signup?: ReactNode; pending?: PendingRequest | null;
};

/** Only the conversation scrolls on desktop. New replies stay visible without moving the page or the input. */
export function Workspace({ post, update, children, composer, preview, signup, pending }: Panels) {
  const log = useRef<HTMLDivElement>(null);
  const offer = useRef<HTMLDivElement>(null);
  const toEnd = () => { if (log.current) log.current.scrollTop = log.current.scrollHeight; };
  useLayoutEffect(toEnd, [post.status, post.answers.length, post.changes.length, post.canUndo, update.error, signup, pending]);
  // In one column the offer opens below the preview, out of sight.
  const offered = useRef(false);
  useEffect(() => {
    if (signup) {
      offer.current?.focus({ preventScroll: true });
      offer.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (offered.current) log.current?.focus({ preventScroll: true });
    offered.current = Boolean(signup);
  }, [Boolean(signup)]);
  return (
    <>
      <section className="post-conversation" aria-label="Conversation">
        {post.canned && <span className="post-canned" role="note" title="This server uses placeholder text and slides. No AI model was called.">Sample output · AI off</span>}
        {signup ? <div className="post-signup" ref={offer} tabIndex={-1}>{signup}</div> : <>
          <div className="post-log" ref={log} tabIndex={-1} role="log" aria-label="Post history" onLoadCapture={toEnd}>
            <History post={post} pending={pending} />
            {children}
            {update.error && <Problem small>{update.error}</Problem>}
          </div>
        </>}
        {composer && <div className="post-compose-slot" hidden={Boolean(signup)}>{composer}</div>}
      </section>
      <section className="post-visual" aria-label="Post preview">{preview}</section>
    </>
  );
}
