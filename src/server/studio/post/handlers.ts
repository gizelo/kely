import { brandStyle, DEFAULT_PLATFORM, gapsIn, isPlan, PHOTO_ONLY_IDEA, MAX_VERSIONS, unansweredRequired, type AnotherVersionRequest, type AnswersRequest, type Brand, type ChooseRequest, type CreatePostRequest, type GenerateRequest, type PostResponse, type PostStatus, type QuestionsRequest, type TextRequest, type UpdatePostRequest } from "../../../shared/studio";
import { AppError } from "../../errors";
import { offerPictureUpdate } from "../assistant/offer";
import { startTurn } from "../assistant/turn";
import { failPostStep, logFailure, newRunId, runPostStepInBackground, startableFrom, startProgress, type StudioUser } from "../background";
import { addMessage } from "../conversation-store";
import { addVariant, appendEvent, createPost, getVariant, lastPlatform, listAssets, StaleRun, listVariants, postView, refuseTrialRedo, replaceVariants, requireBrand, requirePost, slideChangesLeft, updatePost, type NewVariant } from "../store";
import { assertRedesignLeft } from "../visual/design-run";
import { renderSlides } from "../visual/handlers";
import { knownQuestionIds } from "./canned";
import { writeAnotherPost, writePost } from "./compose";
import { answered } from "./material";
import { photoHints } from "./photos";
import { normalisedEditDistance, variantOverlap } from "./measure";
import { swapQuestion, writeQuestions } from "./pipeline";
import { placeholdersIn } from "./spans";
import { styleViolations, wordCount } from "./style";

export { unansweredRequired };

const AFTER_QUESTIONS: PostStatus[] = ["questions_ready", "variants_ready", "text_final", "ready"];

/** POST /api/studio/posts. Stores the idea as the first message and starts Kely on it, or with `wait` leaves that to the message that brings the photos. */
export async function startPost(user: StudioUser, input: CreatePostRequest): Promise<PostResponse> {
  const brand = await requireBrand(user.id, input.brandId);
  if (brand.status !== "ready") throw new AppError("brand_not_ready", "Confirm the brand before creating posts for it.", 409);
  const platform = input.platform ?? (await lastPlatform(user.id, brand.id)) ?? DEFAULT_PLATFORM;
  // Until the questions step infers it, an unpicked kind reads as an update, the most general one.
  const post = await createPost(user.id, { brandId: brand.id, idea: input.idea, platform, job: input.job ?? "update", jobInferred: !input.job, withPictures: input.withPictures });
  await appendEvent(user.id, { postId: post.id, brandId: post.brandId, type: "post_created", payload: { job: post.job, jobInferred: post.jobInferred, platform: post.platform, platformRemembered: !input.platform } });
  if (input.idea !== PHOTO_ONLY_IDEA) {
    await addMessage(user.id, post.id, { author: "owner", text: input.idea, context: input.url ? { url: input.url } : {} });
    if (!input.wait) await startTurn(user, post.id);
  }
  return { post: await postView(user.id, post.id) };
}

/** PATCH /api/studio/posts/:id. The owner corrects the kind of post Kely inferred; it applies to the next questions and versions. */
export async function updatePostDetails(user: StudioUser, postId: string, input: UpdatePostRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  // Both shape the text, so they change only before it is written.
  startableFrom(post, ["draft", "questions_ready"], ["questions", "generate"]);
  await updatePost(user.id, postId, { ...(input.platform ? { platform: input.platform } : {}), ...(input.job ? { job: input.job, jobInferred: false } : {}) }, [post.status]);
  if (input.job) await appendEvent(user.id, { postId, type: "post_job_changed", payload: { from: post.job, to: input.job, wasInferred: post.jobInferred } });
  return { post: await postView(user.id, postId) };
}

/**
 * POST /api/studio/posts/:id/questions. Runs inside the request: draft (or questions_ready, to ask again) → questions_ready.
 * Clears earlier answers.
 */
