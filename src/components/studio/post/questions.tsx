"use client";

import type { Answer, Question } from "../../../shared/studio";
import { api } from "../client";
import { Button } from "../ui";
import { useStored } from "../use-stored";
import { isSettled } from "../view";
import { Composer, type SendMessage, type SentPhotos } from "./composer";
import { Workspace } from "./post-head";
import type { PostStageProps } from "./post-screen";
import { Materials } from "./variants";

/** A single question in the same conversation as the final post. A photo alone adds material and skips an optional detail. */
export function Questions({ post, brand, update, question }: PostStageProps & { question: Question }) {
  const [draft, setDraft] = useStored(`kely:reply:${post.id}:${question.id}`);
  const current = post.questions.indexOf(question);
  const open = post.questions.filter(item => !isSettled(post, item));
  const last = open.length === 1;

  function submit(answers: Answer[], photos?: SentPhotos) {
    return update.run(async () => {
      await photos?.upload();
      const saved = await api.saveAnswers(post.id, answers);
      return saved.post.questions.every(item => isSettled(saved.post, item)) ? api.generate(post.id) : saved;
    }, true);
  }
  const reply: SendMessage = (text, photos) => submit([{ questionId: question.id, answer: text, ...(text ? {} : { skipped: true }) }], photos);
  const skip = (items: Question[]) => submit(items.map(item => ({ questionId: item.id, answer: "", skipped: true })));
  const composer = <Composer postId={post.id} busy={update.busy} label="Reply to Kely" action={last ? "Write the post" : "Next"}
    limit={3000} onSend={reply} lead={question.opening} draft={draft} setDraft={setDraft} allowPhoto={post.withPictures && !question.required} />;

  return (
    <Workspace post={post} update={update} composer={composer} preview={<Materials post={post} brand={brand} />}>
      <section className="post-question" aria-label={`Detail ${current + 1} of ${post.questions.length}`}>
        <p>{question.question}</p>
        {question.why && !post.canned && <p className="post-hint">{question.why}</p>}
        {Boolean(question.options?.length) && <div className="post-options">
          {question.options?.map(option => <button key={option} type="button" className="k-chip" aria-pressed={draft === option} disabled={update.busy} onClick={() => setDraft(option)}>{option}</button>)}
        </div>}
        <div className="post-options">
          {!question.required && <Button variant="link" disabled={update.busy} onClick={() => void skip([question])}>Skip</Button>}
          {!last && open.every(item => !item.required) && <Button variant="link" disabled={update.busy} onClick={() => void skip(open)}>Create with what you have</Button>}
          {question.required && !question.swappedFrom && <Button variant="link" disabled={update.busy} onClick={() => void update.run(() => api.swapQuestion(post.id, question.id))}>Ask another way</Button>}
        </div>
      </section>
    </Workspace>
  );
}
