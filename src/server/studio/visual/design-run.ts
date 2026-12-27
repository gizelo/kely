import sharp from "sharp";
import { gapsIn, isDesign, MAX_SLIDE_REDESIGNS, MAX_SLIDE_WORD_EDITS, type Asset, type Brand, type Post, type PostResponse, type PostSlides, type RenderRequest, type ReviseSlidesRequest, type SlideCheck, type SlideDesign } from "../../../shared/studio";
import { AppError } from "../../errors";
import { heartbeat, logFailure, newRunId, reportStage, runPostStepInBackground, startableFrom, startProgress, type StudioUser } from "../background";
import { sitePage } from "../brand/look";
import { studioLive } from "../env";
import { appendEvent, applyChange, assertAssetRoom, assertTrialEdit, createAssets, getAsset, lastDrawnSlides, listAssets, postView, readAssetBytes, refuseTrialRedo, requireBrand, requirePost, slideChangesLeft, StaleRun, updatePost } from "../store";
import { changeSlides, chooseDesignImages, EXTENSIONS, designSlides, reviseSlides, type BrandLook, type Designed, type DesignBrief, type DesignImage, type DesignImageChoice } from "./design";
import { renderDesign, SLIDE_HEIGHT, SLIDE_WIDTH, type DesignRender } from "./renderer";
import { withSlideTexts } from "./sanitize";

// Measured sets of three to four slides weigh 0.3 to 1.3 MB, most of it photographs. Checked before a paid call.
const DESIGN_ROOM_BYTES = 3 * 1024 * 1024;

type Run = { ownerId: string; post: Post; brand: Brand; runId: string };

export const redesignLimit = () => new AppError("redesign_limit_reached", `This post has used its ${MAX_SLIDE_REDESIGNS} redesigns. Its slides stay as they are; you can still edit their text and the caption.`, 409);

/** Refuses a step that would leave the post without slides and without a way to get new ones. */
export async function assertRedesignLeft(ownerId: string, postId: string) {
  if ((await slideChangesLeft(ownerId, postId)).redesigns === 0) throw redesignLimit();
}

const errorsIn = (render: DesignRender) => render.checks.flat().filter(check => check.severity === "error").length;
const findingsOf = (checks: SlideCheck[][]) => checks.flatMap((list, index) => list.map(check => `slide ${index + 1}, ${check.message.replace(/\.$/u, "")}`));

async function loadImages(ownerId: string, choices: DesignImageChoice[]): Promise<DesignImage[]> {
  const loaded: DesignImage[] = [];
  for (const choice of choices) {
    const stored = await readAssetBytes(ownerId, choice.assetId).catch(error => { if (error instanceof AppError && error.code === "not_found") return null; throw error; });
    if (!stored || !(await sharp(stored.bytes).metadata().catch(() => null))) continue;
    loaded.push({ ...choice, resource: { body: stored.bytes, contentType: stored.asset.contentType } });
  }
  return loaded;
}

async function briefFor({ ownerId, post, brand }: Run, images: DesignImage[]): Promise<DesignBrief> {
  const current = await requirePost(ownerId, post.id);
  return { brand, post: current, caption: current.finalText, images };
}

/** The images a stored design names, with what the brand and post say about them today. */
async function storedImages({ ownerId, post, brand }: Run, design: SlideDesign): Promise<DesignImage[]> {
  const assets = [...await listAssets(ownerId, { brandId: brand.id }), ...await listAssets(ownerId, { postId: post.id })];
  return loadImages(ownerId, design.images.map(({ name, assetId }) => {
    const asset = assets.find(item => item.id === assetId);
    return { name, assetId, own: Boolean(asset?.postId), label: name.startsWith("logo.") ? `${brand.name} logo` : asset?.meta.label?.trim() || "no description" };
  }));
}

// A call that brings no slides is not counted: a post whose last redesign failed would be left with nothing to show.
async function counted(run: Run, type: "slide_design_used" | "slide_words_used", call: () => Promise<Designed>): Promise<Designed> {
  const designed = await call();
  await appendEvent(run.ownerId, { postId: run.post.id, type });
  return designed;
}

const undrawable = (error: unknown) => error instanceof AppError && error.code === "design_undrawable";

