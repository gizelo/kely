import { brandStyle, unansweredRequired, type AnswersRequest, type ChooseRequest, type CreatePostRequest, type GenerateRequest, type PostResponse, type PostStatus, type QuestionsRequest, type TextRequest, type UpdatePostRequest } from "../../../shared/studio";
import { AppError } from "../../errors";
import { failPostStep, logFailure, newRunId, runPostStepInBackground, startableFrom, startProgress, type StudioUser } from "../background";
import { appendEvent, createPost, getVariant, lastPlatform, StaleRun, listVariants, postView, replaceOneVariant, replaceVariants, requireBrand, requirePost, updatePost } from "../store";
import { renderSlides } from "../visual/handlers";
import { knownQuestionIds } from "./canned";
import { answered, materialItems } from "./material";
import { normalisedEditDistance, variantOverlap } from "./measure";
import { rewriteVariant, swapQuestion, writeQuestions, writeVariants } from "./pipeline";
import { placeholdersIn } from "./spans";
import { styleViolations, wordCount } from "./style";

export { unansweredRequired };

const AFTER_QUESTIONS: PostStatus[] = ["questions_ready", "variants_ready", "text_final", "ready"];

/** POST /api/studio/posts. Posts are made only for a brand the owner has confirmed. */
export async function startPost(user: StudioUser, input: CreatePostRequest): Promise<PostResponse> {
  const brand = await requireBrand(user.id, input.brandId);
  if (brand.status !== "ready") throw new AppError("brand_not_ready", "Confirm the brand before creating posts for it.", 409);
  const platform = input.platform ?? (await lastPlatform(user.id, brand.id)) ?? "linkedin";
  // Until the questions step infers it, an unpicked kind reads as an update, the most general one.
  const post = await createPost(user.id, { brandId: brand.id, idea: input.idea, platform, job: input.job ?? "update", jobInferred: !input.job });
  await appendEvent(user.id, { postId: post.id, brandId: post.brandId, type: "post_created", payload: { job: post.job, jobInferred: post.jobInferred, platform: post.platform, platformRemembered: !input.platform } });
  return { post: await postView(user.id, post.id) };
}

/** PATCH /api/studio/posts/:id. The owner corrects the kind of post Kely inferred; it applies to the next questions and versions. */
export async function updatePostDetails(user: StudioUser, postId: string, input: UpdatePostRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  // The kind shapes the questions, so it changes only while they can be asked again.
  startableFrom(post, ["draft", "questions_ready"], "questions");
  await updatePost(user.id, postId, { job: input.job, jobInferred: false }, [post.status]);
  await appendEvent(user.id, { postId, type: "post_job_changed", payload: { from: post.job, to: input.job, wasInferred: post.jobInferred } });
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
    const { questions, job, title, canned } = await writeQuestions({ ownerId: user.id, post, brand });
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
  const { question, canned } = await swapQuestion({ ownerId: user.id, post, brand }, asked);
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
  await updatePost(user.id, postId, { answers }, from);
  await appendEvent(user.id, { postId, type: "answers_saved", payload: { answered: answers.filter(answered).length, skipped: answers.filter(answer => answer.skipped).length, asked: post.questions.length } });
  return { post: await postView(user.id, postId) };
}

/**
 * POST /api/studio/posts/:id/generate. Moves the post to generating and returns at once; the background work
 * stores the angles and three variants and leaves the post in variants_ready (or failed). Asking again supersedes
 * the current set, which stays stored.
 */
export async function generateVariants(user: StudioUser, postId: string, _input: GenerateRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const from = startableFrom(post, AFTER_QUESTIONS, ["generate", "render"]);
  const missing = unansweredRequired(post);
  if (missing.length) throw new AppError("answers_required", `Answer ${missing.length === 1 ? "the last question" : `all ${post.questions.filter(question => question.required).length} questions`} first; a sentence or two is enough.`, 409);
  const previous = await listVariants(user.id, postId);
  const runId = newRunId();
  const progress = startProgress("generate");
  await updatePost(user.id, postId, { status: "generating", runId, error: null, chosenVariantId: null, finalText: null, slides: null, progress }, from);
  if (previous.length) {
    await appendEvent(user.id, { postId, type: "variants_regenerated", payload: { superseded: previous.length, hadChosen: Boolean(post.chosenVariantId), fromStatus: post.status } });
  }
  void runPostStepInBackground(user.id, postId, runId, "generate", async () => {
    const current = await requirePost(user.id, postId);
    const brand = await requireBrand(user.id, current.brandId);
    const { angles, variants, canned } = await writeVariants({ ownerId: user.id, post: current, brand });
    await replaceVariants(user.id, postId, variants, runId);
    await updatePost(user.id, postId, { angles, canned: current.canned || canned, status: "variants_ready", progress: null }, ["generating"], runId);
    const items = materialItems(current, brand);
    const style = brandStyle(brand);
    await appendEvent(user.id, {
      postId, type: "variants_generated",
      payload: {
        count: variants.length, canned, regeneration: previous.length > 0,
        angles: { proposed: angles.length, passed: angles.filter(angle => angle.passed).length },
        kept: variants.map(variant => ({ angleId: variant.angle.id, refId: variant.angle.ref_id, purpose: items.find(item => item.id === variant.angle.ref_id)?.purpose ?? "fact" })),
        overlap: variantOverlap(variants.map(variant => variant.text)),
        placeholders: variants.map(variant => placeholdersIn(variant.text).length),
        style,
        offStyleLeft: variants.map(variant => styleViolations(variant.text, style, brand.language).length),
        words: variants.map(variant => wordCount(variant.text)),
        belowLength: variants.filter(variant => variant.draft.length_note).length,
      },
    });
  }, progress);
  return { post: await postView(user.id, postId) };
}

