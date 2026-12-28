import { gapsIn, isDesign, isPlan, isPoster, MAX_SLIDE_REDESIGNS, MAX_SLIDE_WORD_EDITS, type Asset, type Post, type PostResponse, type PostSlides, type RenderRequest, type SlidePoster } from "../../../shared/studio";
import { transaction } from "../../db";
import { AppError } from "../../errors";
import { afterWordEdit } from "../assistant/offer";
import { languageOf } from "../assistant/state";
import { tell } from "../assistant/tell";
import { logFailure, newRunId, runPostStepInBackground, startableFrom, startProgress, type StudioUser } from "../background";
import { listMessages } from "../conversation-store";
import { studioNewPictures } from "../env";
import { appendEvent, applyChange, assertTrialEdit, postView, refuseTrialRedo, requireBrand, requirePost, slideChangesLeft, StaleRun, updatePost } from "../store";
import { changeDesign, drawnDesign, errorsIn, resumeDesign, undrawable, withTexts, type DesignRun } from "./design-set";
import { changeSlidesFor, drawSet, ownPhotos, type Drawn, type DrawNote } from "./draw";
import { pictureFor, type PhotoUse } from "./photo";
import { withLines } from "./poster-run";

type Run = DesignRun & { runId: string };

export const redesignLimit = () => new AppError("redesign_limit_reached", `This post has used its ${MAX_SLIDE_REDESIGNS} redesigns. Its slides stay as they are; you can still edit their text and the caption.`, 409);

/** Refuses a step that would leave the post without slides and without a way to get new ones. */
export async function assertRedesignLeft(ownerId: string, postId: string) {
  if ((await slideChangesLeft(ownerId, postId)).redesigns === 0) throw redesignLimit();
}

async function assertWordEditLeft(ownerId: string, postId: string) {
  await assertTrialEdit(ownerId);
  if ((await slideChangesLeft(ownerId, postId)).wordEdits === 0) throw new AppError("word_edit_limit_reached", `This post has used its ${MAX_SLIDE_WORD_EDITS} slide changes. You can still change the caption.`, 409);
}

/** What a post keeps when its new markup cannot be drawn at all: the slides from before, or a request to design again. */
async function dropUndrawable({ ownerId, post, runId }: Run, resumed: boolean) {
  const before = post.slides;
  const unfinished = isDesign(before) && Boolean(before.todo);
  if (resumed && unfinished) await appendEvent(ownerId, { postId: post.id, type: "slide_design_void" });
  const slides: PostSlides | null = !before?.assetIds.length ? null : unfinished ? { ...before, stale: true } : before;
  await updatePost(ownerId, post.id, { slides }, ["rendering"], runId);
}

type Change = { request: string; result: string; assetIds?: string[]; joins?: true; before: { slides: PostSlides }; /** Costs no model call, so it does not use up the free allowance. */ free?: true };

/** Puts finished slides on the post and records them, as a change that can be undone when there is one. */
async function finish({ ownerId, post, runId }: Run, { slides, canned, milliseconds, revised }: Pick<Drawn, "slides" | "canned" | "milliseconds"> & { revised?: boolean }, reason: string, change?: Change): Promise<string | undefined> {
  const patch = { slides, canned: post.canned || canned, status: "ready" as const, progress: null };
  let changeId: string | undefined;
  if (change?.free) {
    const { free: _free, ...made } = change;
    changeId = await transaction(async client => {
      await updatePost(ownerId, post.id, patch, ["rendering"], runId, client);
      return (await appendEvent(ownerId, { postId: post.id, type: "post_changed", payload: { ...made, part: true, after: { assetIds: slides.assetIds } } }, client)).id;
    });
  } else if (change) changeId = await applyChange(ownerId, post.id, patch, { ...change, after: { assetIds: slides.assetIds } }, ["rendering"], runId);
  else await updatePost(ownerId, post.id, patch, ["rendering"], runId);
  await appendEvent(ownerId, { postId: post.id, type: "slides_rendered", payload: { reason, kind: isPoster(slides) ? "poster" : "design", count: slides.assetIds.length, errors: errorsIn(slides.checks), canned: patch.canned, ...(milliseconds === undefined ? {} : { milliseconds }), ...(revised === undefined ? {} : { revised }) } });
  return changeId;
}

/**
 * Starts a run that ends with drawn slides. If it fails while an earlier set is still on show, the post returns to
 * ready with that set and the reason in `slides.problem`; with nothing on show it fails like any other step.
 */