/** What a post keeps when its new markup cannot be drawn at all: the slides from before, or a request to design again. */
async function dropUndrawable({ ownerId, post, runId }: Run, designed: boolean) {
  const before = post.slides;
  const unfinished = isDesign(before) && Boolean(before.todo);
  if (designed || unfinished) await appendEvent(ownerId, { postId: post.id, type: "slide_design_void" });
  const slides: PostSlides | null = !before?.assetIds.length ? null : unfinished ? { ...before, stale: true } : before;
  await updatePost(ownerId, post.id, { slides }, ["rendering"], runId);
}

async function draw(design: SlideDesign, images: DesignImage[]): Promise<DesignRender> {
  reportStage("render", { slides: design.slides.length });
  await heartbeat();
  const render = await renderDesign({ css: design.css, slides: design.slides, images: new Map(images.map(image => [image.name, image.resource])) });
  await heartbeat();
  return render;
}

const keep = (run: Run, slides: SlideDesign, canned: boolean) => updatePost(run.ownerId, run.post.id, { slides, ...(canned ? { canned } : {}) }, ["rendering"], run.runId);

async function finish(run: Run, design: SlideDesign, render: DesignRender, reason: string, canned: boolean, revised?: boolean, change?: { request: string; result: string; assetId?: string; before: { slides: SlideDesign } }) {
  const { ownerId, post, runId } = run;
  const label = run.post.canned || canned ? { canned: true } : {};
  const stored = await createAssets(ownerId, render.pngs.map((bytes, index) => ({ postId: post.id, kind: "slide" as const, contentType: "image/png" as const, bytes, meta: { index, width: SLIDE_WIDTH, height: SLIDE_HEIGHT, ...label } })));
  const { todo: _todo, stale: _stale, problem: _problem, ...finished } = design;
  const assetIds = stored.map(asset => asset.id);
  const patch = { slides: { ...finished, assetIds, checks: render.checks }, canned: post.canned || canned, status: "ready" as const, progress: null };
  if (change) await applyChange(ownerId, post.id, patch, { ...change, after: { assetIds } }, ["rendering"], runId);
  else await updatePost(ownerId, post.id, patch, ["rendering"], runId);
  await appendEvent(ownerId, { postId: post.id, type: "slides_rendered", payload: { reason, count: design.slides.length, milliseconds: render.milliseconds, errors: errorsIn(render), canned: post.canned || canned, ...(revised === undefined ? {} : { revised }) } });
}

/**
 * Draws a design, lets the model look at it once and draws the corrected one. Each paid answer is stored before it is
 * drawn. Without a usable revision the first render stands if its checks found no error, or if this is already the
 * second attempt at the revision.
 */
async function drawAndRevise(run: Run, design: SlideDesign, images: DesignImage[], options: { removed: string[]; canned: boolean; secondAttempt: boolean }) {
  const first = await draw(design, images);
  let best = { design, render: first, revised: false };
  let canned = options.canned;
  try {
    const revised = await reviseSlides({ ownerId: run.ownerId, postId: run.post.id }, await briefFor(run, images), { ...design, caption: null }, first.pngs, [...findingsOf(first.checks), ...options.removed]);
    canned ||= revised.canned;
    const next: SlideDesign = { ...design, css: revised.css, slides: revised.slides, todo: "draw" };
    await keep(run, next, canned);
    const second = await draw(next, images);
    if (errorsIn(second) <= errorsIn(first)) best = { design: next, render: second, revised: true };
  } catch (error) {
    if (error instanceof StaleRun) throw error;
    if (errorsIn(first) > 0 && !options.secondAttempt && !undrawable(error)) throw error;
    logFailure("slide revision (the first render is kept)", { step: "render", postId: run.post.id, runId: run.runId }, error);
  }
  await finish(run, best.design, best.render, "design", canned, best.revised);
}

async function lookOf({ ownerId, post, brand }: Run, brandAssets: Asset[]): Promise<BrandLook> {
  const bytes = async (assetId: string) => (await readAssetBytes(ownerId, assetId).catch(() => null))?.bytes ?? null;
  const page = sitePage(brandAssets);
  const previous = await Promise.all((await lastDrawnSlides(ownerId, brand.id, post.id)).map(bytes));
  return { site: page ? await bytes(page.id) : null, previous: previous.filter(png => png !== null) };
}

