"use client";

import { useRef, useState } from "react";
import type { Answer } from "../../../shared/studio";
import { studioApi } from "../api";
import type { PostPanelProps } from "../types";
import styles from "./post.module.css";

type Draft = { answer: string; skipped: boolean };
type SaveState = "idle" | "saving" | "saved" | "failed";

const toAnswer = (questionId: string, draft: Draft): Answer => (draft.skipped ? { questionId, answer: "", skipped: true } : { questionId, answer: draft.answer });

export function PostQuestionsPanel(props: PostPanelProps) {
  // A new set of questions starts from empty answers.
  return <Interview key={props.post.questions.map(question => question.question).join("\n")} {...props} />;
}

function Interview({ post, busy, update }: PostPanelProps) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(post.answers.map(answer => [answer.questionId, { answer: answer.answer, skipped: Boolean(answer.skipped) }])));
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({});
  const saved = useRef<Record<string, string>>(Object.fromEntries(post.answers.map(answer => [answer.questionId, JSON.stringify(toAnswer(answer.questionId, { answer: answer.answer, skipped: Boolean(answer.skipped) }))])));

  const queue = useRef<Promise<void>>(Promise.resolve());
  const failedAt = post.status === "failed" ? post.error?.step : undefined;
  const hasVariants = post.variants.length > 0 || ["generating", "variants_ready", "text_final", "ready"].includes(post.status);
  const editable = post.questions.length > 0 && (["questions_ready", "variants_ready", "text_final", "ready"].includes(post.status) || failedAt === "generate");
  const draftFor = (id: string): Draft => drafts[id] ?? { answer: "", skipped: false };
  const answeredCount = post.questions.filter(question => !draftFor(question.id).skipped && draftFor(question.id).answer.trim()).length;
  const allSkipped = post.questions.every(question => draftFor(question.id).skipped);
  const allAnswers = () => post.questions.map(question => toAnswer(question.id, draftFor(question.id)));

  async function persist(questionId: string, draft: Draft) {
    const answer = toAnswer(questionId, draft);
    const key = JSON.stringify(answer);
    if (!editable || saved.current[questionId] === key) return;
    setSaveState(current => ({ ...current, [questionId]: "saving" }));
    // The server merges each save into the stored answers, so saves must not overlap.
    queue.current = queue.current.then(async () => {
      try {
        await studioApi.saveAnswers(post.id, { answers: [answer] });
        saved.current[questionId] = key;
        setSaveState(current => ({ ...current, [questionId]: "saved" }));
      } catch {
        setSaveState(current => ({ ...current, [questionId]: "failed" }));
      }
    });
    await queue.current;
  }

  function change(questionId: string, next: Draft, saveNow = false) {
    setDrafts(current => ({ ...current, [questionId]: next }));
    setSaveState(current => ({ ...current, [questionId]: "idle" }));
    if (saveNow) void persist(questionId, next);
  }

  if (post.questions.length === 0) {
    const canAsk = post.status === "draft" || failedAt === "questions";
    return (
      <section className="studio-card" aria-labelledby="questions-title">
        <h2 id="questions-title">Interview</h2>
        <p className="studio-muted">Kely asks you three or four short questions about this post. Your answers are the material it writes from; it does not invent facts.</p>
        {canAsk && (
          <div className="studio-actions">
            <button className="button primary" disabled={busy} onClick={() => void update(() => studioApi.prepareQuestions(post.id))}>{busy ? "Preparing questions…" : failedAt ? "Prepare the questions again" : "Start the interview"}</button>
          </div>
        )}
      </section>
    );
  }

  const questions = post.questions.map((question, index) => {
    const draft = draftFor(question.id);
    const state = saveState[question.id];
    return (
      <div key={question.id} className={styles.question}>
        <p className={styles.questionText} id={`question-${question.id}`}><span>{index + 1}.</span>{question.question}</p>
        {draft.skipped ? (
          <p className={styles.skipped}>
            Skipped. The drafts will leave a visible [NEEDS: …] gap where this would go, for you to fill in.{" "}
            {editable && <button className={styles.link} onClick={() => change(question.id, { answer: draft.answer, skipped: false }, true)}>Answer it after all</button>}
          </p>
        ) : (
          <textarea
            className={styles.answer}
            aria-labelledby={`question-${question.id}`}
            value={draft.answer}
            disabled={!editable}
            maxLength={3000}
            placeholder="Two to four sentences from memory are enough."
            onChange={event => change(question.id, { answer: event.target.value, skipped: false })}
            onBlur={() => void persist(question.id, draft)}
          />
        )}
        <div className={styles.questionFoot}>
          {!draft.skipped && editable && <button className={styles.link} onClick={() => change(question.id, { answer: draft.answer, skipped: true }, true)}>I don’t know this one</button>}
          <span aria-live="polite">{state === "saving" ? "Saving…" : state === "saved" ? "Saved" : state === "failed" ? "Not saved; it will be sent again when you write the variants." : ""}</span>
        </div>
      </div>
    );
  });

  const status = `${answeredCount} of ${post.questions.length} answered`;
  if (hasVariants) {
    return (
      <section className="studio-card" aria-label="Interview">
        <details>
          <summary className={styles.summary}>Interview <span>· {status}</span></summary>
          <p className="studio-muted" style={{ marginTop: 8 }}>Changed an answer? Save it here, then write a new set of variants.</p>
          {questions}
        </details>
      </section>
    );
  }

  const canGenerate = post.status === "questions_ready" || failedAt === "generate";
  return (
    <section className="studio-card" aria-labelledby="questions-title">
      <h2 id="questions-title">Interview</h2>
      <p className="studio-muted">Answers save as you go. If you don’t know one, skip it: the drafts will mark the gap instead of guessing.</p>
      {questions}
      <div className="studio-actions">
        {canGenerate && (
          <button className="button primary" disabled={busy || (answeredCount === 0 && !allSkipped)} onClick={() => void update(async () => {
            await queue.current;
            await studioApi.saveAnswers(post.id, { answers: allAnswers() });
            return studioApi.generate(post.id);
          })}>Write three variants</button>
        )}
        <span className="studio-muted">{answeredCount === 0 && !allSkipped ? "Answer or skip the questions to continue." : status}</span>
        {post.status === "questions_ready" && (
          <button className={styles.link} style={{ marginLeft: "auto" }} disabled={busy} onClick={() => {
            if (window.confirm("Ask a new set of questions? Your current answers will be cleared.")) void update(() => studioApi.prepareQuestions(post.id));
          }}>Ask different questions</button>
        )}
      </div>
    </section>
  );
}
