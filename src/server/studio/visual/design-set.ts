import sharp from "sharp";
import type { Asset, Brand, Post, SlideCheck, SlideDesign } from "../../../shared/studio";
import { AppError } from "../../errors";
import { heartbeat, logFailure, reportStage } from "../background";
import { sitePage } from "../brand/look";
import { kitFonts } from "../brand/site-fonts";
import { studioLive } from "../env";
import { appendEvent, assertAssetRoom, createAssets, lastDrawnSlides, listAssets, readAssetBytes, StaleRun } from "../store";
import { changeSlides, chooseDesignImages, designSlides, EXTENSIONS, reviseSlides, type BrandLook, type DesignBrief, type Designed, type DesignImage, type DesignImageChoice, type SentPictures } from "./design";
import { renderDesign, SLIDE_HEIGHT, SLIDE_WIDTH, type DesignRender } from "./renderer";
import { withSlideTexts } from "./sanitize";

// Measured sets of three to four slides weigh 0.3 to 1.3 MB, most of it photographs. Checked before a paid call.
const DESIGN_ROOM_BYTES = 3 * 1024 * 1024;

/** One piece of work on the slides of a post. `keep` stores a paid answer before it is drawn, for a run that can be resumed. */
export type DesignRun = { ownerId: string; post: Post; brand: Brand; keep?: (design: SlideDesign, canned: boolean) => Promise<unknown> };
/** Slides whose pictures are stored; the post itself is not touched yet. */
export type MadeDesign = { slides: SlideDesign; canned: boolean; milliseconds: number; revised?: boolean };

export const errorsIn = (checks: SlideCheck[][] = []) => checks.flat().filter(check => check.severity === "error").length;
const findingsOf = (checks: SlideCheck[][]) => checks.flatMap((list, index) => list.map(check => `slide ${index + 1}, ${check.message.replace(/\.$/u, "")}`));
export const undrawable = (error: unknown) => error instanceof AppError && error.code === "design_undrawable";

async function loadImages(ownerId: string, choices: DesignImageChoice[]): Promise<DesignImage[]> {
  const loaded: DesignImage[] = [];
  for (const choice of choices) {
    const stored = await readAssetBytes(ownerId, choice.assetId).catch(error => { if (error instanceof AppError && error.code === "not_found") return null; throw error; });
    if (!stored || !(await sharp(stored.bytes).metadata().catch(() => null))) continue;
    loaded.push({ ...choice, resource: { body: stored.bytes, contentType: stored.asset.contentType } });
  }
  return loaded;
}

const briefFor = ({ post, brand }: DesignRun, images: DesignImage[]): DesignBrief => ({ brand, post, caption: post.finalText, images });

/** The images a stored design names, with what the brand and post say about them today. */
async function storedImages({ ownerId, post, brand }: DesignRun, design: SlideDesign): Promise<DesignImage[]> {
  const assets = [...await listAssets(ownerId, { brandId: brand.id }), ...await listAssets(ownerId, { postId: post.id })];
  return loadImages(ownerId, design.images.map(({ name, assetId }) => {
    const asset = assets.find(item => item.id === assetId);
    return { name, assetId, own: Boolean(asset?.postId), label: name.startsWith("logo.") ? `${brand.name} logo` : `${asset?.meta.label?.trim() || "no description"}${asset?.meta.cutout ? " (cut out)" : ""}` };
  }));
}

// A call that brings no slides is not counted: a post whose last redesign failed would be left with nothing to show.
async function counted(run: DesignRun, type: "slide_design_used" | "slide_words_used", call: () => Promise<Designed>): Promise<Designed> {
  const designed = await call();
  await appendEvent(run.ownerId, { postId: run.post.id, type });
  return designed;
}

async function draw({ ownerId, brand }: DesignRun, design: SlideDesign, images: DesignImage[]): Promise<DesignRender> {
  reportStage("render", { slides: design.slides.length });
  await heartbeat();
  const fonts = await Promise.all(kitFonts(brand.kit, await listAssets(ownerId, { brandId: brand.id })).map(async ({ id, meta }) => ({ family: meta.family!, weight: meta.weight ?? 400, bytes: (await readAssetBytes(ownerId, id)).bytes })));
  const render = await renderDesign({ css: design.css, slides: design.slides, images: new Map(images.map(image => [image.name, image.resource])), fonts });
  await heartbeat();
  return render;
}

async function stored({ ownerId, post }: DesignRun, design: SlideDesign, render: DesignRender, canned: boolean): Promise<MadeDesign> {
  const label = post.canned || canned ? { canned: true } : {};
  const assets = await createAssets(ownerId, render.pngs.map((bytes, index) => ({ postId: post.id, kind: "slide" as const, contentType: "image/png" as const, bytes, meta: { index, width: SLIDE_WIDTH, height: SLIDE_HEIGHT, ...label } })));
  const { todo: _todo, stale: _stale, problem: _problem, ...finished } = design;
  return { slides: { ...finished, assetIds: assets.map(asset => asset.id), checks: render.checks }, canned, milliseconds: render.milliseconds };
}

