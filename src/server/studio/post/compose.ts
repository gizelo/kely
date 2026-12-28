import { brandStyle, type Angle, type Variant, type VersionWish } from "../../../shared/studio";
import { AppError } from "../../errors";
import { logFailure, reportStage } from "../background";
import { STUDIO_MODELS } from "../openai";
import { StaleRun, type NewVariant } from "../store";
import { cannedCritique, cannedPost } from "./canned";
import { materialItems, sharedContext, type MaterialItem } from "./material";
import { clip, LENGTH_TOLERANCE, rewriteSpans, step, toDraft, toSpans, withStyleSpans, type Context } from "./pipeline";
import { anotherPrompt, composeDeveloper, composePrompt, critiqueOutputSchema, critiquePrompt, textOutputSchema, type Composed, type Prompt } from "./prompts";
import { applySpans, withoutGaps } from "./spans";
import { lengthRange, wordCount } from "./style";

/** `angles` is everything to store on the post: the directions written so far and those still open. */
export type WrittenPost = { angles: Angle[]; variant: NewVariant; canned: boolean };

const MAX_ANGLES = 12;
const numberOf = (angle: Pick<Angle, "id">) => Number(angle.id.slice(1));

/** The first reference that names real material, or the first item: an angle always points at something the owner can open. */
function restsOn(refs: string[], items: MaterialItem[]): MaterialItem {
  const known = refs.map(ref => items.find(item => item.id === ref.trim().toUpperCase())).find(Boolean);
  return known ?? items[0];
}

function toAngle(id: string, idea: string, firstLine: string, item: MaterialItem, written: { reader: string } | null): Angle {
  return {
    id, idea: clip(idea, 600) || clip(firstLine, 600), hook: clip(firstLine, 400), ref_id: item.id, ref_quote: clip(item.text, 1000),
    takeaway: clip(idea, 400) || "—", missing: "", check: null, passed: true, kept: Boolean(written),
    keep_note: written ? "" : "open direction, not written yet", ...(written ? { reader: clip(written.reader, 400) } : {}),
  };
}

function openDirections(output: Composed, items: MaterialItem[], after: number): Angle[] {
  return output.other_directions
    .filter(direction => direction.idea.trim() && direction.first_line.trim())
    .slice(0, 2)
    .map((direction, index) => toAngle(`A${after + index + 1}`, direction.idea, direction.first_line, restsOn([direction.ref_id], items), null));
}

/** One call writes the finished post; a second model checks it, and only what it flags is changed. */
async function compose(context: Context, id: string, number: number, promptFor: (writer: string) => Prompt, wish?: VersionWish) {
  const { brand, post } = context;
  const { talk } = context;
  const items = materialItems(post, brand, talk);
  const shared = sharedContext({ brand, post: talk && post.jobInferred ? { ...post, job: null } : post, withInterview: !talk || post.questions.length > 0, talk });
  const writer = composeDeveloper(post.platform, brand.language, brand.examples.length > 0, !talk);
  const style = brandStyle(brand);
  const range = lengthRange(style, post.platform);
  const floor = Math.round(range[0] * LENGTH_TOLERANCE);

  const composed = await step(context, "write", id, STUDIO_MODELS.compose, shared, promptFor(writer), textOutputSchema, () => ({ written: cannedPost(items, number, !talk), fixes: [] }));
  const { written } = composed.output;
  if (!written) throw new AppError("model_invalid_output", "The model returned no post.", 502);
  const draft = toDraft(written);
  reportStage("check");

  const critique = await step(context, "critique", id, STUDIO_MODELS.critique, shared, critiquePrompt(id, draft.post, written.point), critiqueOutputSchema, () => cannedCritique(draft.post));
  const first = await rewriteSpans(context, shared, writer, id, draft.post, withStyleSpans(toSpans(critique.output, draft.post), draft.post, style, brand.language));
  const applied = applySpans(draft.post, first.spans);
  let text = applied.text || draft.post;
  let spans = applied.spans;
  let canned = composed.canned || critique.canned || first.canned;

  // A replacement can bring the first person back in, and a claim can be left without a usable fix; one more pass on what is left.
  const unsettled = spans.filter(span => span.type === "unsupported" && span.replacement === null && text.includes(span.text));
  const last = Math.max(0, ...spans.map(span => Number(span.id.slice(1))));
  const left = withStyleSpans(unsettled, text, style, brand.language).map((span, index) => ({ ...span, id: `S${last + index + 1}` }));
  if (left.length && last + left.length <= 99 && spans.length + left.length <= 40) {
    // A failure here keeps the paid post instead of losing it over a few words; the open flags stay on the version.
    const second = await rewriteSpans(context, shared, writer, id, text, left).catch((error: unknown) => {
      if (error instanceof StaleRun) throw error;
      logFailure("fixing the style once more", { step: "generate", postId: post.id }, error);
      return null;
    });
    if (second) {
      const again = applySpans(text, second.spans);
      text = again.text || text;
      spans = [...spans.filter(span => !unsettled.includes(span)), ...again.spans];
      canned ||= second.canned;
    }
  }

  if (talk) text = withoutGaps(text);
  const words = wordCount(text);
  const short = words < floor && wish !== "shorter"
    ? { length_note: `${words} words, below the ${range[0]} to ${range[1]} your brand asks for: Kely kept it shorter rather than add filler.` }
    : {};
  const angle = toAngle(id, written.point, text.split("\n")[0], restsOn(draft.used_refs, items), written);
  const variant: NewVariant = { angle, draft: { ...draft, ...short }, spans, text, canned };
  return { output: written, items, variant, canned };
}

export async function writePost(context: Context): Promise<WrittenPost> {
  const { output, items, variant, canned } = await compose(context, "A1", 1, writer => composePrompt(writer, Boolean(context.talk)));
  return { angles: [variant.angle, ...openDirections(output, items, 1)], variant, canned };
}

/**
 * One more version beside the current ones. It takes the next direction named with an earlier post, so nothing is paid
 * twice for ideas; once those are used, the model chooses a new one and names two more.
 */
export async function writeAnotherPost(context: Context, current: Variant[], wish?: VersionWish): Promise<WrittenPost> {
  const { angles } = context.post;
  const taken = new Set(current.map(variant => variant.angle.id));
  const direction = angles.find(angle => angle.passed && !angle.kept && !taken.has(angle.id)) ?? null;
  const last = Math.max(0, ...angles.map(numberOf), ...current.map(variant => numberOf(variant.angle)));
  const id = direction?.id ?? `A${last + 1}`;
  const { output, items, variant, canned } = await compose(context, id, current.length + 1, writer => anotherPrompt(writer, current.map(item => item.text), direction, wish), wish);
  const next = direction
    ? angles.map(angle => (angle.id === id ? variant.angle : angle))
    : [...angles, variant.angle, ...openDirections(output, items, last + 1)].slice(0, MAX_ANGLES);
  return { angles: next, variant, canned };
}
