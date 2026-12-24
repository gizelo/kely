"use client";

import { useEffect, useRef, useState } from "react";
import { PLATFORMS, postJobSchema, type Answer, type PostJob } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { Icon, PLATFORM_ICON } from "../icons";
import { Button, GrowingText, Problem } from "../ui";
import { answerText, errorDetail, finishedSentence, firstSentences, isAnswered, type PostVM } from "../view";
import type { Frame, PostUpdate } from "./post-screen";

/** An idea that finished "Tell LinkedIn that …" reads as that sentence again; one written as its own sentence stays as it is. */
const ideaSentence = (post: PostVM) => (/^\p{Lu}/u.test(post.idea) ? post.idea : `Tell ${PLATFORMS[post.platform]} that ${post.idea.replace(/\.$/u, "")}.`);

/** Before any questions exist: they are normally prepared on the way here; this covers a failed or skipped start. */
export function QuestionsStart({ post, update, frame }: { post: PostVM; update: PostUpdate; frame: Frame }) {
  const failed = post.status === "failed" && post.error?.step === "questions";
  return frame(
    <section className="k-box" aria-label="Your idea">
      <p className="k-h is-m">{ideaSentence(post)}</p>
      {failed && <Problem>I couldn&apos;t work out what to ask about this. {errorDetail(post.error)} What you wrote is saved.</Problem>}
      <div className="k-go">
        <Button busy={update.busy} busyLabel="Reading your idea…" onClick={() => void update.run(() => api.prepareQuestions(post.id))}>{failed ? "Try again" : "Go on"}</Button>
      </div>
    </section>,
  );
}

/**
 * What only the owner knows, one sentence at a time beside the ones already finished. Each answer is saved when the owner
 * moves on; the last one starts the writing, and so does leaving out the rest.
 * `revising` is the same screen opened from the versions to change an answer, ending in a post written again.
 */