export async function prepareQuestions(user: StudioUser, postId: string, _input: QuestionsRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const from = startableFrom(post, ["draft", "questions_ready"], "questions");
  const brand = await requireBrand(user.id, post.brandId);
  await failPostStep(user.id, postId, "questions", from, async () => {
    const { questions, job, title, canned } = await writeQuestions({ ownerId: user.id, post, brand, ...await photoHints(user.id, postId) });
    await updatePost(user.id, postId, { questions, answers: [], job, title, error: null, canned: post.canned || canned, status: "questions_ready" }, from);
    await appendEvent(user.id, { postId, type: "questions_prepared", payload: { count: questions.length, purposes: questions.map(question => question.purpose), job, jobInferred: post.jobInferred, canned } });
  });
  return { post: await postView(user.id, postId) };
}

/**
 * POST /api/studio/posts/:id/questions/:questionId/swap. Runs inside the request. The owner does not know the answer to
 * a required question: Kely asks for the same material another way, once per question, and clears that answer.
 */
export async function swapRequiredQuestion(user: StudioUser, postId: string, questionId: string): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const from = startableFrom(post, ["questions_ready"], "generate");
  const asked = post.questions.find(question => question.id === questionId);
  if (!asked) throw new AppError("not_found", "That question is not part of this post.", 404);
  if (asked.swappedFrom) throw new AppError("swap_used", "Kely already asked this one another way. A short answer is enough, even a partial one.", 409);
  const brand = await requireBrand(user.id, post.brandId);
  const { question, canned } = await swapQuestion({ ownerId: user.id, post, brand, ...await photoHints(user.id, postId) }, asked);
  // Re-read after the model call so a second, parallel swap of the same question cannot overwrite the first.
  const latest = await requirePost(user.id, postId);
  if (latest.questions.find(item => item.id === questionId)?.swappedFrom) throw new AppError("swap_used", "Kely already asked this one another way. A short answer is enough, even a partial one.", 409);
  const questions = latest.questions.map(item => (item.id === questionId ? question : item));
  const answers = latest.answers.filter(answer => answer.questionId !== questionId);
  await updatePost(user.id, postId, { questions, answers, canned: post.canned || canned }, from);
  await appendEvent(user.id, { postId, type: "question_swapped", payload: { questionId, fromPurpose: asked.purpose, toPurpose: question.purpose, canned } });
  return { post: await postView(user.id, postId) };
}

/** POST /api/studio/posts/:id/answers. Stores the founder's answers without changing the status; allowed once questions exist. */
export async function saveAnswers(user: StudioUser, postId: string, input: AnswersRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const from = startableFrom(post, AFTER_QUESTIONS, ["generate", "render"]);
  if (!knownQuestionIds(post, input.answers)) throw new AppError("invalid_input", "Answer only the questions asked for this post.", 400);
  const required = new Set(post.questions.filter(question => question.required).map(question => question.id));
  if (input.answers.some(answer => answer.skipped && required.has(answer.questionId))) throw new AppError("answer_required", "These questions cannot be skipped; a short answer is enough.", 400);
  const merged = new Map(post.answers.map(answer => [answer.questionId, answer]));
  for (const answer of input.answers) merged.set(answer.questionId, answer.skipped ? { questionId: answer.questionId, answer: "", skipped: true } : { questionId: answer.questionId, answer: answer.answer });
  const answers = post.questions.flatMap(question => merged.get(question.id) ?? []);
  // Directions still open were named from the old answers, so a changed answer drops them and the next version finds its own.
  const changed = JSON.stringify(answers) !== JSON.stringify(post.answers);
  await updatePost(user.id, postId, { answers, ...(changed ? { angles: post.angles.filter(angle => angle.kept) } : {}) }, from);
  await appendEvent(user.id, { postId, type: "answers_saved", payload: { answered: answers.filter(answered).length, skipped: answers.filter(answer => answer.skipped).length, asked: post.questions.length } });
  return { post: await postView(user.id, postId) };
}

/**
 * POST /api/studio/posts/:id/generate. Moves the post to generating and returns at once; the background work
 * stores one finished post, with the directions not taken in `angles`, and leaves the post in variants_ready (or
 * failed). Asking again supersedes every current version; they stay stored.
 */
