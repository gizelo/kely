"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_SENT_PHOTOS, PHOTO_ONLY_IDEA, type Platform, type PostResponse } from "../../../shared/studio";
import { api, messageOf, StudioRequestError } from "../client";
import { GuestSignup } from "../onboarding/guest-signup";
import { usePlan } from "../plan";
import { postsPath } from "../paths";
import { StudioShell, type ShellUser } from "../shell";
import { useTabSignal } from "../tab-signal";
import { Button, Problem, Toast } from "../ui";
import { usePolling } from "../use-polling";
import { useStored } from "../use-stored";
import { assetUrl, errorDetail, isMaking, isOpen, titleOf, toPostVM, type BrandRef, type PostVM } from "../view";
import { Gathered, Making } from "./before";
import { Composer } from "./composer";
import { Conversation } from "./conversation";
import { Preview, Versions, type Write } from "./preview";

type Props = { user: ShellUser; initial: PostVM; brand: BrandRef };

/** How long an owner's message may wait for the first sign of an answer before the screen stops asking for one. */
const ANSWER_WITHIN_MS = 90_000;
/** What Kely says about finished work can arrive just after the work itself. */
const LAST_WORDS_MS = 6000;

const answerDueIn = (post: PostVM) => {
  const last = post.messages.at(-1);
  return last?.author === "owner" ? Math.max(0, ANSWER_WITHIN_MS - (Date.now() - Date.parse(last.createdAt))) : 0;
};

function usePost(initial: PostVM) {
  const [post, setPost] = useState(initial);
  const [writing, setWriting] = useState(false);
  const [listening, setListening] = useState(false);
  const active = useRef(0);
  const writes = useRef(0);
  const openPlan = usePlan();
  const working = post.thinking || isMaking(post);

  useEffect(() => {
    const due = answerDueIn(post);
    if (working || due) setListening(true);
    if (working) return;
    const timer = setTimeout(() => setListening(false), due || LAST_WORDS_MS);
    return () => clearTimeout(timer);
  }, [post, working]);

  // An answer that set out before a write came back would show the post as it was before it.
  const read = useCallback(async () => {
    const at = writes.current;
    const { post: stored } = await api.getPost(initial.id);
    return at === writes.current && !active.current ? toPostVM(stored) : null;
  }, [initial.id]);
  const show = useCallback((next: PostVM | null) => { if (next) setPost(now => (JSON.stringify(now) === JSON.stringify(next) ? now : next)); }, []);
  usePolling(listening, read, show);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void read().then(show, () => undefined); };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [read, show]);

  /** Throws what went wrong, after showing the post as it now is. */
  const change = useCallback(async (work: () => Promise<PostResponse>) => {
    active.current += 1;
    setWriting(true);
    try {
      const { post: next } = await work();
      setPost(toPostVM(next));
    } catch (failure) {
      if (failure instanceof StudioRequestError && failure.code === "trial_exhausted") openPlan();
      const stored = await api.getPost(initial.id).catch(() => null);
      if (stored) setPost(toPostVM(stored.post));
      throw failure;
    } finally {
      writes.current += 1;
      active.current -= 1;
      if (!active.current) setWriting(false);
    }
  }, [initial.id, openPlan]);
  return { post, writing, change };
}