export function Questions({ post, update, frame, revising, onDone }: { post: PostVM; update: PostUpdate; frame: Frame; revising?: boolean; onDone?: () => void }) {
  const questions = post.questions;
  const firstOpen = questions.findIndex(question => !isAnswered(post, question));
  const [current, setCurrent] = useState(revising ? 0 : firstOpen < 0 ? questions.length - 1 : firstOpen);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(questions.map(question => [question.id, answerText(post, question.id)])));
  const [skipped, setSkipped] = useState<Record<string, boolean>>(() => Object.fromEntries(post.answers.filter(answer => answer.skipped).map(answer => [answer.questionId, true])));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const question = questions[current];
  const last = current === questions.length - 1;
  const failedWriting = post.status === "failed" && post.error?.step === "generate";

  useEffect(() => { field.current?.focus({ preventScroll: true }); }, [current]);

  const stored = useRef<Record<string, string>>(Object.fromEntries(questions.map(item => [item.id, answerText(post, item.id)])));

  /** Leaving the field keeps the draft on the server, so a reload or a closed tab loses nothing. */
  function keepDraft(id: string) {
    const text = (drafts[id] ?? "").trim();
    if (!text || stored.current[id] === text) return;
    stored.current[id] = text;
    void api.saveAnswers(post.id, [{ questionId: id, answer: text }]).then(update.answered).catch(() => { stored.current[id] = ""; });
  }

  /** An empty field counts as left out. */
  const answerFor = (id: string): Answer => {
    const text = skipped[id] ? "" : (drafts[id] ?? "").trim();
    return text ? { questionId: id, answer: text } : { questionId: id, answer: "", skipped: true };
  };
  const mayReplace = () => !post.chosenVariantId || window.confirm("Write the post again? The version you chose and your edits to its text are replaced. What you have now stays stored.");

  async function write(answers: Answer[]) {
    const ok = await update.run(async () => {
      await api.saveAnswers(post.id, answers);
      return api.generate(post.id);
    });
    if (ok) onDone?.();
  }

  async function writeNow() {
    if (saving || update.busy || !mayReplace()) return;
    setError("");
    setSaving(true);
    await write(questions.map(item => answerFor(item.id)));
    setSaving(false);
  }

  async function next(skip = false) {
    if (saving || update.busy) return;
    const id = question.id;
    const text = (drafts[id] ?? "").trim();
    if (!skip && !text && !skipped[id]) {
      setError("A few words are enough. If you only know part of it, write that part.");
      field.current?.focus();
      return;
    }
    const owed = last ? questions.findIndex(item => item.required && item.id !== id && !(drafts[item.id] ?? "").trim()) : -1;
    if (owed >= 0) {
      setCurrent(owed);
      setError("This one is still needed. A few words are enough.");
      return;
    }
    if (last && !mayReplace()) return;
    setError("");
    setSaving(true);
    try {
      const answer: Answer = skip || (!text && skipped[id]) ? { questionId: id, answer: "", skipped: true } : { questionId: id, answer: text };
      setSkipped(all => ({ ...all, [id]: Boolean(answer.skipped) }));
      if (!last) {
        update.answered(await api.saveAnswers(post.id, [answer]));
        setCurrent(current + 1);
        return;
      }
      await write(questions.map(item => (item.id === id ? answer : answerFor(item.id))));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setSaving(false);
    }
  }

  async function swap() {
    const id = question.id;
    setError("");
    if (await update.run(() => api.swapQuestion(post.id, id))) {
      setDrafts(all => ({ ...all, [id]: "" }));
      stored.current[id] = "";
      field.current?.focus();
    }
  }

  if (!question) return null;
  const options = question.options ?? [];
  const draft = drafts[question.id] ?? "";
  const type = (text: string) => {
    setDrafts(all => ({ ...all, [question.id]: text }));
    setSkipped(all => ({ ...all, [question.id]: false }));
    setError("");
  };
  const locked = saving || update.busy;
  // Only posts from before every question could be left out have required ones; those can be asked another way once.
  const canSkip = !question.required;
  const canSwap = question.required && !question.swappedFrom && post.status === "questions_ready";
  const later = questions.some((item, index) => index !== current && !skipped[item.id] && !(drafts[item.id] ?? "").trim());
  const canWriteNow = later && !questions.some(item => item.required && !(drafts[item.id] ?? "").trim());
  const again = revising || post.variants.length > 0;
  return frame(
    <div className="k-ask">
      <section className="k-box" aria-label={`Detail ${current + 1} of ${questions.length}`}>
        {failedWriting && <Problem small>Writing stopped. {errorDetail(post.error)} Your answers are saved: check them and write the post again.</Problem>}
        <label className="k-h is-m" htmlFor={`a-${question.id}`}>{question.opening ?? question.question}</label>
        <GrowingText key={question.id} fieldRef={field} className={question.opening ? "k-big" : "k-big is-s"} id={`a-${question.id}`} maxLength={3000} value={draft} placeholder="…" readOnly={locked}
          aria-invalid={error ? true : undefined} aria-describedby={`${error ? "answer-error " : ""}answer-help`}
          onChange={event => type(event.target.value)} onBlur={() => keepDraft(question.id)}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void next(); } }} />
        {error && <Problem small id="answer-error">{error}</Problem>}
        {options.length > 0 && (
          <div className="k-chips" role="group" aria-label="Quick answers">
            {options.map(option => <button key={option} type="button" className="k-chip" aria-pressed={draft.trim() === option} disabled={locked} onClick={() => { type(option); field.current?.focus(); }}>{option}</button>)}
          </div>
        )}
        <div className="k-help" id="answer-help">
          {question.swappedFrom && <p>I still need something only you know here, so I ask once more in another way.</p>}
          {question.opening && <p>{question.question}</p>}
          {question.why && <p>{question.why}</p>}
        </div>
        <div className="k-go">
          <Button icon={last ? "pen" : undefined} busy={saving} busyLabel={last ? "Starting…" : "Saving…"} disabled={locked} onClick={() => void next()}>{last ? (again ? "Write the post again" : "Write the post") : "Next"}</Button>
          {canSkip && <Button variant="plain" icon="skip" disabled={locked} onClick={() => void next(true)}>Skip</Button>}
          {canSwap && <Button variant="plain" icon="again" busy={update.busy && !saving} busyLabel="Asking another way…" disabled={locked} onClick={() => void swap()}>Ask another way</Button>}
        </div>
      </section>
      <aside className="k-notes" aria-label="What Kely has for this post">
        <div className="k-note is-idea">
          <Icon name={PLATFORM_ICON[post.platform]} />
          <p>{ideaSentence(post)}</p>
          {current === 0 && post.status === "questions_ready" && !revising && <JobLine post={post} update={update} typed={Object.values(drafts).some(text => text.trim())} />}
        </div>
        <ol>
          {questions.map((item, index) => {
            const text = (drafts[item.id] ?? "").trim();
            const state = index === current ? "now" : skipped[item.id] ? "skipped" : text ? "done" : "todo";
            return (
              <li key={item.id}>
                <button type="button" className={`k-note is-${state}`} aria-current={index === current ? "step" : undefined} disabled={locked} onClick={() => { keepDraft(question.id); setError(""); setCurrent(index); }}>
                  <i aria-hidden="true">{state === "done" ? <Icon name="check" size={16} /> : state === "skipped" ? <Icon name="skip" size={14} /> : index + 1}</i>
                  <span>{state === "skipped" ? "Left out" : state === "done" ? firstSentences(finishedSentence(item, text), 110) : firstSentences(item.opening ? `${item.opening} …` : item.question, 90)}</span>
                </button>
              </li>
            );
          })}
        </ol>
        {canWriteNow && <Button variant="plain" small icon="pen" disabled={locked} onClick={() => void writeNow()}>{again ? "Write it again now, skip the rest" : "Write it now, skip the rest"}</Button>}
        {revising && onDone && <Button variant="link" icon="back" onClick={onDone}>Keep the post I have</Button>}
      </aside>
    </div>,
  );
}

const JOB_NAMES: Record<PostJob, string> = { launch: "A launch", case: "A customer story", hiring: "A hire", sales: "An offer", expertise: "Know-how", update: "An update" };

/** The kind of post Kely read from the idea; a correction asks the questions again for that kind. */
function JobLine({ post, update, typed }: { post: PostVM; update: PostUpdate; typed: boolean }) {
  const answered = typed || post.answers.some(answer => answer.answer.trim());
  async function change(job: PostJob) {
    if (job === post.job || (answered && !window.confirm("Ask the questions again for this kind of post? Your answers so far are cleared."))) return;
    await update.run(async () => {
      await api.updatePost(post.id, job);
      try {
        return await api.prepareQuestions(post.id);
      } catch (failure) {
        const stored = await api.getPost(post.id);
        if (stored.post.status !== "failed") throw failure;
        return stored;
      }
    });
  }
  return (
    <label className="k-chip k-chip-select">
      <span className="k-visually-hidden">Kind of post</span>
      <select value={post.job} disabled={update.busy} onChange={event => void change(event.target.value as PostJob)}>
        {postJobSchema.options.map(job => <option key={job} value={job}>{JOB_NAMES[job]}</option>)}
      </select>
      <Icon name="down" size={18} />
    </label>
  );
}