export async function generateVariants(user: StudioUser, postId: string, _input: GenerateRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const from = startableFrom(post, AFTER_QUESTIONS, ["generate", "render"]);
  const missing = unansweredRequired(post);
  if (missing.length) throw new AppError("answers_required", `Answer ${missing.length === 1 ? "the last question" : `all ${post.questions.filter(question => question.required).length} questions`} first; a sentence or two is enough.`, 409);
  await assertRedesignLeft(user.id, postId);
  const previous = await listVariants(user.id, postId);
  refuseTrialRedo(previous.length > 0 && post.status !== "failed");
  const runId = newRunId();
  const progress = startProgress("generate");
  await updatePost(user.id, postId, { status: "generating", runId, error: null, chosenVariantId: null, finalText: null, slides: null, progress }, from);
  if (previous.length) {
    await appendEvent(user.id, { postId, type: "variants_regenerated", payload: { superseded: previous.length, hadChosen: Boolean(post.chosenVariantId), fromStatus: post.status } });
  }
  void runPostStepInBackground(user.id, postId, runId, "generate", async () => {
    const current = await requirePost(user.id, postId);
    const brand = await requireBrand(user.id, current.brandId);
    const { angles, variant, canned } = await writePost({ ownerId: user.id, post: current, brand, ...await photoHints(user.id, postId) });
    await replaceVariants(user.id, postId, [variant], runId);
    await updatePost(user.id, postId, { angles, canned: current.canned || canned, status: "variants_ready", progress: null }, ["generating"], runId);
    await appendEvent(user.id, {
      postId, type: "variants_generated",
      payload: {
        canned, regeneration: previous.length > 0, openDirections: angles.length - 1, ...writtenFacts(variant, brand),
      },
    });
  }, progress);
  return { post: await postView(user.id, postId) };
}

/** What the events record about one written version. */
function writtenFacts(variant: NewVariant, brand: Brand) {
  const style = brandStyle(brand);
  return {
    angleId: variant.angle.id, refId: variant.angle.ref_id, words: wordCount(variant.text), belowLength: Boolean(variant.draft.length_note),
    placeholders: placeholdersIn(variant.text).length, style, offStyleLeft: styleViolations(variant.text, style, brand.language).length,
    flagged: variant.spans.length, fixed: variant.spans.filter(span => span.applied).length,
  };
}

/** The versions already written are intact, so a failure returns to them with the error instead of failing the post; the result is then null. */
async function orKeepVersions<T>(user: StudioUser, postId: string, runId: string, fallback: string, work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StaleRun) throw error;
    logFailure("writing one version", { step: "generate", postId, runId }, error);
    const message = error instanceof AppError ? error.message.slice(0, 500) : fallback;
    await updatePost(user.id, postId, { status: "variants_ready", progress: null, error: { step: "generate", code: error instanceof AppError && /^[a-z][a-z_]{0,59}$/u.test(error.code) ? error.code : "step_failed", message } }, ["generating"], runId);
    return null;
  }
}

/**
 * POST /api/studio/posts/:id/variants. variants_ready → generating → variants_ready with one more version after the
 * current ones, which stay; `wish` says how it should differ. Only before a version is chosen, and up to MAX_VERSIONS.
 */
export async function addVersion(user: StudioUser, postId: string, input: AnotherVersionRequest = {}): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const from = startableFrom(post, ["variants_ready"], "generate");
  refuseTrialRedo(true);
  if (post.chosenVariantId) throw new AppError("invalid_state", "A version is already chosen; write the post again instead.", 409);
  const existing = await listVariants(user.id, postId);
  if (existing.length === 0) throw new AppError("invalid_state", "Write the post before asking for another version.", 409);
  if (existing.length >= MAX_VERSIONS) throw new AppError("version_limit_reached", `This post already has ${existing.length} versions. Pick one, or change an answer and write the post again.`, 409);
  const runId = newRunId();
  const progress = startProgress("generate", { counts: { version: existing.length + 1 } });
  await updatePost(user.id, postId, { status: "generating", runId, error: null, progress }, from);
  void runPostStepInBackground(user.id, postId, runId, "generate", async () => {
    const current = await requirePost(user.id, postId);
    const brand = await requireBrand(user.id, current.brandId);
    const written = await orKeepVersions(user, postId, runId, "Kely could not write another version. The ones you have are as they were.", async () => writeAnotherPost({ ownerId: user.id, post: current, brand, ...await photoHints(user.id, postId) }, existing, input.wish));
    if (!written) return;
    const stored = await addVariant(user.id, postId, written.variant, runId);
    await updatePost(user.id, postId, { angles: written.angles, canned: current.canned || written.canned, status: "variants_ready", progress: null }, ["generating"], runId);
    await appendEvent(user.id, {
      postId, type: "variant_added",
      payload: { variantId: stored.id, position: stored.position, wish: input.wish ?? null, canned: written.canned, overlap: variantOverlap([...existing.map(variant => variant.text), written.variant.text]), ...writtenFacts(written.variant, brand) },
    });
  }, progress);
  return { post: await postView(user.id, postId) };
}

