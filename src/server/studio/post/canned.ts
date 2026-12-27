import type { Answer, Post, Question } from "../../../shared/studio";
import type { MaterialItem } from "./material";
import type { captionChangeOutputSchema, composeOutputSchema, critiqueOutputSchema, questionsOutputSchema, rewriteOutputSchema, swapOutputSchema } from "./prompts";
import type { z } from "zod";

// Canned model outputs, returned by callModel when live calls are off. Each is labelled so nobody
// mistakes it for model output, and each is shaped from the post's own material so the flow behaves
// like the real one: versions differ by direction, the critique flags a span, the rewrite removes it.

export const CANNED = "[Canned]";
const CLICHE = "In today's fast-paced world";

export function cannedQuestions(post: Pick<Post, "idea" | "job">): z.input<typeof questionsOutputSchema> {
  return {
    job: post.job,
    title: `${CANNED} ${post.idea.split(/\s+/u).slice(0, 5).join(" ")}`,
    subject_candidates: [],
    questions: (["subject", "detail", "result"] as const).map(purpose => ({
      question: `${CANNED} Question drawing out "${purpose.replaceAll("_", " ")}" for: ${post.idea.slice(0, 200)}`,
      opening: `${CANNED} The ${purpose} was that`,
      purpose,
      use: `${CANNED} The writer would use this answer as ${purpose.replaceAll("_", " ")} material.`,
      why: `${CANNED} No model wrote this reason.`,
      owner_only: `${CANNED} Only the owner knows this.`,
      options: [],
    })),
  };
}

export function cannedSwap(asked: Pick<Question, "question" | "purpose">): z.input<typeof swapOutputSchema> {
  return {
    question: {
      question: `${CANNED} Asked another way: ${asked.question.replace(`${CANNED} `, "").slice(0, 300)}`,
      opening: "",
      purpose: asked.purpose,
      use: `${CANNED} The writer would use this answer instead of the one the owner did not know.`,
      why: `${CANNED} No model wrote this reason.`,
      owner_only: `${CANNED} Only the owner knows this.`,
      options: [],
    },
  };
}

/** `number` counts the versions of the post, so each canned one differs. `gaps`: one detail is left open. */
export function cannedPost(items: MaterialItem[], number: number, gaps = true): z.input<typeof composeOutputSchema> {
  const direction = (index: number) => {
    const item = items[index % items.length];
    return { idea: `${CANNED} Idea ${index + 1} built on ${item.id}.`, first_line: `${CANNED} Hook ${index + 1}: ${item.text.slice(0, 80)}`, ref_id: item.id };
  };
  const own = direction(number - 1);
  return {
    reader: `${CANNED} No model chose a reader.`,
    point: own.idea,
    post: [
      own.first_line,
      "",
      `${CANNED} No model wrote this text. ${CLICHE}, this draft rests on ${own.ref_id}:`,
      "",
      items.find(item => item.id === own.ref_id)!.text,
      ...(gaps ? ["", "The detail that would finish it: [NEEDS: a real detail from the founder]"] : []),
    ].join("\n"),
    used_refs: [own.ref_id],
    other_directions: [direction(number), direction(number + 1)],
  };
}

export function cannedCritique(post: string): z.input<typeof critiqueOutputSchema> {
  return post.includes(CLICHE)
    ? { spans: [{ text: `${CLICHE},`, type: "cliche", category: "empty_opener", reason: `${CANNED} Generic opener.`, closest_ref: "" }] }
    : { spans: [] };
}

export function cannedRewrite(spanIds: string[]): z.input<typeof rewriteOutputSchema> {
  return { replacements: spanIds.map(span_id => ({ span_id, replacement: "", note: `${CANNED} Removed the opener.` })) };
}

export function knownQuestionIds(post: Pick<Post, "questions">, answers: Answer[]) {
  const ids = new Set(post.questions.map(question => question.id));
  return answers.every(answer => ids.has(answer.questionId));
}

export const cannedCaption = (caption: string, request: string): z.input<typeof captionChangeOutputSchema> => ({ caption: `${caption}\n\n${CANNED} asked: ${request}`, question: "" });
