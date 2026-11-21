import type { z } from "zod";
import {
  angleCheckSchema, brandStyle, materialRefSchema, questionIdSchema, type Angle, type AngleCheck, type Brand, type BrandStyle, type CritiqueSpan, type Draft,
  type Language, type Post, type PostJob, type Question, type Variant,
} from "../../../shared/studio";
import { AppError } from "../../errors";
import { logFailure, pause, reportCount, reportStage } from "../background";
import { callModel, STUDIO_MODELS, type StepConfig } from "../openai";
import { StaleRun, type NewVariant } from "../store";
import { cannedAngles, cannedChecks, cannedCritique, cannedDraft, cannedQuestions, cannedRewrite, cannedSwap } from "./canned";
import { groundedOptions, ideaLanguage, materialItems, sharedContext, type MaterialItem } from "./material";
import {
  anglesOutputSchema, anglesPrompt, critiqueOutputSchema, critiquePrompt, draftOutputSchema, draftPrompt, expandOutputSchema, expandPrompt, filterOutputSchema, filterPrompt, messages,
  questionsOutputSchema, questionsPrompt, rewriteOutputSchema, rewritePrompt, swapOutputSchema, swapPrompt, writerDeveloper, type Prompt, type Reserved,
} from "./prompts";
import { formHeld, selectAngles, VARIANT_COUNT } from "./select";
import { applySpans, placeholdersIn } from "./spans";
import { lengthRange, styleViolations, wordCount } from "./style";

type Context = { ownerId: string; post: Post; brand: Brand };

const DRAFT_STAGGER_MS = 1200;
export const QUESTION_COUNT = 3;
// A post a few words under the setting reads the same; expanding it would only invite filler.
const LENGTH_TOLERANCE = 0.9;
const clip = (value: string, max: number) => value.trim().slice(0, max).trim();

// The schema name is part of the cached prefix, so it names the step kind, never the angle.
function step<S extends z.ZodType>(context: Context, kind: string, angleId: string | null, config: StepConfig, shared: string, prompt: Prompt, schema: S, canned: () => z.input<S>) {
  return callModel({
    step: angleId ? `${kind} ${angleId.toLowerCase()}` : kind, schemaName: `studio_post_${kind}`, ...config, messages: messages(shared, prompt), schema, canned,
    ownerId: context.ownerId, postId: context.post.id, brandId: context.brand.id, cacheKey: `studio-post-${context.post.id}`,
  });
}

// ---------- Interview ----------

/** With `jobInferred` the model also decides the kind of post; the returned `job` is then the one to store. */
export async function writeQuestions(context: Context): Promise<{ questions: Question[]; job: PostJob; title: string | null; canned: boolean }> {
  const { brand, post } = context;
  const shared = sharedContext({ brand, post, withInterview: false });
  const language = ideaLanguage(post.idea, brand.language);
  const result = await step(context, "questions", null, STUDIO_MODELS.questions, shared, questionsPrompt(language, brandStyle(brand), post.jobInferred ? null : post.job), questionsOutputSchema, () => cannedQuestions(post));
  const candidates = groundedOptions(result.output.subject_candidates, brand.facts, post.idea);
  const drafted = result.output.questions
    .map(item => ({ question: clip(item.question, 600), purpose: item.purpose, use: clip(item.use, 400) || "Material for the post.", why: clip(item.why, 240), options: groundedOptions(item.options, brand.facts, post.idea) }))
    .filter(item => item.question)
    .slice(0, QUESTION_COUNT);
  if (drafted.length < QUESTION_COUNT) throw new AppError("model_invalid_output", "The model returned fewer than three usable questions.", 502);
  // The owner should tap which named thing the post is about rather than type it, whenever the facts name several.
  const subject = drafted.find(item => item.purpose === "subject");
  if (subject && subject.options.length < 2 && candidates.length >= 2) subject.options = candidates;
  const questions = drafted.map((item, index) => ({
    id: questionIdSchema.parse(`Q${index + 1}`), question: item.question, purpose: item.purpose, use: item.use,
    ...(item.why ? { why: item.why } : {}), ...(item.options.length >= 2 ? { options: item.options } : {}), required: true,
  }));
  const title = clip(result.output.title.replace(/^["«“]|["»”.]$/gu, ""), 80) || null;
  return { questions, job: post.jobInferred ? result.output.job : post.job, title, canned: result.canned };
}