/**
 * POST /api/studio/posts/:id/choose. variants_ready | text_final | ready | failed(render) → text_final.
 * The chosen variant's text becomes the final text; earlier slides are cleared because they no longer match.
 */
export async function chooseVariant(user: StudioUser, postId: string, input: ChooseRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const variant = await getVariant(user.id, postId, input.variantId);
  if (!variant) throw new AppError("not_found", "That item does not exist.", 404);
  if (post.chosenVariantId === variant.id && input.withPictures !== undefined) {
    if (post.slides) throw new AppError("invalid_state", "The slides are already designed; plan them again to change the pictures.", 409);
    await updatePost(user.id, postId, { withPictures: input.withPictures }, ["text_final", "failed"]);
    await appendEvent(user.id, { postId, type: "with_pictures_changed", payload: { withPictures: input.withPictures } });
    return { post: await postView(user.id, postId) };
  }
  const from = startableFrom(post, ["variants_ready", "text_final", "ready"], "render");
  refuseTrialRedo(Boolean(post.slides?.assetIds.length));
  await assertRedesignLeft(user.id, postId);
  await updatePost(user.id, postId, { chosenVariantId: variant.id, finalText: variant.text, slides: null, error: null, status: "text_final", ...(input.withPictures !== undefined ? { withPictures: input.withPictures } : {}) }, from);
  await appendEvent(user.id, {
    postId, type: "variant_chosen",
    payload: { variantId: variant.id, angleId: variant.angle.id, refId: variant.angle.ref_id, position: variant.position, previousVariantId: post.chosenVariantId },
  });
  return { post: await postView(user.id, postId) };
}

/**
 * PATCH /api/studio/posts/:id/text. text_final | ready | failed(render) → text_final with the edited text. With `redraw`
 * the slides stay on screen and are designed again from the new text in the background. Without it, while
 * the text still has gaps, or once the redesigns are used up, a drawn design is kept as it is and the post stays ready; template slides are cleared.
 */
export async function updateFinalText(user: StudioUser, postId: string, input: TextRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  if (!post.chosenVariantId) throw new AppError("invalid_state", "Choose a variant before editing the text.", 409);
  if (input.was !== undefined && input.was !== post.finalText) throw new AppError("post_changed", "The caption changed in another window. Your text is still here; save again to use it instead.", 409);
  const from = startableFrom(post, ["text_final", "ready"], "render");
  const variant = await getVariant(user.id, postId, post.chosenVariantId);
  const redraw = input.redraw === true && gapsIn(input.text).length === 0 && (await slideChangesLeft(user.id, postId)).redesigns > 0;
  const kept = isPlan(post.slides) ? null : post.slides;
  const drawn = Boolean(kept?.assetIds.length);
  refuseTrialRedo(redraw && drawn);
  await updatePost(user.id, postId, { finalText: input.text, slides: redraw && post.slides ? { ...post.slides, stale: true } : kept, error: null, status: !redraw && drawn ? "ready" : "text_final" }, from);
  await appendEvent(user.id, {
    postId, type: "text_edited",
    payload: {
      variantId: post.chosenVariantId, position: variant?.position ?? null, length: input.text.length,
      editDistance: variant ? normalisedEditDistance(variant.text, input.text) : null,
      editDistanceFromDraft: variant ? normalisedEditDistance(variant.draft.post, input.text) : null,
      placeholdersLeft: placeholdersIn(input.text).length, redraw,
    },
  });
  if (redraw) return renderSlides(user, postId, { replan: true });
  if (kept && post.finalText) await offerPictureUpdate(user, postId, post.finalText, input.text, kept);
  return { post: await postView(user.id, postId) };
}