async function designAgain(run: Run) {
  const { ownerId, post, brand } = run;
  await assertAssetRoom(ownerId, DESIGN_ROOM_BYTES);
  const postAssets = (await listAssets(ownerId, { postId: post.id })).filter(asset => !(studioLive() && asset.kind === "illustration" && asset.meta.canned));
  const brandAssets = await listAssets(ownerId, { brandId: brand.id });
  const choices = chooseDesignImages(brand, brandAssets, postAssets, post.finalText ?? "", post.withPictures);
  const images = await loadImages(ownerId, choices);
  const brief = await briefFor(run, images);
  const look = await lookOf(run, brandAssets);
  const designed = await counted(run, "slide_design_used", () => designSlides({ ownerId, postId: post.id }, brief, look));
  const design: SlideDesign = { kind: "design", css: designed.css, slides: designed.slides, images: images.map(({ name, assetId }) => ({ name, assetId })), assetIds: post.slides?.assetIds ?? [], todo: "revise" };
  await keep(run, design, designed.canned);
  await drawAndRevise(run, design, images, { removed: designed.removed, canned: designed.canned, secondAttempt: false });
}

/**
 * Starts a run that ends with drawn slides. If it fails while an earlier set is still on show, the post returns to
 * ready with that set and the reason in `slides.problem`; with nothing on show it fails like any other step.
 */
async function startRun(user: StudioUser, post: Post, options: { reuse: boolean }, work: (run: Run) => Promise<void>): Promise<PostResponse> {
  const from = startableFrom(post, ["text_final", "ready"], "render");
  const runId = newRunId();
  const progress = startProgress("render", options.reuse ? { stage: "render", counts: { reuse: 1 } } : {});
  await updatePost(user.id, post.id, { status: "rendering", runId, error: null, progress }, from);
  void runPostStepInBackground(user.id, post.id, runId, "render", async () => {
    const run: Run = { ownerId: user.id, post, brand: await requireBrand(user.id, post.brandId), runId };
    try {
      await work(run);
    } catch (error) {
      if (error instanceof StaleRun) throw error;
      if (undrawable(error)) await dropUndrawable(run, !options.reuse);
      const { slides } = await requirePost(user.id, post.id);
      if (!slides?.assetIds.length) throw error;
      logFailure("changing the slides", { step: "render", postId: post.id, runId }, error);
      const known = error instanceof AppError && /^[a-z][a-z_]{0,59}$/u.test(error.code);
      const problem = { code: known ? error.code : "step_failed", message: `${known ? error.message.slice(0, 500) : "The change did not work."} The slides shown are the ones from before.` };
      await updatePost(user.id, post.id, { slides: { ...slides, problem }, status: "ready", progress: null }, ["rendering"], runId);
    }
  }, progress);
  return { post: await postView(user.id, post.id) };
}

/** A design whose markup is what the PNGs on show were drawn from. */
function drawnDesign(slides: PostSlides | null): SlideDesign {
  if (!isDesign(slides) || slides.todo || slides.assetIds.length !== slides.slides.length) throw new AppError("invalid_state", "Draw the slides before changing them.", 409);
  return slides;
}

/** The `render` endpoint for everything but posts still on the old templates: design, resume, hand-edited text or a plain redraw. */
export async function renderDesignSlides(user: StudioUser, post: Post, input: RenderRequest): Promise<PostResponse> {
  if (input.look || input.slides) throw new AppError("invalid_input", "These slides have no templates to choose from.", 400);
  if (input.texts && input.replan) throw new AppError("invalid_input", "Edit the text or design again, not both at once.", 400);
  if (input.texts) {
    const design = drawnDesign(post.slides);
    const names = design.images.map(image => image.name);
    const slides = input.texts.length === design.slides.length ? design.slides.map((html, index) => withSlideTexts(html, input.texts![index], names)) : [];
    if (!slides.length || slides.some(html => !html || html.length > 40_000)) throw new AppError("invalid_input", "The text does not match these slides. Reload the page and try again.", 400);
    return startRun(user, post, { reuse: true }, async run => {
      const next: SlideDesign = { ...design, slides: slides as string[], todo: "draw" };
      await keep(run, next, false);
      await finish(run, next, await draw(next, await storedImages(run, next)), "text", false);
    });
  }
  const current = post.slides;
  if (input.replan || !isDesign(current) || current.stale) {
    if (gapsIn(post.finalText ?? "").length) throw new AppError("gaps_left", "Fill in or leave out the gaps in the text first, then Kely draws the slides.", 409);
    refuseTrialRedo(Boolean(current?.assetIds.length));
    await assertRedesignLeft(user.id, post.id);
    return startRun(user, post, { reuse: false }, designAgain);
  }
  return startRun(user, post, { reuse: true }, async run => {
    const images = await storedImages(run, current);
    if (current.todo === "revise") await drawAndRevise(run, current, images, { removed: [], canned: false, secondAttempt: true });
    else await finish(run, current, await draw(current, images), "again", false);
  });
}