/**
 * POST /api/studio/posts/:id/variants/:variantId/rewrite. variants_ready → generating → variants_ready. Writes one
 * variant again on its own angle while the other two stay; the old one is superseded, nothing is deleted. Only before a
 * variant is chosen, so no edited text is lost.
 */
export async function rewriteOneVariant(user: StudioUser, postId: string, variantId: string): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const from = startableFrom(post, ["variants_ready"], "generate");
  if (post.chosenVariantId) throw new AppError("invalid_state", "A version is already chosen; write three new ones instead.", 409);
  const variant = await getVariant(user.id, postId, variantId);
  if (!variant) throw new AppError("not_found", "That version does not exist.", 404);
  const runId = newRunId();
  const progress = startProgress("generate", { stage: "drafts", done: ["angles", "filter"], counts: { kept: 1, written: 0 }, rewriting: variantId });
  await updatePost(user.id, postId, { status: "generating", runId, error: null, progress }, from);
  void runPostStepInBackground(user.id, postId, runId, "generate", async () => {
    const current = await requirePost(user.id, postId);
    const brand = await requireBrand(user.id, current.brandId);
    const siblings = await listVariants(user.id, postId);
    const written = await rewriteVariant({ ownerId: user.id, post: current, brand }, variant, siblings).catch(async (error: unknown) => {
      // The three versions are intact, so a failed rewrite returns to them with the error instead of failing the post.
      if (error instanceof StaleRun) throw error;
      logFailure("rewriting a variant", { step: "generate", postId, runId }, error);
      const message = error instanceof AppError ? error.message.slice(0, 500) : "Kely could not write this version again. The three versions are as they were.";
      await updatePost(user.id, postId, { status: "variants_ready", progress: null, error: { step: "generate", code: error instanceof AppError && /^[a-z][a-z_]{0,59}$/u.test(error.code) ? error.code : "step_failed", message } }, ["generating"], runId);
      return null;
    });
    if (!written) return;
    const stored = await replaceOneVariant(user.id, postId, variantId, written, runId);
    await updatePost(user.id, postId, { canned: current.canned || written.canned, status: "variants_ready", progress: null }, ["generating"], runId);
    await appendEvent(user.id, {
      postId, type: "variant_rewritten",
      payload: { previousId: variantId, variantId: stored.id, position: stored.position, angleId: variant.angle.id, canned: written.canned, words: wordCount(written.text), overlapBefore: variantOverlap([variant.text, written.text]) },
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
  await updatePost(user.id, postId, { chosenVariantId: variant.id, finalText: variant.text, slides: null, error: null, status: "text_final", ...(input.withPictures !== undefined ? { withPictures: input.withPictures } : {}) }, from);
  await appendEvent(user.id, {
    postId, type: "variant_chosen",
    payload: { variantId: variant.id, angleId: variant.angle.id, refId: variant.angle.ref_id, position: variant.position, previousVariantId: post.chosenVariantId },
  });
  return { post: await postView(user.id, postId) };
}

/**
 * PATCH /api/studio/posts/:id/text. text_final | ready | failed(render) → text_final with the edited text. Without
 * `redraw` the slides are cleared. With `redraw` they stay on screen and are planned again from the new text in the
 * background (rendering), replaced only when the new ones are drawn.
 */
export async function updateFinalText(user: StudioUser, postId: string, input: TextRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  if (!post.chosenVariantId) throw new AppError("invalid_state", "Choose a variant before editing the text.", 409);
  const from = startableFrom(post, ["text_final", "ready"], "render");
  const variant = await getVariant(user.id, postId, post.chosenVariantId);
  const redraw = input.redraw === true;
  await updatePost(user.id, postId, { finalText: input.text, slides: redraw && post.slides ? { ...post.slides, stale: true } : null, error: null, status: "text_final" }, from);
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
  return { post: await postView(user.id, postId) };
}
