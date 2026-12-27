"use client";

import { useCallback, useEffect, useState } from "react";
import { isDesign, type ChangeRequest } from "../../../shared/studio";
import { api } from "../client";
import { GuestSignup } from "../onboarding/guest-signup";
import { usePlan } from "../plan";
import type { ShellUser } from "../shell";
import { Button, Problem, Toast } from "../ui";
import { useStored } from "../use-stored";
import { Composer, type SentPhotos } from "./composer";
import { Workspace, type PendingRequest } from "./post-head";
import type { PostStageProps } from "./post-screen";
import { Preview } from "./slides";

export function Result({ post, brand, user, update }: PostStageProps & { user: ShellUser }) {
  const [signup, setSignup] = useState(false);
  const [position, setPosition] = useState(0);
  const [draft, setDraft] = useStored(`kely:change:${post.id}`);
  const [offered, setOffered] = useStored("kely:offered");
  const [unclear, setUnclear] = useState<{ about: "target" | "photo" | "scope"; slide: number; many: boolean; answer: (choice: ChangeRequest["choice"]) => void } | null>(null);
  const [asked, setAsked] = useState<PendingRequest & { slides?: true } | null>(null);
  const [round, setRound] = useState(0);
  const [toast, setToast] = useState("");
  const clearToast = useCallback(() => setToast(""), []);
  const openPlan = usePlan();
  const plan = post.slides!;
  const count = plan.assetIds.length;
  const current = Math.min(position, count - 1);
  const ready = post.status === "ready" && !update.busy;
  const pending = isDesign(plan) && plan.todo;
  const issues = plan.checks?.flatMap((checks, index) => checks.filter(check => check.severity === "error")
    .map(check => `Slide ${index + 1}: ${check.message}`)) ?? [];

  // A slide change is only started by the request, so the words and the photos stay in the field until it has worked.
  const settled = asked !== null && ready;
  const failed = settled && Boolean(update.error || (asked.slides && plan.problem));
  useEffect(() => {
    if (!settled) return;
    if (!failed) {
      setDraft("");
      setRound(count => count + 1);
    }
    setAsked(null);
  }, [settled, failed]);

  async function send(text: string, photos: SentPhotos, slide = current, choice?: ChangeRequest["choice"]) {
    setUnclear(null);
    if (post.trial && post.trial.editsLeft <= 0) {
      openPlan();
      return false;
    }
    setAsked({ text, photos: photos.count });
    await update.run(async () => {
      const answer = await api.changePost(post.id, { request: text, slide, assetIds: await photos.upload(), choice });
      if (answer.ask) {
        setAsked(null);
        setUnclear({ about: answer.ask, answer: choice => void send(text, photos, slide, choice), slide, many: photos.count > 1 });
      } else if (answer.slide !== undefined) {
        setAsked({ text, photos: photos.count, slides: true });
        setPosition(answer.slide);
      }
      return answer;
    });
    return false;
  }

  const option = (choice: ChangeRequest["choice"], label: string) =>
    <Button variant="plain" small disabled={!ready} onClick={() => unclear?.answer(choice)}>{label}</Button>;
  const hint = unclear && <div className="post-clarify">
    <p role="status">{unclear.about === "photo" ? unclear.many ? "What are these photos for?" : "What is this photo for?" : unclear.about === "scope" ? "Is this only for this post, or for all posts from now on?" : "What should I change?"}</p>
    <div className="post-options">
      {unclear.about === "photo"
        ? <>{option("place", `Put ${unclear.many ? "them" : "it"} on slide ${unclear.slide + 1}`)}{option("example", `Use ${unclear.many ? "them" : "it"} as an example`)}{option("shown", "Just showing you")}</>
        : unclear.about === "scope" ? <>{option("post", "Only this post")}{option("always", "From now on")}</>
        : <>{option("caption", "Caption")}{option("slides", `Slide ${unclear.slide + 1}`)}</>}
    </div>
  </div>;
  const composer = <Composer key={round} postId={post.id} busy={!ready} sent={asked !== null} label="Ask for a change" action="Change it" limit={500}
    draft={draft} setDraft={value => { setDraft(value); setUnclear(null); }}
    allowPhoto={isDesign(plan) && !pending} onSend={send} hint={hint} />;
  const offer = signup && <GuestSignup brandId={brand.id} brandName={brand.name} onBack={() => { setSignup(false); setOffered("1"); }} />;
  const preview = <Preview post={post} brand={brand} update={update} current={current} setPosition={setPosition} notify={setToast}
    onDownload={() => { if (user.canRegister && !offered) setSignup(true); else setToast("Download started"); }} />;

  return (
    <>
      <Workspace post={post} update={update} composer={composer} preview={preview} signup={offer} pending={asked}>
        {post.status === "rendering" ? <p role="status">I’m updating your slides…</p> : update.busy && asked ? <p role="status">On it…</p> : <>
          {!post.changes.length && <p>Your post is ready. You can ask me to change the caption or a slide, or tell me what I got wrong about your business.</p>}
          {plan.problem && <Problem small>I kept your previous slides. {plan.problem.message}</Problem>}
          {pending && <Button disabled={!ready} onClick={() => void update.run(() => api.render(post.id, {}))}>Finish drawing the slides</Button>}
          {issues.length > 0 && <Problem small>Check the slides before posting. {issues.slice(0, 3).join(" ")}</Problem>}
          {post.trial && post.trial.editsLeft > 0 && <p className="post-hint">{post.trial.editsLeft === 1 ? "1 free change" : `${post.trial.editsLeft} free changes`} left.</p>}
          {post.canUndo && <Button variant="link" icon="undo" className="post-undo" disabled={!ready} onClick={() => void update.run(() => api.undoChange(post.id))}>Undo</Button>}
        </>}
      </Workspace>
      <Toast message={toast} onDone={clearToast} />
    </>
  );
}
