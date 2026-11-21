import { angleFormSchema, type Angle, type Answer, type Post, type Question } from "../../../shared/studio";
import type { MaterialItem } from "./material";
import type { anglesOutputSchema, critiqueOutputSchema, draftOutputSchema, filterOutputSchema, questionsOutputSchema, rewriteOutputSchema, swapOutputSchema } from "./prompts";
import type { z } from "zod";

// Canned model outputs, returned by callModel when live calls are off. Each is labelled so nobody
// mistakes it for model output, and each is shaped from the post's own material so the flow behaves
// like the real one: drafts differ by angle, the critique flags a span, the rewrite removes it.

export const CANNED = "[Canned]";
const CLICHE = "In today's fast-paced world";

export function cannedQuestions(post: Pick<Post, "idea" | "job">): z.input<typeof questionsOutputSchema> {
  return {
    job: post.job,
    title: `${CANNED} ${post.idea.split(/\s+/u).slice(0, 5).join(" ")}`,
    subject_candidates: [],
    questions: (["subject", "detail", "result"] as const).map(purpose => ({
      question: `${CANNED} Question drawing out "${purpose.replaceAll("_", " ")}" for: ${post.idea.slice(0, 200)}`,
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
      purpose: asked.purpose,
      use: `${CANNED} The writer would use this answer instead of the one the owner did not know.`,
      why: `${CANNED} No model wrote this reason.`,
      owner_only: `${CANNED} Only the owner knows this.`,
      options: [],
    },
  };
}

export function cannedAngles(items: MaterialItem[], idea: string): z.input<typeof anglesOutputSchema> {
  const material = items.length ? items : [{ id: "F1", text: idea, purpose: "fact" as const, question: null }];
  return {
    angles: Array.from({ length: 8 }, (_, index) => {
      const item = material[index % material.length];
      return {
        idea: `${CANNED} Idea ${index + 1} built on ${item.id}.`,
        hook: `${CANNED} Hook ${index + 1}: ${item.text.slice(0, 80)}`,
        ref_id: item.id,
        ref_quote: item.text.slice(0, 200),
        takeaway: `${CANNED} Takeaway ${index + 1}.`,
        missing: index % 3 === 0 ? `${CANNED} a real number` : "",
        form: angleFormSchema.options[index % angleFormSchema.options.length],
      };
    }),
  };
}

export function cannedChecks(angles: Pick<Angle, "id">[]): z.input<typeof filterOutputSchema> {
  const note = `${CANNED} No model checked this angle.`;
  return {
    checks: angles.map((angle, index) => ({
      angle_id: angle.id,
      specific: index % 4 !== 3, specific_reason: note,
      grounded: true, grounded_reason: note,
      duplicate: index === 6, duplicate_of: index === 6 ? "A1" : "", duplicate_reason: note,
    })),
  };
}

export function cannedDraft(angle: Angle, item: MaterialItem | undefined): z.input<typeof draftOutputSchema> {
  const placeholder = "[NEEDS: a real detail from the founder]";
  return {
    post: [
      angle.hook,
      "",
      `${CANNED} No model wrote this text. ${CLICHE}, this draft rests on ${angle.ref_id}:`,
      "",
      item?.text ?? angle.ref_quote,
      "",
      `The detail that would finish it: ${placeholder}`,
    ].join("\n"),
    used_refs: [angle.ref_id],
    placeholders: [placeholder],
    voice_note: `${CANNED} No voice was followed.`,
    built_as: angle.form ?? "other",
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