/**
 * Draws a design, lets the model look at it once and draws the corrected one. Each paid answer is kept before it is
 * drawn. Without a usable revision the first render stands if its checks found no error, or if this is already the
 * second attempt at the revision.
 */
async function drawAndRevise(run: DesignRun, design: SlideDesign, images: DesignImage[], options: { removed: string[]; canned: boolean; secondAttempt: boolean }): Promise<MadeDesign> {
  const first = await draw(run, design, images);
  let best = { design, render: first, revised: false };
  let canned = options.canned;
  try {
    const revised = await reviseSlides({ ownerId: run.ownerId, postId: run.post.id }, briefFor(run, images), { ...design, caption: null }, first.pngs, [...findingsOf(first.checks), ...options.removed]);
    canned ||= revised.canned;
    const next: SlideDesign = { ...design, css: revised.css, slides: revised.slides, todo: "draw" };
    await run.keep?.(next, canned);
    const second = await draw(run, next, images);
    if (errorsIn(second.checks) <= errorsIn(first.checks)) best = { design: next, render: second, revised: true };
  } catch (error) {
    if (error instanceof StaleRun) throw error;
    if (errorsIn(first.checks) > 0 && !options.secondAttempt && !undrawable(error)) throw error;
    logFailure("slide revision (the first render is kept)", { step: "render", postId: run.post.id }, error);
  }
  return { ...await stored(run, best.design, best.render, canned), revised: best.revised };
}

async function lookOf({ ownerId, post, brand }: DesignRun, brandAssets: Asset[], postAssets: Asset[]): Promise<BrandLook> {
  const bytes = async (assetId: string) => (await readAssetBytes(ownerId, assetId).catch(() => null))?.bytes ?? null;
  const page = sitePage(brandAssets);
  const previous = await Promise.all((await lastDrawnSlides(ownerId, brand.id, post.id)).map(bytes));
  const examples = await Promise.all(postAssets.filter(asset => asset.meta.use === "example" && !asset.meta.hidden).slice(0, 2).map(asset => bytes(asset.id)));
  return { site: page ? await bytes(page.id) : null, previous: previous.filter(png => png !== null), examples: examples.filter(example => example !== null) };
}

/** A new set, designed as HTML. `photos` belong to the post whoever stored them; `wish` is what the owner said about the picture. */
export async function designSet(run: DesignRun, photos: Asset[] = [], wish?: string): Promise<MadeDesign> {
  const { ownerId, post, brand } = run;
  await assertAssetRoom(ownerId, DESIGN_ROOM_BYTES);
  const ours = new Set(photos.map(photo => photo.id));
  const postAssets = [...photos.map(photo => ({ ...photo, postId: post.id })), ...(await listAssets(ownerId, { postId: post.id })).filter(asset => !ours.has(asset.id) && !(studioLive() && asset.kind === "illustration" && asset.meta.canned))];
  const brandAssets = (await listAssets(ownerId, { brandId: brand.id })).filter(asset => !ours.has(asset.id));
  const images = await loadImages(ownerId, chooseDesignImages(brand, brandAssets, postAssets, post.finalText ?? "", post.withPictures));
  const look = await lookOf(run, brandAssets, postAssets);
  const designed = await counted(run, "slide_design_used", () => designSlides({ ownerId, postId: post.id }, briefFor(run, images), look, wish));
  const design: SlideDesign = { kind: "design", css: designed.css, slides: designed.slides, images: images.map(({ name, assetId }) => ({ name, assetId })), assetIds: post.slides?.assetIds ?? [], todo: "revise" };
  await run.keep?.(design, designed.canned);
  return drawAndRevise(run, design, images, { removed: designed.removed, canned: designed.canned, secondAttempt: false });
}

/** Goes on from a stored design: finishes what is left to do, or only draws it again. */
export async function resumeDesign(run: DesignRun, design: SlideDesign): Promise<MadeDesign> {
  const images = await storedImages(run, design);
  if (design.todo === "revise") return drawAndRevise(run, design, images, { removed: [], canned: false, secondAttempt: true });
  return stored(run, design, await draw(run, design, images), false);
}

/** A design whose markup is what the PNGs on show were drawn from. */
export function drawnDesign(design: SlideDesign): SlideDesign {
  if (design.todo || design.assetIds.length !== design.slides.length) throw new AppError("invalid_state", "Draw the slides before changing them.", 409);
  return design;
}