async function startRun(user: StudioUser, post: Post, options: { reuse: boolean; byHand?: true }, work: (run: Run) => Promise<void>): Promise<PostResponse> {
  const from = startableFrom(post, ["text_final", "ready"], "render");
  const runId = newRunId();
  const progress = startProgress("render", options.reuse ? { stage: "render", counts: { reuse: 1 } } : {});
  await updatePost(user.id, post.id, { status: "rendering", runId, error: null, progress }, from);
  void runPostStepInBackground(user.id, post.id, runId, "render", async () => {
    const run: Run = {
      ownerId: user.id, post, brand: await requireBrand(user.id, post.brandId), runId,
      keep: (slides, canned) => updatePost(user.id, post.id, { slides, ...(canned ? { canned } : {}) }, ["rendering"], runId),
    };
    try {
      await work(run);
    } catch (error) {
      if (error instanceof StaleRun) throw error;
      if (undrawable(error)) await dropUndrawable(run, options.reuse);
      const { slides } = await requirePost(user.id, post.id);
      if (!slides?.assetIds.length) throw error;
      logFailure("changing the slides", { step: "render", postId: post.id, runId }, error);
      const known = error instanceof AppError && /^[a-z][a-z_]{0,59}$/u.test(error.code);
      const problem = { code: known ? error.code : "step_failed", message: `${known ? error.message.slice(0, 500) : "The change did not work."} The slides shown are the ones from before.` };
      await updatePost(user.id, post.id, { slides: { ...slides, problem }, status: "ready", progress: null }, ["rendering"], runId);
      if (options.byHand) await answered(run, async () => tell({ ownerId: user.id, postId: post.id, language: languageOf(await listMessages(user.id, post.id)) }, problem.message));
    }
  }, progress);
  return { post: await postView(user.id, post.id) };
}

/** A message about work that is already stored: when it cannot be written, the work stands. */
const answered = (run: Run, write: () => Promise<unknown>) => write().catch(error => logFailure("telling about a word edit", { step: "render", postId: run.post.id, runId: run.runId }, error));

/** Stores words edited by hand and says so in the conversation. */
async function finishWords(user: StudioUser, run: Run, drawn: Drawn, change: Change) {
  const changeId = await finish(run, drawn, "text", change);
  await answered(run, () => afterWordEdit(user, run.post.id, changeId!, drawn.notes));
}

/** A set as undo puts it back: without the note about an attempt that failed. */
function clean<T extends PostSlides>(slides: T): T {
  const { problem: _problem, ...rest } = slides;
  return rest as T;
}

/** A poster whose pictures are those on show. */
function drawnPoster(poster: SlidePoster): SlidePoster {
  if (poster.stale || poster.assetIds.length !== poster.slides.length) throw new AppError("invalid_state", "Draw the slides before changing them.", 409);
  return poster;
}

async function rewordPoster(user: StudioUser, post: Post, poster: SlidePoster, lines: string[][]): Promise<PostResponse> {
  drawnPoster(poster);
  const changed = withLines(poster, lines).flatMap((slide, index) => (slide.lines.some((line, at) => line.text !== poster.slides[index].lines[at].text) ? [index] : []));
  if (!changed.length) throw new AppError("nothing_changed", "The words on the slides are the same as before.", 422);
  await assertWordEditLeft(user.id, post.id);
  return startRun(user, post, { reuse: true, byHand: true }, async run => {
    const drawn = await changeSlidesFor(run.ownerId, post, run.brand, [], { lines });
    await finishWords(user, run, drawn, { request: `Change the words on ${slideNames(changed)}.`, result: told(`I changed the words on ${slideNames(changed)}.`, drawn.notes), before: { slides: clean(poster) } });
  });
}

/** The `render` endpoint for everything but posts still on the old templates: a new set, resume, hand-edited text or a plain redraw. */
export async function renderDrawnSlides(user: StudioUser, post: Post, input: RenderRequest): Promise<PostResponse> {
  if (input.look || input.slides) throw new AppError("invalid_input", "These slides have no templates to choose from.", 400);
  if (input.texts && input.replan) throw new AppError("invalid_input", "Edit the text or design again, not both at once.", 400);
  const current = post.slides;
  if (input.texts) {
    if (isPoster(current)) return rewordPoster(user, post, current, input.texts);
    if (!isDesign(current)) throw new AppError("invalid_state", "Draw the slides before changing them.", 409);
    const next = withTexts(current, input.texts);
    return startRun(user, post, { reuse: true, byHand: true }, async run => {
      await run.keep!(next, false);
      await finishWords(user, run, { ...await resumeDesign(run, next), notes: [] }, { request: "Change the words on the slides.", result: "I changed the words on the slides.", before: { slides: clean(current) }, free: true });
    });
  }
  if (input.replan || !current || isPlan(current) || current.stale) {
    if (gapsIn(post.finalText ?? "").length) throw new AppError("gaps_left", "Fill in or leave out the gaps in the text first, then Kely draws the slides.", 409);
    refuseTrialRedo(Boolean(current?.assetIds.length));
    await assertRedesignLeft(user.id, post.id);
    return startRun(user, post, { reuse: false }, async run => { await finish(run, await drawSet(run, await ownPhotos(user.id, post.id)), "design"); });
  }
  return startRun(user, post, { reuse: true }, async run => {
    // Painted slides are stored whole, so there is nothing to draw again.
    if (isPoster(current)) await updatePost(user.id, post.id, { slides: clean(current), status: "ready", progress: null }, ["rendering"], run.runId);
    else await finish(run, await resumeDesign(run, current), current.todo === "revise" ? "design" : "again");
  });
}

