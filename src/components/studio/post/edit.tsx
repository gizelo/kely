"use client";

import { useCallback, useEffect, useState } from "react";
import { isDesign } from "../../../shared/studio";
import { api } from "../client";
import { GuestSignup } from "../onboarding/guest-signup";
import { usePlan } from "../plan";
import type { ShellUser } from "../shell";
import { Button, Problem, Toast } from "../ui";
import { useStored } from "../use-stored";
import { Composer } from "./composer";
import { Workspace, type PendingRequest } from "./post-head";
import type { PostStageProps } from "./post-screen";
import { revisionScope, revisionTarget } from "./revision-scope";
import { Preview } from "./slides";

export function Result({ post, brand, user, update }: PostStageProps & { user: ShellUser }) {
  const [signup, setSignup] = useState(false);
  const [position, setPosition] = useState(0);
  const [draft, setDraft] = useStored(`kely:change:${post.id}`);
  const [offered, setOffered] = useStored("kely:offered");
  const [error, setError] = useState("");
  const [clarify, setClarify] = useState<number | null>(null);
  const [asked, setAsked] = useState<PendingRequest & { target: "caption" | "slides" } | null>(null);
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

  // A slide change is only started by the request, so the words and the photo stay in the field until it has worked.
  const settled = asked !== null && ready;
  const failed = settled && Boolean(update.error || (asked.target === "slides" && plan.problem));
  useEffect(() => {
    if (!settled) return;
    if (!failed) {
      setDraft("");
      setRound(count => count + 1);
    }
    setAsked(null);
  }, [settled, failed]);

  async function send(text: string, upload?: () => Promise<string>, chosen?: "caption" | "slides") {
    const target = upload ? "slides" : chosen ?? revisionTarget(text);
    const index = clarify ?? current;
    setError("");
    if (target === "ask") {
      setClarify(index);
      return false;
    }
    const scope = revisionScope(text || "Use the photo I just sent.", String(index), count);
    if (!scope && target === "slides") {
      setError(`This post has ${count} ${count === 1 ? "slide" : "slides"}. Check the slide number.`);
      return false;
    }
    if (post.trial && post.trial.editsLeft <= 0) {
      openPlan();
      return false;
    }
    if (target === "slides" && (!isDesign(plan) || pending || !post.slideChanges.wordEdits)) {
      setError(!isDesign(plan) ? "This older post only supports caption changes." : pending
        ? "Finish drawing the slides before changing them." : "This post has used its slide changes. You can still edit the caption.");
      return false;
    }
    setClarify(null);
    setAsked({ text, photo: Boolean(upload), target });
    const done = await update.run(async () => target === "caption"
      ? api.reviseCaption(post.id, text)
      : api.reviseSlides(post.id, scope!.request, scope!.index, await upload?.()));
    if (done && target === "slides" && scope?.index != null) setPosition(scope.index);
    return false;
  }

  const hint = error ? <Problem small>{error}</Problem> : clarify !== null && <div className="post-clarify">
    <p role="status">What should I change?</p>
    <div className="post-options">
      <Button variant="plain" small disabled={!ready} onClick={() => void send(draft.trim(), undefined, "caption")}>Caption</Button>
      <Button variant="plain" small disabled={!ready} onClick={() => void send(draft.trim(), undefined, "slides")}>Slide {clarify + 1}</Button>
    </div>
  </div>;
  const composer = <Composer key={round} postId={post.id} busy={!ready} sent={asked !== null} label="Ask for a change" action="Change it" limit={460}
    draft={draft} setDraft={value => { setError(""); setDraft(value); setClarify(null); }}
    allowPhoto={isDesign(plan) && !pending} onSend={send} hint={hint} />;
  const offer = signup && <GuestSignup brandId={brand.id} brandName={brand.name} onBack={() => { setSignup(false); setOffered("1"); }} />;
  const preview = <Preview post={post} brand={brand} update={update} current={current} setPosition={setPosition} notify={setToast}
    onDownload={() => { if (user.canRegister && !offered) setSignup(true); else setToast("Download started"); }} />;

  return (
    <>
      <Workspace post={post} update={update} composer={composer} preview={preview} signup={offer} pending={asked}>
        {post.status === "rendering" ? <p role="status">I’m updating your slides…</p> : update.busy && asked ? <p role="status">On it…</p> : <>
          {!post.changes.length && <p>Your post is ready. You can ask me to change the caption or a slide.</p>}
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