/** The design with the words typed by hand in place of its own. */
export function withTexts(design: SlideDesign, texts: string[][]): SlideDesign {
  const names = drawnDesign(design).images.map(image => image.name);
  const slides = texts.length === design.slides.length ? design.slides.map((html, index) => withSlideTexts(html, texts[index], names)) : [];
  if (!slides.length || slides.some(html => !html || html.length > 40_000)) throw new AppError("invalid_input", "The text does not match these slides. Reload the page and try again.", 400);
  return { ...design, slides: slides as string[], todo: "draw" };
}

const MAX_STORED_IMAGES = 12;

/** Adds a photo to the pictures a design may name, dropping an unused one when the list is full. */
function withPhoto(design: SlideDesign, photo: Asset, wanted: string[]): { design: SlideDesign; name: string } {
  const known = design.images.find(image => image.assetId === photo.id);
  if (known) return { design, name: known.name };
  const markup = [design.css, ...design.slides].join("\n");
  const images = [...design.images];
  while (images.length >= MAX_STORED_IMAGES) {
    const spare = images.findLastIndex(image => !wanted.includes(image.name) && !markup.includes(`assets/${image.name}`));
    if (spare < 0) throw new AppError("too_many_assets", "These slides already use as many pictures as they can hold.", 409);
    images.splice(spare, 1);
  }
  const name = `picture-${photo.id.slice(0, 8)}.${EXTENSIONS[photo.contentType]}`;
  return { design: { ...design, images: [...images, { name, assetId: photo.id }] }, name };
}

/** `slides` (zero-based) may be changed and no other; without it all may. `place` has to end up on them, `offer` may. */
export type DesignChange = { request: string; slides?: number[]; place?: Asset[]; offer?: Asset[]; shown?: { as: SentPictures["as"]; photos: Asset[] }; read?: string };

/** One model call changes the slides as the owner asked. */
export async function changeDesign(run: DesignRun, before: SlideDesign, { request, slides, place = [], offer = [], shown, read }: DesignChange): Promise<MadeDesign> {
  const { ownerId, post } = run;
  await assertAssetRoom(ownerId, DESIGN_ROOM_BYTES);
  let design = drawnDesign(before);
  const added: string[] = [];
  const add = (photo: Asset) => {
    const next = withPhoto(design, photo, added);
    design = next.design;
    added.push(next.name);
    return next.name;
  };
  const picture = async (asset: Asset, name?: string) => ({ name, resource: { body: (await readAssetBytes(ownerId, asset.id)).bytes, contentType: asset.contentType } });
  const names = place.map(add);
  const placed = place.length ? { as: "place" as const, pictures: await Promise.all(place.map((asset, index) => picture(asset, names[index]))) } : null;
  const open = offer.filter(photo => !before.images.some(image => image.assetId === photo.id) && !place.some(other => other.id === photo.id));
  const optional = open.length ? { as: "offer" as const, pictures: await Promise.all(open.map(asset => picture(asset, add(asset)))) } : null;
  const seen = shown?.photos.length ? { as: shown.as, pictures: await Promise.all(shown.photos.map(asset => picture(asset))) } : null;
  const images = await storedImages(run, design);
  const pngs = await Promise.all(before.assetIds.map(async id => (await readAssetBytes(ownerId, id)).bytes));
  const changed = await counted(run, "slide_words_used", () => changeSlides({ ownerId, postId: post.id }, briefFor(run, images), design, pngs, request, { slides, sent: [placed, optional, seen].filter(item => item !== null), read }));
  if (changed.css.trim() === design.css.trim() && changed.slides.every((html, index) => html === design.slides[index])) throw new AppError("nothing_changed", "I found nothing to change for this request. Try saying it another way.", 422);
  const markup = [changed.css, ...changed.slides].join("\n");
  if (names.some(name => !markup.includes(`assets/${name}`))) throw new AppError("photo_not_used", "I couldn't place your photo. Tell me which slide it belongs on.", 422);
  const next: SlideDesign = { ...design, css: changed.css, slides: changed.slides, todo: "draw" };
  // Shared CSS can change other slides even when their markup is the same, so the drawn slides are compared before
  // any of it is stored.
  const render = await draw(run, next, images);
  const spills = (drawn: Buffer[]) => slides !== undefined && render.pngs.some((png, index) => !slides.includes(index) && !png.equals(drawn[index]));
  // A newer browser or font draws the same markup differently, so a difference counts only against a fresh drawing.
  const baseline = spills(pngs) ? (await draw(run, design, images)).pngs : pngs;
  if (spills(baseline)) throw new AppError("scope_mismatch", "The change affected other slides. Try a more specific request.", 422);
  if (render.pngs.length === baseline.length && render.pngs.every((png, index) => png.equals(baseline[index]))) throw new AppError("nothing_changed", "Nothing on the slides looks different after that. Try saying it another way.", 422);
  return stored(run, next, render, changed.canned);
}
