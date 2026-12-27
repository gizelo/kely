"use client";

import { useEffect, useRef, useState } from "react";
import { type IllustrationQuote, type PostResponse } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { Icon } from "../icons";
import { BrandMark, Button, Problem, Steps, type Stage } from "../ui";
import { errorDetail, fillGap, gapsIn, titleOf, type BrandForPost, type PostVM } from "../view";
import { Composer } from "./composer";
import { Workspace } from "./post-head";
import type { PostStageProps } from "./post-screen";

function progress(post: PostVM): Stage[] {
  const write = post.status === "generating" || post.status === "questions_ready";
  const checking = post.progress?.stage === "check";
  const drawing = post.progress?.stage === "render";
  return [
    { label: write && !checking ? "Writing your caption" : "Caption written", state: write && !checking ? "now" : "done" },
    { label: write ? "Checking the details" : "Details checked", state: !write ? "done" : checking ? "now" : "todo" },
    { label: drawing ? "Checking the slides" : "Designing your post", state: write ? "todo" : "now" },
  ];
}

/** Pictures here are available to the designer, not a promise that an image will appear in the final post. */
export function Materials({ post, brand, working = false, caption }: { post: PostVM; brand: BrandForPost; working?: boolean; caption?: string }) {
  const pictures = post.withPictures ? [...post.assets.filter(item => (item.kind === "photo" || item.kind === "illustration") && !item.meta.hidden && !item.meta.from && !item.meta.use), ...brand.pictures ?? []].slice(0, 3) : [];
  return (
    <div className="post-materials">
      <h2>{working ? "Creating your post" : caption ? "Your caption" : pictures.length ? "Photos for your post" : "Your post"}</h2>
      {caption ? <p className="post-draft">{caption}</p> : pictures.length ? (
        <div className="post-stack">{pictures.map(item => <img key={item.id} src={item.url} alt={item.meta.label || "Available image"} />)}</div>
      ) : (
        <div className="post-paper">
          <div className="post-byline"><BrandMark brand={brand} /><b>{brand.name}</b></div>
          <strong>{titleOf(post)}</strong>
          <div className="k-bones" aria-hidden="true"><i /><i /><i style={{width: "68%"}} /></div>
        </div>
      )}
      {working && <Steps stages={progress(post)} />}
    </div>
  );
}

function Illustration({ post, update }: Pick<PostStageProps, "post" | "update">) {
  const [quote, setQuote] = useState<IllustrationQuote>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  async function price() {
    setError("");
    setReading(true);
    try { setQuote((await api.illustrationQuote(post.id)).quote); }
    catch (failure) { setError(messageOf(failure)); }
    finally { setReading(false); }
  }
  return (
    <details className="post-extra">
      <summary>More options <Icon name="down" size={16} /></summary>
      {quote
        ? <Button variant="plain" small disabled={update.busy} onClick={() => void update.run(() => api.generateIllustration(post.id, { acceptUsd: quote.worstCaseUsd }))}>
          {quote.live ? `Generate illustration · up to $${(Math.ceil(quote.worstCaseUsd * 100) / 100).toFixed(2)}` : "Add a sample illustration"}
        </Button>
        : <Button variant="link" busy={reading} disabled={update.busy} onClick={() => void price()}>Check illustration price</Button>}
      {error && <Problem small>{error}</Problem>}
    </details>
  );
}

/** Avoid replacing a newer draft when the same post has been completed in a different tab. */
async function advance(post: PostVM, choice: string | undefined): Promise<PostResponse> {
  const stored = await api.getPost(post.id);
  if (stored.post.status !== post.status || stored.post.updatedAt !== post.updatedAt) {
    throw new Error("This post changed in another window. Check the latest version before continuing.");
  }
  if (post.status === "draft" || post.error?.step === "questions") return api.prepareQuestions(post.id);
  if (post.status === "questions_ready" || post.status === "failed" && post.error?.step === "generate") return api.generate(post.id);
  if (post.status === "variants_ready" && choice) return api.choose(post.id, choice, post.withPictures);
  return api.render(post.id, {});
}

export function Creation({ post, brand, update, proceed }: PostStageProps & { proceed: boolean }) {
  const [draft, setDraft] = useState("");
  const [choice, setChoice] = useState("");
  const started = useRef("");
  const caption = post.finalText ?? "";
  const variants = post.variants;
  const variant = variants.find(item => item.id === choice) ?? variants[0];
  const gap = gapsIn(caption)[0];
  const failed = post.status === "failed";
  const reading = post.status === "draft" || post.error?.step === "questions";
  const choosing = post.status === "variants_ready";
  const illustration = process.env.NEXT_PUBLIC_KELY_FRIEND_BETA === "true" && post.status === "text_final" && post.withPictures && !post.assets.some(item => item.kind === "illustration");
  const running = post.status === "generating" || post.status === "rendering";
  const automatic = proceed && !failed && !reading && !gap && !running && !illustration && !update.error
    && (!choosing || variants.length === 1) && (choosing || post.status === "text_final" || post.status === "questions_ready");
  const { run } = update;
  useEffect(() => {
    if (!automatic || update.busy || started.current === post.status) return;
    started.current = post.status;
    void run(() => advance(post, variant?.id), true);
  }, [automatic, post, run, update.busy, variant?.id]);

  function fill(answer: string) {
    const complete = fillGap(caption, gap.token, answer).trim();
    return run(() => api.updateText(post.id, complete), true);
  }

  if (gap && post.status === "text_final") {
    const preview = <Materials brand={brand} post={post} caption={caption.replace(/\[NEEDS:[^\]]*\]/gu, "…")} />;
    const reply = <Composer postId={post.id} busy={update.busy} label="Add a detail" action="Put it in" draft={draft} setDraft={setDraft}
      limit={300} onSend={fill} allowPhoto={false} />;
    return (
      <Workspace post={post} update={update} preview={preview} composer={reply}>
        <p>One detail is missing from the caption. Can you add it?</p>
        <p className="post-detail">{gap.ask}</p>
        {fillGap(caption, gap.token, "").trim() && <Button variant="link" disabled={update.busy} onClick={() => { setDraft(""); void fill(""); }}>Leave it out</Button>}
      </Workspace>
    );
  }

  const working = running || automatic || (update.busy && !reading && !illustration);
  const action = failed ? "Try again" : reading ? "Continue" : choosing ? "Use this post" : post.finalText ? "Design my post" : "Create my post";
  return (
    <Workspace post={post} update={update} preview={<Materials post={post} brand={brand} working={working} caption={working ? undefined : (choosing ? variant?.text ?? "" : caption).replace(/\[NEEDS:[^\]]*\]/gu, "…")} />}>
      {working ? <p role="status">{post.status === "generating" || post.status === "questions_ready" ? "I’m writing your post." : "I’m putting the slides together."}</p> : <>
        {failed && <Problem small>{errorDetail(post.error) || "I couldn’t finish that step. Your work is saved."}</Problem>}
        {choosing && variants.length > 1 && <div className="post-options">
          {variants.map((item, index) => <button key={item.id} className="k-chip" aria-pressed={variant === item} disabled={update.busy} onClick={() => setChoice(item.id)}>Version {index + 1}</button>)}
        </div>}
        {!failed && <p>{reading ? "I’ve saved your idea." : caption || choosing ? "Your caption is ready." : "I have enough to start your post."}</p>}
        <Button busy={update.busy} onClick={() => void run(() => advance(post, variant?.id), true)}>{action}</Button>
        {illustration && <Illustration post={post} update={update} />}
      </>}
    </Workspace>
  );
}