function PostWorkspace({ user, initial, brand }: Props) {
  const { post, writing, change } = usePost(initial);
  const openPlan = usePlan();
  const [error, setError] = useState("");
  const [position, setPosition] = useState(0);
  const [toast, setToast] = useState("");
  const [signup, setSignup] = useState(false);
  const [offered, setOffered] = useStored("kely:offered");
  const [leaving, setLeaving] = useState(false);
  const clearToast = useCallback(() => setToast(""), []);
  const making = isMaking(post);
  useTabSignal(making, "Working on your post…", post.status === "ready" ? "Post ready" : "Check your post",
    post.status === "ready" ? "Your post is ready." : "Open your post to continue.");

  const count = post.slides?.assetIds.length ?? 0;
  const drawn = count > 0 && (post.status === "ready" || post.status === "rendering");
  const current = Math.min(position, Math.max(0, count - 1));
  const slide = drawn ? current : null;
  const write: Write = async work => {
    setError("");
    try { await change(work); return ""; }
    catch (failure) { return messageOf(failure); }
  };
  const act = (work: () => Promise<PostResponse>) => { if (!writing) void write(work).then(setError); };
  const send = async (text: string, assetIds: string[]) => {
    setError("");
    await change(() => api.sendMessage(post.id, { text, assetIds, slide }));
  };

  async function makeVersion(platform: Platform) {
    if (post.trial && post.trial.postsLeft <= 0) return openPlan();
    setLeaving(true);
    setError("");
    try { window.location.assign(`/studio/post/${(await api.makeVersion(post.id, platform)).post.id}`); }
    catch (failure) {
      setLeaving(false);
      if (failure instanceof StudioRequestError && failure.code === "trial_exhausted") return openPlan();
      setError(messageOf(failure));
    }
  }

  // Work cut off without a word, and posts from before the conversation, have no card to go on from.
  const idle = !making && !post.thinking && !writing && post.status !== "ready";
  const last = post.messages.at(-1);
  const photoOnly = !last && post.idea === PHOTO_ONLY_IDEA;
  const unsent = post.assets.filter(asset => asset.kind === "photo" && !asset.meta.hidden && !asset.meta.from).slice(0, MAX_SENT_PHOTOS).map(asset => asset.id);
  const goOn = !idle || post.messages.some(message => isOpen(post, message.id)) ? null
    : post.status === "failed" ? { label: "Try again", text: "Try again", assetIds: [] }
    : photoOnly ? (unsent.length ? { label: "Send the photo again", text: "", assetIds: unsent } : null)
    : !last ? { label: "Make the post", text: "Make the post", assetIds: [] }
    : last.author === "owner" ? { label: "Go on", text: last.text, assetIds: last.assetIds } : null;
  const placeholder = drawn ? "Ask for a change" : making ? "Write any time" : "Answer or ask";
  const composer = <>
    {(goOn || (idle && photoOnly)) && <div className="post-stuck">
      {post.status === "failed" ? <Problem small live={false}>{errorDetail(post.error) || "I couldn’t finish. Your work is saved."}</Problem>
        : photoOnly && <p>The photo didn’t get through. {unsent.length ? "Send it again" : "Add it again below"}, or write what’s new.</p>}
      {goOn && <Button variant="plain" small onClick={() => act(() => api.sendMessage(post.id, { text: goOn.text, assetIds: goOn.assetIds, slide }))}>{goOn.label}</Button>}
    </div>}
    <Composer postId={post.id} placeholder={placeholder} onSend={send} />
  </>;
  const cover = signup && <GuestSignup brandId={brand.id} brandName={brand.name} onBack={() => { setSignup(false); setOffered("1"); }} />;
  const started = making || Boolean(post.finalText || post.draft);
  return (
    <main id="main" className="post-workspace" data-stage={drawn ? "drawn" : started ? "making" : "talk"} tabIndex={-1}>
      <h1 className="k-visually-hidden">{titleOf(post)}</h1>
      <Conversation post={post} busy={writing || leaving} error={error} composer={composer} cover={cover}
        press={(messageId, value, label) => act(() => api.sendMessage(post.id, { text: label, slide, press: { messageId, value } }))}
        undo={changeId => act(() => api.undoChange(post.id, changeId))}
        setPlatform={platform => act(() => api.updatePost(post.id, { platform }))} />
      <section className="post-visual" aria-label="Your post">
        {drawn ? <Preview post={post} brand={brand} busy={writing || leaving} write={write} notify={setToast} current={current} setCurrent={setPosition} makeVersion={platform => void makeVersion(platform)}
          onDownload={() => { if (user.canRegister && !offered) setSignup(true); else setToast("Download started"); }} />
          : <>
            <Versions post={post} />
            {started ? <Making post={post} brand={brand} /> : <Gathered post={post} brand={brand} />}
          </>}
      </section>
      <Toast message={toast} onDone={clearToast} />
    </main>
  );
}

export function PostScreen(props: Props) {
  return <StudioShell user={props.user} brand={props.brand} back={{ href: postsPath(props.brand.id), beside: props.brand.name }} pictures={props.initial.slides?.assetIds.map(assetUrl)}><PostWorkspace {...props} /></StudioShell>;
}
