"use client";

import { useEffect, useRef, useState } from "react";
import { PLATFORMS, postJobSchema, type Answer, type PostJob } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { Button, GrowingText, Pick, Problem } from "../ui";
import { answerText, errorDetail, finishedSentence, firstSentences, isAnswered, type PostVM } from "../view";
import type { Frame, PostUpdate } from "./post-screen";

/** An idea that finished "Tell LinkedIn that …" reads as that sentence again; one written as its own sentence stays as it is. */
const ideaSentence = (post: PostVM) => (/^\p{Lu}/u.test(post.idea) ? post.idea : `Tell ${PLATFORMS[post.platform]} that ${post.idea.replace(/\.$/u, "")}.`);

/** Before any questions exist: they are normally prepared on the way here; this covers a failed or skipped start. */
export function QuestionsStart({ post, update, frame }: { post: PostVM; update: PostUpdate; frame: Frame }) {
  const failed = post.status === "failed" && post.error?.step === "questions";
  return frame(null, (
    <main id="main" className="k-main" tabIndex={-1}>
      <p className="k-lead">{ideaSentence(post)}</p>
      <p className="k-h is-m">{failed ? "I couldn't come up with the questions." : "Next, you finish three sentences about what isn't on your site."}</p>
      {failed && <Problem>{errorDetail(post.error)} What you wrote is saved.</Problem>}
      <div className="k-go">
        <Button busy={update.busy} busyLabel="Thinking of three questions…" onClick={() => void update.run(() => api.prepareQuestions(post.id))}>{failed ? "Try again" : "Show me the first"}</Button>
      </div>
    </main>
  ));
}

const WORDS = ["", "first", "second", "third", "fourth", "fifth", "sixth"];

/**
 * Three sentences, one at a time. Each answer is saved when the owner moves on; the last one starts the writing.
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
    void api.saveAnswers(post.id, [{ questionId: id, answer: text }]).catch(() => { stored.current[id] = ""; });
  }

  const answerFor = (id: string): Answer => (skipped[id] ? { questionId: id, answer: "", skipped: true } : { questionId: id, answer: (drafts[id] ?? "").trim() });

  async function next(skip = false) {
    if (saving || update.busy) return;
    const id = question.id;
    const text = (drafts[id] ?? "").trim();
    if (!skip && !text && !skipped[id]) {
      setError("A few words are enough. If you only know part of it, write that part.");
      field.current?.focus();
      return;
    }
    if (last && post.chosenVariantId && !window.confirm("Write the post again? The version you chose and your edits to its text are replaced. What you have now stays stored.")) return;
    setError("");
    setSaving(true);
    try {
      const answer: Answer = skip || (!text && skipped[id]) ? { questionId: id, answer: "", skipped: true } : { questionId: id, answer: text };
      setSkipped(all => ({ ...all, [id]: Boolean(answer.skipped) }));
      if (!last) {
        await api.saveAnswers(post.id, [answer]);
        setCurrent(current + 1);
        return;
      }
      const all = questions.map(item => (item.id === id ? answer : answerFor(item.id)));
      const ok = await update.run(async () => {
        await api.saveAnswers(post.id, all);
        return api.generate(post.id);
      });
      if (ok) onDone?.();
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
  const write = (text: string) => {
    setDrafts(all => ({ ...all, [question.id]: text }));
    setSkipped(all => ({ ...all, [question.id]: false }));
    setError("");
  };
  const before = questions[current - 1];
  const locked = saving || update.busy;
  const canPass = !question.required || (!question.swappedFrom && post.status === "questions_ready");
  return frame(revising && onDone ? <Button variant="link" onClick={onDone}>Keep the post I have</Button> : null, (
    <main id="main" className="k-main" tabIndex={-1}>
      {failedWriting && <div style={{ paddingBottom: 26 }}><Problem>Writing stopped. {errorDetail(post.error)} Your answers are saved: check them and write the post again.</Problem></div>}
      <p className="k-lead">
        {before ? skipped[before.id] ? `You left out: ${before.question}` : finishedSentence(before, drafts[before.id] ?? "") : ideaSentence(post)}{" "}
        {before && <button type="button" className="k-link is-inline" disabled={locked} onClick={() => setCurrent(current - 1)}>Change</button>}
      </p>
      <label className="k-h is-m" style={{ display: "block" }} htmlFor={`a-${question.id}`}>{question.opening ?? question.question}</label>
      <div style={{ paddingTop: question.opening ? 0 : 22 }}>
        <GrowingText key={question.id} fieldRef={field} className={question.opening ? "k-big" : "k-big is-s"} id={`a-${question.id}`} maxLength={3000} value={draft} placeholder="…" readOnly={locked}
          aria-invalid={error ? true : undefined} aria-describedby={`${error ? "answer-error " : ""}answer-help`}
          onChange={event => write(event.target.value)} onBlur={() => keepDraft(question.id)}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void next(); } }} />
      </div>
      {error && <Problem id="answer-error">{error}</Problem>}
      {options.length > 0 && (
        <div className="k-chips" role="group" aria-label="Quick answers">
          {options.map(option => <button key={option} type="button" className="k-chip" aria-pressed={draft.trim() === option} disabled={locked} onClick={() => { write(option); field.current?.focus(); }}>{option}</button>)}
        </div>
      )}
      <div className="k-go">
        <Button busy={saving} busyLabel={last ? "Starting…" : "Saving…"} disabled={locked} onClick={() => void next()}>{last ? (revising || post.variants.length ? "Write the post again" : "Write the post") : "Next sentence"}</Button>
        {canPass && <Button variant="link" busy={update.busy && !saving} busyLabel="Asking another way…" disabled={locked} onClick={() => void (question.required ? swap() : next(true))}>Too early to say</Button>}
        <p aria-live="polite">Sentence {current + 1} of {questions.length}</p>
      </div>
      <div className="k-aside" id="answer-help">
        {question.swappedFrom && <p>I still need something only you know here, so I ask once more in another way.</p>}
        {question.opening && <p>{question.question}</p>}
        {question.why && <p>{question.why}</p>}
        {current === 0 && post.status === "questions_ready" && !revising && <JobLine post={post} update={update} />}
        {current > 1 && <p>{questions.slice(0, current - 1).map((asked, index) => <span key={asked.id}><button type="button" className="k-link is-inline" disabled={locked} onClick={() => setCurrent(index)}>Change the {WORDS[index + 1]} sentence</button>{skipped[asked.id] ? "" : ` (${firstSentences(drafts[asked.id] ?? "", 60)})`} </span>)}</p>}
      </div>
    </main>
  ));
}

const JOB_NAMES: Record<PostJob, string> = { launch: "a launch", case: "a customer story", hiring: "a hire", sales: "an offer", expertise: "know-how", update: "an update" };

/** The kind of post Kely read from the idea; a correction asks the questions again for that kind. */
function JobLine({ post, update }: { post: PostVM; update: PostUpdate }) {
  const answered = post.answers.some(answer => answer.answer.trim());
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
    <p>
      I&apos;m treating this as <Pick label="Kind of post" value={post.job} disabled={update.busy} options={postJobSchema.options.map(job => ({ value: job, label: JOB_NAMES[job] }))} onChange={job => void change(job)} /> for {PLATFORMS[post.platform]}.
    </p>
  );
}