/** One replacement for a question the owner could not answer; keeps its id so answers stay keyed the same. */
export async function swapQuestion(context: Context, asked: Question): Promise<{ question: Question; canned: boolean }> {
  const { brand, post } = context;
  const shared = sharedContext({ brand, post, withInterview: false });
  const language = ideaLanguage(post.idea, brand.language);
  const others = post.questions.filter(question => question.id !== asked.id).map(question => question.question);
  const result = await step(context, "swap", null, STUDIO_MODELS.questions, shared, swapPrompt(language, brandStyle(brand), post.job, asked, others), swapOutputSchema, () => cannedSwap(asked));
  const item = result.output.question;
  const text = clip(item.question, 600);
  if (!text) throw new AppError("model_invalid_output", "The model returned no usable question.", 502);
  const options = groundedOptions(item.options, brand.facts, post.idea);
  const why = clip(item.why, 240);
  return {
    question: {
      id: asked.id, question: text, purpose: item.purpose, use: clip(item.use, 400) || asked.use,
      ...(why ? { why } : {}), ...(options.length >= 2 ? { options } : {}), required: true, swappedFrom: clip(asked.question, 600),
    },
    canned: result.canned,
  };
}

// ---------- Variants ----------

function toAngles(output: z.output<typeof anglesOutputSchema>, items: MaterialItem[]): Angle[] {
  const known = new Set(items.map(item => item.id));
  return output.angles
    .map(angle => ({ ...angle, ref_id: angle.ref_id.trim().toUpperCase() }))
    .filter(angle => materialRefSchema.safeParse(angle.ref_id).success && known.has(angle.ref_id) && angle.idea.trim() && angle.hook.trim() && angle.ref_quote.trim())
    .slice(0, 12)
    .map((angle, index) => ({
      id: `A${index + 1}`,
      idea: clip(angle.idea, 600), hook: clip(angle.hook, 400), ref_id: angle.ref_id, ref_quote: clip(angle.ref_quote, 1000),
      takeaway: clip(angle.takeaway, 400) || "—", missing: clip(angle.missing, 400), form: angle.form,
      check: null, passed: false, kept: false, keep_note: "",
    }));
}

function withChecks(angles: Angle[], output: z.output<typeof filterOutputSchema>): Angle[] {
  return angles.map(angle => {
    const raw = output.checks.find(item => item.angle_id.trim().toUpperCase() === angle.id);
    if (!raw) return { ...angle, keep_note: "no check returned for this angle" };
    const duplicateOf = raw.duplicate_of.trim().toUpperCase();
    const check: AngleCheck = angleCheckSchema.parse({
      specific: raw.specific, specific_reason: clip(raw.specific_reason, 400),
      grounded: raw.grounded, grounded_reason: clip(raw.grounded_reason, 400),
      duplicate: raw.duplicate, duplicate_of: /^A[1-9][0-9]?$/u.test(duplicateOf) ? duplicateOf : "", duplicate_reason: clip(raw.duplicate_reason, 400),
    });
    return { ...angle, check, passed: check.specific && check.grounded && !check.duplicate };
  });
}

/** What the other kept angles rest on: their whole item, or only their quote when they share this angle's item. */
export function reservedFor(angle: Angle, kept: Angle[]): Reserved[] {
  return kept.filter(other => other.id !== angle.id).map(other => ({
    angleId: other.id, refId: other.ref_id, quote: other.ref_quote, wholeItem: other.ref_id !== angle.ref_id,
  }));
}

function toDraft(output: z.output<typeof draftOutputSchema>): Draft {
  const post = clip(output.post, 10000);
  if (!post) throw new AppError("model_invalid_output", "The model returned an empty draft.", 502);
  return {
    post,
    used_refs: [...new Set(output.used_refs.map(ref => ref.trim().toUpperCase()))].filter(ref => materialRefSchema.safeParse(ref).success).slice(0, 40),
    placeholders: [...new Set(placeholdersIn(post))].map(text => text.slice(0, 300)).slice(0, 20),
    voice_note: clip(output.voice_note, 600),
  };
}

function toSpans(output: z.output<typeof critiqueOutputSchema>, post: string): CritiqueSpan[] {
  const seen = new Set<string>();
  const spans: CritiqueSpan[] = [];
  for (const raw of output.spans) {
    const text = raw.text.slice(0, 1000);
    if (!text.trim() || seen.has(text) || spans.length >= 40) continue;
    seen.add(text);
    const closest = raw.closest_ref.trim();
    spans.push({
      id: `S${spans.length + 1}`, text, type: raw.type, category: raw.category, reason: clip(raw.reason, 400),
      closest_ref: /^([IF][1-9][0-9]?|none)$/u.test(closest) ? closest : "",
      found_in_draft: post.includes(text), replacement: null, applied: false,
    });
  }
  return spans;
}