/** `slides` (zero-based) may be changed and no other; without it all may. `said` is what the conversation shows as the request. */
export type SlideRequest = { request: string; said?: string; assetIds?: string[]; joins?: true; slides?: number[]; photos?: Asset[]; use?: PhotoUse; read?: string; note?: string };

const slideNames = (slides?: number[]) => (!slides ? "the slides" : slides.length === 1 ? `slide ${slides[0] + 1}` : `slides ${slides.slice(0, -1).map(index => index + 1).join(", ")} and ${slides.at(-1)! + 1}`);

const NOTES: Record<DrawNote, string> = {
  product_differs: "It differs a little from your photo, please compare them.",
  product_unchecked: "I couldn’t compare it with your photo, please take a look.",
  words_unchecked: "I couldn’t check the words on it, please read them once.",
  fell_back: "I couldn’t paint it well enough, so I set it in plain type around your photo.",
};
const told = (did: string, notes: DrawNote[], ...more: (string | undefined)[]) => [did, ...notes.map(note => NOTES[note]), ...more].filter(Boolean).join(" ");

/** ready → rendering → ready: the slides change as the owner asked. A picture to place has to end up on them. */
export async function reviseSlidesInWords(user: StudioUser, postId: string, input: SlideRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const before = post.slides;
  if (isPlan(before)) throw new AppError("invalid_state", "This older post only supports caption changes.", 409);
  if (!before) throw new AppError("invalid_state", "Draw the slides before changing them.", 409);
  if (isDesign(before)) drawnDesign(before); else drawnPoster(before);
  const { slides, request, photos = [], use, read } = input;
  if (slides?.some(index => !before.slides[index])) throw new AppError("invalid_input", "This slide does not exist.", 400);
  await assertWordEditLeft(user.id, postId);
  if (use?.as === "illustrate" && !studioNewPictures()) throw new AppError("illustration_off", "I can’t draw new illustrations here yet. I can place your photo or take it as an example.", 409);
  const change = (result: string): Change => ({ request: input.said ?? request, result, ...(input.assetIds?.length ? { assetIds: input.assetIds } : {}), ...(input.joins ? { joins: true } : {}), before: { slides: clean(before) } });
  const where = slideNames(slides);
  const placing = use?.as === "place" || use?.as === "illustrate";

  if (isPoster(before)) return startRun(user, post, { reuse: true }, async run => {
    const asked = [request, read && `From the photo: ${read}`, slides && slides.length > 1 && `Change only ${where}.`].filter(Boolean).join("\n");
    const drawn = await changeSlidesFor(user.id, post, run.brand, [], { slide: slides?.length === 1 ? slides[0] : null, request: asked, ...(placing ? { place: photos } : {}), ...(use?.as === "example" ? { examples: photos } : {}) });
    await finish(run, drawn, "words", change(told(placing ? `I made ${where} again around ${photos.length > 1 ? "your photos" : "your photo"}.` : `I changed ${where}.`, drawn.notes, input.note)));
  });

  return startRun(user, post, { reuse: true }, async run => {
    const placed: Awaited<ReturnType<typeof pictureFor>>[] = [];
    if (use?.as === "place" || use?.as === "illustrate") for (const photo of use.as === "illustrate" ? photos.slice(0, 1) : photos) placed.push(await pictureFor(user.id, run.brand, photo, use));
    const made = await changeDesign(run, before, { request, slides, read, place: placed.map(item => item.asset), ...(use && !placed.length ? { shown: { as: use.as, photos } } : {}) });
    const [first] = placed;
    const [what, it] = placed.length > 1 ? ["your photos", "them"] : ["your photo", "it"];
    const did = use?.as === "illustrate" ? `I drew an illustration after your photo and put it on ${where}.`
      : use?.as === "example" ? `I changed ${where} in the spirit of your example.`
      : !first ? `I changed ${where}.`
      : placed.every(item => item.asset.meta.newBackground) ? `I made a new background behind ${what} and put ${it} on ${where}. What is on ${it} is unchanged.`
      : placed.every(item => item.asset.meta.cutout) ? `I cut out ${what} and put ${it} on ${where}.`
      : placed.every(item => item.asset.meta.lightened) ? `I lightened ${what} and put ${it} on ${where}.`
      : `I put ${what} on ${where}.`;
    await finish(run, made, "words", change(told(did, [], placed.find(item => item.note)?.note, input.note)));
  });
}