const MAX_STORED_IMAGES = 12;

/** Adds a photo sent with a request to the pictures a design may name, dropping an unused one when the list is full. */
function withPhoto(design: SlideDesign, photo: Asset): { design: SlideDesign; name: string } {
  const known = design.images.find(image => image.assetId === photo.id);
  if (known) return { design, name: known.name };
  const markup = [design.css, ...design.slides].join("\n");
  const images = [...design.images];
  while (images.length >= MAX_STORED_IMAGES) {
    const spare = images.findLastIndex(image => !markup.includes(`assets/${image.name}`));
    if (spare < 0) throw new AppError("too_many_assets", "These slides already use as many pictures as they can hold.", 409);
    images.splice(spare, 1);
  }
  const name = `picture-${photo.id.slice(0, 8)}.${EXTENSIONS[photo.contentType]}`;
  return { design: { ...design, images: [...images, { name, assetId: photo.id }] }, name };
}

/**
 * POST /api/studio/posts/:id/revise-slides. ready → rendering → ready: one model call changes the slides as the owner
 * asked. With `slide` only that one may look different; with `assetId` the photo sent along has to end up on the slides.
 */
export async function reviseSlidesInWords(user: StudioUser, postId: string, input: ReviseSlidesRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const before = drawnDesign(post.slides);
  const { slide, request } = input;
  if (slide !== undefined && !before.slides[slide]) throw new AppError("invalid_input", "This slide does not exist.", 400);
  const photo = input.assetId ? await getAsset(user.id, input.assetId) : null;
  if (input.assetId && (photo?.postId !== postId || photo.kind !== "photo" || photo.meta.hidden)) throw new AppError("not_found", "That photo is not part of this post.", 404);
  await assertTrialEdit(user.id);
  if ((await slideChangesLeft(user.id, postId)).wordEdits === 0) throw new AppError("word_edit_limit_reached", `This post has used its ${MAX_SLIDE_WORD_EDITS} slide changes. You can still change the caption.`, 409);
  const { design, name } = photo ? withPhoto(before, photo) : { design: before, name: null };
  return startRun(user, post, { reuse: true }, async run => {
    await assertAssetRoom(user.id, DESIGN_ROOM_BYTES);
    const images = await storedImages(run, design);
    const pngs = await Promise.all(before.assetIds.map(async id => (await readAssetBytes(user.id, id)).bytes));
    const brief = await briefFor(run, images);
    const changed = await counted(run, "slide_words_used", () => changeSlides({ ownerId: user.id, postId }, brief, design, pngs, request, { slide, photo: images.find(image => image.name === name) }));
    if (changed.css.trim() === design.css.trim() && changed.slides.every((html, index) => html === design.slides[index])) throw new AppError("nothing_changed", "I found nothing to change for this request. Try saying it another way.", 422);
    if (name && ![changed.css, ...changed.slides].some(markup => markup.includes(`assets/${name}`))) throw new AppError("photo_not_used", "I couldn't place your photo. Tell me which slide it belongs on.", 422);
    const next: SlideDesign = { ...design, css: changed.css, slides: changed.slides, todo: "draw" };
    // Shared CSS can change other slides even when their markup is the same, so the drawn slides are compared before
    // any of it is stored.
    const render = await draw(next, images);
    const spills = (drawn: Buffer[]) => slide !== undefined && render.pngs.some((png, index) => index !== slide && !png.equals(drawn[index]));
    // A newer browser or font draws the same markup differently, so a difference counts only against a fresh drawing.
    const baseline = spills(pngs) ? (await draw(design, images)).pngs : pngs;
    if (spills(baseline)) throw new AppError("scope_mismatch", "The change affected other slides. Try a more specific request.", 422);
    if (render.pngs.length === baseline.length && render.pngs.every((png, index) => png.equals(baseline[index]))) throw new AppError("nothing_changed", "Nothing on the slides looks different after that. Try saying it another way.", 422);
    const { problem: _problem, ...clean } = before;
    const where = slide === undefined ? "the slides" : `slide ${slide + 1}`;
    await finish(run, next, render, "words", changed.canned, undefined, {
      request: request.replace(/^On slide [1-6] only: |^On every slide: /u, ""), result: photo ? `I put your photo on ${where}.` : `I changed ${where}.`,
      ...(photo ? { assetId: photo.id } : {}), before: { slides: clean },
    });
  });
}