/**
 * Adds the spans code finds against the brand's style. Spans the critic already covers are skipped; emoji and hashtags
 * come with an empty replacement, first-person sentences are left for the rewrite.
 */
export function withStyleSpans(spans: CritiqueSpan[], text: string, style: BrandStyle, language: Language): CritiqueSpan[] {
  const out = [...spans];
  for (const found of styleViolations(text, style, language)) {
    if (out.length >= 40) break;
    if (spans.some(span => span.text.includes(found.text) || (found.replacement === null && found.text.includes(span.text)))) continue;
    out.push({ id: `S${out.length + 1}`, text: found.text, type: "cliche", category: "off_style", reason: found.reason, closest_ref: "", found_in_draft: true, replacement: found.replacement, applied: false });
  }
  return out;
}

async function rewriteSpans(context: Context, shared: string, writer: string, angle: Angle, reserved: Reserved[], text: string, spans: CritiqueSpan[]) {
  const actionable = spans.filter(span => span.found_in_draft && span.replacement === null);
  if (actionable.length === 0) return { spans, canned: false };
  const rewrite = await step(context, "rewrite", angle.id, STUDIO_MODELS.rewrite, shared, rewritePrompt(writer, angle.id, text, actionable, reserved), rewriteOutputSchema, () => cannedRewrite(actionable.map(span => span.id)));
  const replacements = new Map(rewrite.output.replacements.map(item => [item.span_id.trim().toUpperCase(), item.replacement.slice(0, 1000)]));
  return { spans: spans.map(span => span.found_in_draft && span.replacement === null && replacements.has(span.id) ? { ...span, replacement: replacements.get(span.id)! } : span), canned: rewrite.canned };
}

async function writeVariant(context: Context, shared: string, writer: string, angle: Angle, kept: Angle[], items: MaterialItem[]): Promise<NewVariant> {
  const reserved = reservedFor(angle, kept);
  const style = brandStyle(context.brand);
  const language = context.brand.language;
  const drafted = await step(context, "draft", angle.id, STUDIO_MODELS.draft, shared, draftPrompt(writer, angle, reserved, kept.filter(other => other.id !== angle.id).map(other => ({ angleId: other.id, hook: other.hook, form: other.form }))), draftOutputSchema, () => cannedDraft(angle, items.find(item => item.id === angle.ref_id)));
  let draft = toDraft(drafted.output);
  let canned = drafted.canned;

  const critique = await step(context, "critique", angle.id, STUDIO_MODELS.critique, shared, critiquePrompt(angle.id, draft.post), critiqueOutputSchema, () => cannedCritique(draft.post));
  canned ||= critique.canned;
  const first = await rewriteSpans(context, shared, writer, angle, reserved, draft.post, withStyleSpans(toSpans(critique.output, draft.post), draft.post, style, language));
  canned ||= first.canned;
  let applied = applySpans(draft.post, first.spans);
  let text = applied.text || draft.post;
  let spans = applied.spans;

  // Checked after the editor's cuts, which can take a long enough draft below the setting.
  const range = lengthRange(style, context.post.platform);
  const floor = Math.round(range[0] * LENGTH_TOLERANCE);
  let shortReason = "";
  let builtAs: string = drafted.output.built_as;
  const editedWords = wordCount(text);
  if (editedWords < floor) {
    const removed = spans.filter(span => span.applied).map(span => span.text);
    const expanded = await step(context, "expand", angle.id, STUDIO_MODELS.draft, shared, expandPrompt(writer, angle, text, editedWords, range, reserved, removed), expandOutputSchema, () => ({ ...drafted.output, post: text, short_reason: "" }));
    canned ||= expanded.canned;
    shortReason = clip(expanded.output.short_reason, 300);
    const longer = clip(expanded.output.post, 10000);
    if (wordCount(longer) > editedWords) { text = longer; builtAs = expanded.output.built_as; }
  }

  // A rewrite or the expansion can bring the first person back in; one more pass on what is left, so a company post never says "I".
  const left = withStyleSpans([], text, style, language).map((span, index) => ({ ...span, id: `S${spans.length + index + 1}` }));
  if (left.length && spans.length + left.length <= 40) {
    const second = await rewriteSpans(context, shared, writer, angle, reserved, text, left);
    canned ||= second.canned;
    applied = applySpans(text, second.spans);
    text = applied.text || text;
    spans = [...spans, ...applied.spans];
  }
  const words = wordCount(text);
  if (words < floor) {
    draft = { ...draft, length_note: clip(`${words} words, below the ${range[0]} to ${range[1]} your brand asks for. ${shortReason || "The material for this angle does not carry more without filler."}`, 400) };
  }
  const { form: _planned, ...unlabelled } = angle;
  const form = formHeld(angle.form, text, builtAs);
  return { angle: form ? { ...unlabelled, form } : unlabelled, draft, spans, text, canned };
}

