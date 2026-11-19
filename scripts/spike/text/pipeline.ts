import type { InterviewItem, SpikeCase } from "./case";
import { answeredInterview } from "./case";
import type { StepCaller, StepConfig } from "./client";
import type { Model } from "./pricing";
import type { AngleForDraft, SpanForRewrite } from "./prompts";
import { anglesPrompt, critiquePrompt, draftPrompt, filterPrompt, questionsPrompt, QUESTION_PURPOSES, rewritePrompt, sharedContext } from "./prompts";

export const DEFAULT_WRITER: Model = "gpt-6.1-terra";
export const WRITER_CHOICES: Model[] = ["gpt-6.1-terra", "gpt-6.2-sol"];
const CRITIC: Model = "gpt-6.2-sol";

export function stepConfigs(writer: Model, spikeCase: SpikeCase) {
  const postTokens = spikeCase.platform === "linkedin" ? 450 : 300;
  return {
    questions: { model: "gpt-6-luna", effort: "low", maxOutputTokens: 4_000, typicalOutputTokens: 1_000 },
    angles: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 16_000, typicalOutputTokens: 5_000 },
    filter: { model: "gpt-6-luna", effort: "low", maxOutputTokens: 8_000, typicalOutputTokens: 2_000 },
    draft: { model: writer, effort: "medium", maxOutputTokens: 12_000, typicalOutputTokens: postTokens + 2_500 },
    critique: { model: CRITIC, effort: "medium", maxOutputTokens: 12_000, typicalOutputTokens: 3_000 },
    rewrite: { model: writer, effort: "medium", maxOutputTokens: 8_000, typicalOutputTokens: 1_500 },
  } satisfies Record<string, StepConfig>;
}

export type Question = { question: string; purpose: (typeof QUESTION_PURPOSES)[number]; use: string };
export type Angle = AngleForDraft;
export type AngleCheck = {
  angle_id: string;
  specific: boolean;
  specific_reason: string;
  grounded: boolean;
  grounded_reason: string;
  duplicate: boolean;
  duplicate_of: string;
  duplicate_reason: string;
};
export type CheckedAngle = Angle & { check: AngleCheck | null; passed: boolean; kept: boolean; keep_note: string };
export type Draft = { post: string; used_refs: string[]; placeholders: string[]; voice_note: string };
export type Span = { id: string; text: string; type: "cliche" | "unsupported"; category: string; reason: string; closest_ref: string; found_in_draft: boolean };
export type Replacement = { span_id: string; original: string; replacement: string; note: string; applied: boolean };
export type Variant = { angle: CheckedAngle; draft: Draft; spans: Span[]; replacements: Replacement[]; final_post: string; final_placeholders: string[] };

export type PipelineResult = { angles: CheckedAngle[]; variants: Variant[]; warnings: string[] };

const DRY = "[DRY RUN, canned]";

export async function runQuestions(caller: StepCaller, spikeCase: SpikeCase, writer: Model): Promise<Question[]> {
  const config = stepConfigs(writer, spikeCase).questions;
  const result = await caller.call<{ questions: Question[] }>(sharedContext(spikeCase), questionsPrompt(spikeCase), config, () => ({
    questions: QUESTION_PURPOSES.map((purpose) => ({ question: `${DRY} Question drawing out ${purpose} for "${spikeCase.idea}"?`, purpose, use: `${DRY} The writer uses this as ${purpose} material.` })),
  }));
  return result.questions;
}

function selectThree(angles: CheckedAngle[], warnings: string[]): void {
  const chosen: CheckedAngle[] = [];
  const usedRefs = new Set<string>();
  const take = (angle: CheckedAngle, note: string) => {
    chosen.push(angle);
    usedRefs.add(angle.ref_id);
    angle.kept = true;
    angle.keep_note = note;
  };
  for (const angle of angles) if (chosen.length < 3 && angle.passed && !usedRefs.has(angle.ref_id)) take(angle, "passed; distinct material item");
  for (const angle of angles) if (chosen.length < 3 && angle.passed && !angle.kept) take(angle, "passed; shares a material item with a kept angle");
  const fallback = angles.filter((angle) => !angle.kept && angle.check && !angle.check.duplicate && angle.check.grounded);
  for (const angle of fallback) if (chosen.length < 3) take(angle, "FAILED the specificity check; kept only to reach three variants");
  if (chosen.length < 3) warnings.push(`Only ${chosen.length} angle(s) were usable; fewer than three variants were written.`);
  if (chosen.some((angle) => !angle.passed)) warnings.push("Fewer than three angles passed both checks; at least one variant rests on a generic angle.");
}

function applyReplacements(post: string, spans: Span[], replacements: { span_id: string; replacement: string; note: string }[]): { text: string; applied: Replacement[] } {
  let text = post;
  const applied: Replacement[] = [];
  for (const item of replacements) {
    const span = spans.find((candidate) => candidate.id === item.span_id);
    if (!span) {
      applied.push({ span_id: item.span_id, original: "", replacement: item.replacement, note: `${item.note} (unknown span id, ignored)`, applied: false });
      continue;
    }
    const ok = text.includes(span.text);
    if (ok) text = text.replace(span.text, item.replacement);
    applied.push({ span_id: item.span_id, original: span.text, replacement: item.replacement, note: item.note, applied: ok });
  }
  text = text.replace(/[ \t]{2,}/g, " ").replace(/ +([.,;:!?])/g, "$1").replace(/\n{3,}/g, "\n\n").trim();
  return { text, applied };
}

export const placeholdersIn = (text: string) => text.match(/\[NEEDS:[^\]]*\]/g) ?? [];

