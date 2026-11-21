"use client";

import { useEffect, useRef, useState } from "react";
import type { Answer } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { startedAt } from "../tab-signal";
import { Button, FieldError, InlineError, KelySays, OwnerSays, Progress } from "../ui";
import { answerText, firstSentences, isAnswered, type PostVM } from "../view";
import type { PostUpdate } from "./post-screen";

/** Before any questions exist: they are normally prepared on the way here; this covers a failed or skipped start. */
export function QuestionsStart({ post, update }: { post: PostVM; update: PostUpdate }) {
  const failed = post.status === "failed" && post.error?.step === "questions";
  return (
    <>
      {failed && <InlineError title="I couldn't write the questions.">{post.error?.message} Your idea is saved.</InlineError>}
      <KelySays>{failed ? "Let me try the three questions again." : "I'll ask you three short questions about what isn't on your site."}</KelySays>
      <div>
        <Button variant="primary" busy={update.busy} busyLabel="Thinking of three questions…" onClick={() => void update.run(() => api.prepareQuestions(post.id))}>{failed ? "Ask me again" : "Ask me the questions"}</Button>
      </div>
    </>
  );
}

/**
 * Three questions, one at a time. Each answer is saved when the owner moves on; the last one starts the writing.
 * `revising` is the same screen opened from the variants to change an answer, ending in a new set of three.
 */
export function Questions({ post, update, revising, onDone }: { post: PostVM; update: PostUpdate; revising?: boolean; onDone?: () => void }) {
  const questions = post.questions;
  const firstOpen = questions.findIndex(question => !isAnswered(post, question));
  const [current, setCurrent] = useState(revising || firstOpen < 0 ? (revising ? 0 : questions.length - 1) : firstOpen);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(questions.map(question => [question.id, answerText(post, question.id)])));
  const [skipped, setSkipped] = useState<Record<string, boolean>>(() => Object.fromEntries(post.answers.filter(answer => answer.skipped).map(answer => [answer.questionId, true])));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showEarlier, setShowEarlier] = useState(Boolean(revising));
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
    const id = question.id;
    if (skip) setSkipped(current => ({ ...current, [id]: true }));
    const text = (drafts[id] ?? "").trim();
    if (!skip && !text && !skipped[id]) {
      setError("A sentence or two is enough. If you only know part of it, write that part.");
      field.current?.focus();
      return;
    }
    setError("");
    setSaving(true);
    try {
      const answer: Answer = skip ? { questionId: id, answer: "", skipped: true } : { questionId: id, answer: text };
      if (!last) {
        await api.saveAnswers(post.id, [answer]);
        setSkipped(current => ({ ...current, [id]: skip }));
        setCurrent(current + 1);
        return;
      }
      if (post.chosenVariantId && !window.confirm("Write three new versions? The version you chose and your edits to its text are replaced. The current three stay stored.")) return;
      const all = questions.map(item => (item.id === id ? answer : answerFor(item.id)));
      const ok = await update.run(async () => {
        await api.saveAnswers(post.id, all);
        startedAt.mark(`post:${post.id}:generate`);
        return api.generate(post.id);
      });
      if (ok) onDone?.();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setSaving(false);
    }
  }

  if (!question) return null;
  const options = question.options ?? [];
  const draft = drafts[question.id] ?? "";
  return (
    <div className="s-col is-narrow" style={{ paddingTop: 0, width: "100%" }}>
      <div className="s-fold"><span>The idea</span><small>{post.idea}</small></div>
      {failedWriting && <InlineError title="Writing stopped.">{post.error?.message} Your answers are saved. Check them and write the three versions again.</InlineError>}
      {revising && <KelySays>Change any answer, then I&apos;ll write three new versions. The current three stay stored.</KelySays>}
      {current >= 2 && !showEarlier ? (
        <div className="s-fold">
          <span>Answers 1{current > 2 ? ` to ${current}` : " and 2"}</span>
          <span className="s-fold-group">
            <span className="s-chips">{questions.slice(0, current).map(asked => <span key={asked.id} className="s-chip-quiet" title={drafts[asked.id]}>{skipped[asked.id] ? "I don't know" : firstSentences(drafts[asked.id] ?? "", 40)}</span>)}</span>
            <button type="button" className="k-link" onClick={() => setShowEarlier(true)}>Change an answer</button>
          </span>
        </div>
      ) : questions.slice(0, current).map((asked, index) => (
        <div key={asked.id} className="s-stack" style={{ gap: 10 }}>
          <KelySays speaker={`— Kely · ${index + 1} of ${questions.length}`}>{asked.question}</KelySays>
          <OwnerSays action={<button type="button" className="k-link" style={{ fontSize: 14 }} onClick={() => setCurrent(index)}>Change</button>}>{skipped[asked.id] ? "I don't know." : drafts[asked.id]}</OwnerSays>
        </div>
      ))}
      <div className="s-row is-between"><Progress total={questions.length} current={current} /><span className="caption" aria-live="polite">Question {current + 1} of {questions.length}</span></div>
      <KelySays key={question.id} arrive speaker={`— Kely · ${current + 1} of ${questions.length}`}>
        <span id={`q-${question.id}`}>{question.question}</span>
      </KelySays>
      {options.length > 0 && (
        <div className="k-chips" role="group" aria-label="Quick answers">
          {options.map(option => (
            <button key={option} type="button" className="k-chip" aria-pressed={draft.trim() === option}
              onClick={() => { setDrafts(current => ({ ...current, [question.id]: option })); setError(""); field.current?.focus(); }}>{option}</button>
          ))}
        </div>
      )}
      <label className="k-visually-hidden" htmlFor={`a-${question.id}`}>Your answer</label>
      <textarea ref={field} className="k-textarea" id={`a-${question.id}`} maxLength={3000} value={draft} placeholder={options.length ? "Tap a suggestion or write your own. A sentence or two is enough." : "A sentence or two is enough."}
        aria-labelledby={`q-${question.id}`} aria-invalid={error ? true : undefined} aria-describedby={error ? "answer-error" : undefined}
        onChange={event => { setDrafts(current => ({ ...current, [question.id]: event.target.value })); setSkipped(current => ({ ...current, [question.id]: false })); setError(""); }}
        onBlur={() => keepDraft(question.id)}
        onKeyDown={event => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void next(); }} />
      {error && <FieldError id="answer-error">{error}</FieldError>}
      <div className="s-row is-end">
        {!question.required && <Button variant="quiet" disabled={saving || update.busy} onClick={() => void next(true)}>I don&apos;t know</Button>}
        {last
          ? <Button variant="primary" busy={saving || update.busy} busyLabel="Starting…" onClick={() => void next()}>{revising || post.variants.length ? "Write three new versions" : "Write three versions"}</Button>
          : <Button variant="dark" busy={saving} busyLabel="Saving…" onClick={() => void next()}>Next question</Button>}
      </div>
      {question.required && <p className="ui-small muted" style={{ textAlign: "right" }}>All three answers are needed: they&apos;re what makes the post yours rather than a summary of your site.</p>}
      {revising && onDone && <div><button type="button" className="k-link" onClick={onDone}>Keep the current three</button></div>}
    </div>
  );
}