export async function writeVariants(context: Context): Promise<{ angles: Angle[]; variants: NewVariant[]; canned: boolean }> {
  const { brand, post } = context;
  const items = materialItems(post, brand);
  const shared = sharedContext({ brand, post, withInterview: true });
  const hasInterview = items.some(item => item.id.startsWith("I"));

  const proposed = await step(context, "angles", null, STUDIO_MODELS.angles, shared, anglesPrompt(brand.language, hasInterview), anglesOutputSchema, () => cannedAngles(items, post.idea));
  const angles = toAngles(proposed.output, items);
  if (angles.length === 0) throw new AppError("model_invalid_output", "The model proposed no angles that rest on this post's material.", 502);
  reportStage("filter", { angles: angles.length });

  const filtered = await step(context, "filter", null, STUDIO_MODELS.filter, shared, filterPrompt(angles), filterOutputSchema, () => cannedChecks(angles));
  const purposeOf = (refId: string) => items.find(item => item.id === refId)?.purpose ?? "fact";
  const selection = selectAngles(withChecks(angles, filtered.output), purposeOf);
  if (selection.kept.length === 0) throw new AppError("no_usable_angles", "No angle passed the checks. Add more detail to the answers and write again.", 422);
  reportStage("drafts", { kept: selection.kept.length, written: 0 });

  const writer = writerDeveloper(post.platform, brand.language, brand.examples.length > 0, brandStyle(brand));
  // Staggered so the first draft has written the shared prefix to the cache before the others read it.
  const settled = await Promise.allSettled(selection.kept.map(async (angle, index) => {
    if (index > 0 && !proposed.canned) await pause(DRAFT_STAGGER_MS * index);
    const variant = await writeVariant(context, shared, writer, angle, selection.kept, items);
    reportCount("written");
    return variant;
  }));
  const written = settled.flatMap(item => (item.status === "fulfilled" ? [item.value] : []));
  const failures = settled.flatMap(item => (item.status === "rejected" ? [item.reason as unknown] : []));
  const stopped = failures.find(error => error instanceof StaleRun);
  if (stopped || written.length === 0) throw stopped ?? failures[0];
  for (const error of failures) logFailure("writing a variant", { step: "generate", postId: post.id }, error);
  const capped = failures.some(error => error instanceof AppError && error.code === "spend_cap_reached");
  const setNote = failures.length
    ? `Kely finished ${written.length} of the ${selection.kept.length} variants it started; the ${failures.length === 1 ? "other" : "others"} ${capped ? "stopped at the studio's spending cap" : "could not be written. Write again for a fuller set"}.`
    : written.length < VARIANT_COUNT
    ? `Kely found material for ${written.length === 1 ? "one distinct post" : `${written.length} distinct posts`}; a ${written.length === 1 ? "second" : "third"} would have repeated ${written.length === 1 ? "it" : "them"}. More detail in the answers gives more choice.`
    : "";
  const variants = setNote ? written.map(variant => ({ ...variant, draft: { ...variant.draft, set_note: setNote } })) : written;
  return { angles: selection.angles, variants, canned: proposed.canned || filtered.canned || variants.some(variant => variant.canned) };
}

/**
 * Writes one variant again on its own angle. The other current variants stay; their angles are reserved exactly as in
 * the first set, so the new text does not retell what they rest on.
 */
export async function rewriteVariant(context: Context, variant: Variant, siblings: Variant[]): Promise<NewVariant> {
  const { brand, post } = context;
  const items = materialItems(post, brand);
  const shared = sharedContext({ brand, post, withInterview: true });
  const writer = writerDeveloper(post.platform, brand.language, brand.examples.length > 0, brandStyle(brand));
  const kept = [variant.angle, ...siblings.filter(other => other.id !== variant.id).map(other => other.angle)];
  reportStage("drafts", { kept: 1, written: 0 });
  const written = await writeVariant(context, shared, writer, variant.angle, kept, items);
  reportCount("written");
  return written;
}