async function runVariant(caller: StepCaller, spikeCase: SpikeCase, writer: Model, angle: CheckedAngle): Promise<Variant> {
  const configs = stepConfigs(writer, spikeCase);
  const shared = sharedContext(spikeCase);

  const draft = await caller.call<Draft>(shared, draftPrompt(spikeCase, angle), configs.draft, () => {
    const post = [
      `${angle.hook}`,
      "",
      `${DRY} Draft for ${angle.id}, resting on ${angle.ref_id}: "${angle.ref_quote}". No model wrote this text.`,
      "",
      "In today's fast-paced world, this placeholder sentence exists so the critique step has a cliché to flag.",
      "",
      "[NEEDS: a real detail from the founder]",
    ].join("\n");
    return { post, used_refs: [angle.ref_id], placeholders: ["[NEEDS: a real detail from the founder]"], voice_note: `${DRY} ${spikeCase.examples.length ? "Followed the example posts." : "No example posts were available, so no brand voice was copied."}` };
  });

  const critique = await caller.call<{ spans: Omit<Span, "id" | "found_in_draft">[] }>(shared, critiquePrompt(spikeCase, angle.id, draft.post), configs.critique, () => ({
    spans: draft.post.includes("In today's fast-paced world")
      ? [{ text: "In today's fast-paced world", type: "cliche" as const, category: "empty_opener", reason: `${DRY} Generic opener.`, closest_ref: "" }]
      : [],
  }));
  const seen = new Set<string>();
  const spans: Span[] = [];
  for (const span of critique.spans) {
    if (seen.has(span.text)) continue;
    seen.add(span.text);
    spans.push({ ...span, id: `S${spans.length + 1}`, found_in_draft: draft.post.includes(span.text) });
  }
  const actionable = spans.filter((span) => span.found_in_draft);

  if (actionable.length === 0) return { angle, draft, spans, replacements: [], final_post: draft.post, final_placeholders: placeholdersIn(draft.post) };

  const forRewrite: SpanForRewrite[] = actionable.map((span) => ({ index: Number(span.id.slice(1)), text: span.text, type: span.type, category: span.category, reason: span.reason }));
  const rewrite = await caller.call<{ replacements: { span_id: string; replacement: string; note: string }[] }>(shared, rewritePrompt(spikeCase, angle.id, draft.post, forRewrite), configs.rewrite, () => ({
    replacements: actionable.map((span) => ({ span_id: span.id, replacement: "This week", note: `${DRY} Replaced the opener with a plain time reference.` })),
  }));
  const { text, applied } = applyReplacements(draft.post, actionable, rewrite.replacements);
  return { angle, draft, spans, replacements: applied, final_post: text, final_placeholders: placeholdersIn(text) };
}

export async function runPipeline(caller: StepCaller, spikeCase: SpikeCase, writer: Model): Promise<PipelineResult> {
  const warnings: string[] = [];
  if (answeredInterview(spikeCase).length === 0) warnings.push("No interview answers: angles and drafts rest on public facts only, which is the situation the old pipeline was in.");
  if (spikeCase.examples.length === 0) warnings.push("No example posts: the writer had no reference voice.");
  const configs = stepConfigs(writer, spikeCase);
  const shared = sharedContext(spikeCase);
  const refs = [...answeredInterview(spikeCase).map((item, index) => ({ id: `I${index + 1}`, text: item.answer })), ...spikeCase.facts.map((fact) => ({ id: fact.id, text: fact.quote }))];

  const angleOutput = await caller.call<{ angles: Omit<Angle, "id">[] }>(shared, anglesPrompt(spikeCase), configs.angles, () => ({
    angles: Array.from({ length: 8 }, (_, index) => {
      const ref = refs[index % refs.length];
      return { idea: `${DRY} Idea ${index + 1} built on ${ref.id}.`, hook: `${DRY} Hook ${index + 1}: ${ref.text.slice(0, 60)}`, ref_id: ref.id, ref_quote: ref.text.slice(0, 80), takeaway: `${DRY} Takeaway ${index + 1}.`, missing: index % 3 === 0 ? `${DRY} a number` : "" };
    }),
  }));
  const angles: Angle[] = angleOutput.angles.map((angle, index) => ({ ...angle, id: `A${index + 1}` }));

  const checkOutput = await caller.call<{ checks: AngleCheck[] }>(shared, filterPrompt(angles), configs.filter, () => ({
    checks: angles.map((angle, index) => ({
      angle_id: angle.id,
      specific: index % 4 !== 3,
      specific_reason: `${DRY} canned`,
      grounded: true,
      grounded_reason: `${DRY} canned`,
      duplicate: index === 6,
      duplicate_of: index === 6 ? "A1" : "",
      duplicate_reason: `${DRY} canned`,
    })),
  }));
  const checked: CheckedAngle[] = angles.map((angle) => {
    const check = checkOutput.checks.find((item) => item.angle_id === angle.id) ?? null;
    const passed = !!check && check.specific && check.grounded && !check.duplicate;
    return { ...angle, check, passed, kept: false, keep_note: check ? "" : "no check returned for this angle" };
  });
  selectThree(checked, warnings);
  const kept = checked.filter((angle) => angle.kept);

  const settled = await Promise.allSettled(kept.map((angle) => runVariant(caller, spikeCase, writer, angle)));
  const failure = settled.find((item) => item.status === "rejected");
  if (failure) throw (failure as PromiseRejectedResult).reason;
  const variants = settled.map((item) => (item as PromiseFulfilledResult<Variant>).value);
  return { angles: checked, variants, warnings };
}

export function interviewForEstimate(): InterviewItem[] {
  const answer = "x".repeat(480);
  return QUESTION_PURPOSES.map((purpose) => ({ question: `Estimate-only question about ${purpose}, about the length of a real one?`, answer }));
}
