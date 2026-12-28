import { zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { isDesign, isPlan, type Asset, type Brand, type ExportQuery, type LookId, type PostResponse, type RenderRequest, type SlideSpec } from "../../../shared/studio";
import { AppError } from "../../errors";
import { isBudgetStop } from "../spend";
import { heartbeat, logFailure, newRunId, reportCount, reportStage, runPostStepInBackground, startableFrom, startProgress, type StudioUser } from "../background";
import { studioLive, studioNewPictures } from "../env";
import { appendEvent, assertAssetRoom, createAssets, isStorageFull, listAssets, postView, readAssetBytes, requireBrand, requirePost, updatePost } from "../store";
import { renderDrawnSlides } from "./design-run";
import { createIllustration } from "./illustration";
import { awaitsIllustration, MAX_NEW_PICTURES, photosFrom, placeableImages, planSlides } from "./plan";
import { renderSlideSet, SLIDE_HEIGHT, SLIDE_WIDTH, type Resource } from "./renderer";
import { renderBrand } from "./tokens";

// Six slide PNGs average about 0.75 MB; checked before a paid plan, while the exact sum is checked when they are stored.
const SLIDE_SET_ROOM_BYTES = 1024 * 1024;

function mergeEdits(current: SlideSpec[], edits: SlideSpec[]): SlideSpec[] {
  if (edits.length !== current.length || edits.some((slide, index) => slide.archetype !== current[index].archetype)) {
    throw new AppError("invalid_input", "Only the text of the planned slides can be edited; plan the slides again to change the slides themselves.", 400);
  }
  return edits.map((slide, index) => {
    const { image, art } = current[index];
    return { archetype: slide.archetype, slots: slide.slots, ...(image ? { image } : {}), ...(art ? { art } : {}) };
  });
}

async function optionalBytes(ownerId: string, assetId: string): Promise<Resource | null> {
  try {
    const { asset, bytes } = await readAssetBytes(ownerId, assetId);
    return { body: bytes, contentType: asset.contentType };
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") return null;
    throw error;
  }
}

async function renderForPost(ownerId: string, postId: string, brand: Brand, brandAssets: Asset[], postAssets: Asset[], slides: SlideSpec[], look: LookId, finalText: string) {
  const logo = brand.kit?.logo.assetId ? await optionalBytes(ownerId, brand.kit.logo.assetId) : null;
  const prepared = await renderBrand(brand, logo);
  const allowed = new Set(placeableImages(brandAssets, postAssets).map(asset => asset.id));
  const images = new Map<string, Resource>();
  for (const slide of slides) {
    if (!slide.image) continue;
    const image = allowed.has(slide.image.assetId) ? await optionalBytes(ownerId, slide.image.assetId) : null;
    if (!image) throw new AppError("image_missing", "A photo used on the slides is no longer available. Plan the slides again.", 409);
    images.set(slide.image.assetId, image);
  }
  const grounding = { text: finalText, names: [prepared.brand.handle, brand.name, brand.website].filter(Boolean) };
  return renderSlideSet({ slides, look, language: brand.language, brand: prepared.brand, seed: postId, grounding }, { logo: prepared.logo, images });
}

/**
 * POST /api/studio/posts/:id/render. text_final | ready | failed(render) → rendering, returns at once. A post whose
 * slides were made with the templates is redrawn from its plan; every other set is painted or designed (design-run.ts).
 */
export async function renderSlides(user: StudioUser, postId: string, input: RenderRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  startableFrom(post, ["text_final", "ready"], "render");
  if (!post.finalText) throw new AppError("invalid_state", "Choose a variant before rendering slides.", 409);
  if (isPlan(post.slides) && !post.slides.stale && !input.replan) return renderPlannedSlides(user, postId, input);
  return renderDrawnSlides(user, post, input);
}

/**
 * Plans the slides with one model step when there is no plan yet or `replan` is set; a look change, hand-edited
 * slot text or a plain retry only re-renders the stored plan, without any model call. A post's first plan is stored
 * (without PNGs) as soon as it is made, so a failed first render is retried without planning or paying again; a new
 * plan for a post that already has a render replaces it only once its own render succeeds.
 */
async function renderPlannedSlides(user: StudioUser, postId: string, input: RenderRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const from = startableFrom(post, ["text_final", "ready"], "render");
  const finalText = post.finalText;
  if (!finalText) throw new AppError("invalid_state", "Choose a variant before rendering slides.", 409);
  if ((post.slides && !isPlan(post.slides)) || input.texts) throw new AppError("invalid_input", "These slides are edited slot by slot.", 400);
  const current = post.slides;
  if (input.slides && (!current || current.stale)) throw new AppError("invalid_state", "Plan the slides before editing their text.", 409);
  if (input.slides && input.replan) throw new AppError("invalid_input", "Edit the text or plan again, not both at once.", 400);
  const edited = input.slides && current ? mergeEdits(current.slides, input.slides) : undefined;
  const replan = input.replan === true || !current || current.stale === true;
  const reason = replan ? "plan" : edited ? "edit" : input.look && input.look !== current?.look ? "look" : "again";

  const runId = newRunId();
  const progress = startProgress("render", replan ? {} : { stage: "render", counts: { reuse: 1 } });
  await updatePost(user.id, postId, { status: "rendering", runId, error: null, progress }, from);
  void runPostStepInBackground(user.id, postId, runId, "render", async () => {
    const brand = await requireBrand(user.id, post.brandId);
    const look = input.look ?? current?.look ?? brand.kit?.look ?? "editorial";
    const brandAssets = await listAssets(user.id, { brandId: brand.id });
    const postAssets = await listAssets(user.id, { postId });
    let slides: SlideSpec[];
    let canned = false;
    let renderAssets = postAssets;
    if (replan) {
      await assertAssetRoom(user.id, SLIDE_SET_ROOM_BYTES);
      // A placeholder made in canned mode is never offered to a live plan.
      const offered = studioLive() ? postAssets.filter(asset => !(asset.kind === "illustration" && asset.meta.canned)) : postAssets;
      const photos = post.withPictures ? photosFrom(brandAssets, brand, offered, finalText) : [];
      const planned = await planSlides(user.id, postId, { finalText, platform: post.platform, brand, photos, pictures: post.withPictures, newPictures: studioNewPictures() });
      const wanted = planned.slides.filter(awaitsIllustration).length;
      if (wanted) reportStage("pictures", { slides: planned.slides.length, wanted, made: 0 });
      const filled = await fillIllustrations(user.id, postId, brand, look, planned.slides);
      slides = filled.slides;
      canned = planned.canned;
      if (filled.made) renderAssets = await listAssets(user.id, { postId });
      if (!current?.assetIds.length) await updatePost(user.id, postId, { slides: { look, slides, assetIds: [] }, canned: post.canned || canned }, ["rendering"], runId);
      await appendEvent(user.id, {
        postId, type: "slides_planned",
        payload: { count: slides.length, archetypes: slides.map(slide => slide.archetype), calls: planned.calls, canned, withPictures: post.withPictures, illustrations: filled.made, illustrationsDropped: filled.dropped, illustrationUsd: filled.costUsd },
      });
    } else {
      slides = edited ?? current!.slides;
    }
    reportStage("render", { slides: slides.length });
    await heartbeat();
    const rendered = await renderForPost(user.id, postId, brand, brandAssets, renderAssets, slides, look, finalText);
    await heartbeat();
    if (rendered.blocked.length) throw new AppError("render_blocked_request", "The slide page tried to load something that is not a local file, so the render was stopped.", 500);
    const stored = await createAssets(user.id, rendered.pngs.map((bytes, index) => ({ postId, kind: "slide" as const, contentType: "image/png" as const, bytes, meta: { index, width: SLIDE_WIDTH, height: SLIDE_HEIGHT, ...(post.canned || canned ? { canned: true } : {}) } })));
    const assetIds = stored.map(asset => asset.id);
    await updatePost(user.id, postId, { slides: { look, slides, assetIds, checks: rendered.checks }, canned: post.canned || canned, status: "ready", progress: null }, ["rendering"], runId);
    const errors = rendered.checks.flat().filter(check => check.severity === "error").length;
    await appendEvent(user.id, { postId, type: edited ? "slide_text_edited" : "slides_rendered", payload: { reason, count: slides.length, look, milliseconds: rendered.milliseconds, errors, canned: post.canned || canned } });
  }, progress);
  return { post: await postView(user.id, postId) };
}

/**
 * Makes the illustrations the plan asked for, within the per-post cap. An image slide whose illustration fails is
 * dropped while the carousel keeps at least three slides; otherwise the step fails. Nothing is retried.
 */
async function fillIllustrations(ownerId: string, postId: string, brand: Brand, look: LookId, planned: SlideSpec[]) {
  const cap = planned.length === 1 ? MAX_NEW_PICTURES.single : MAX_NEW_PICTURES.carousel;
  const slides: SlideSpec[] = [];
  let made = 0;
  let dropped = 0;
  let costUsd = 0;
  for (const slide of planned) {
    if (!awaitsIllustration(slide)) { slides.push(slide); continue; }
    const subject = slide.art!.illustration!;
    try {
      if (made >= cap) throw new AppError("illustration_cap", "Too many generated pictures for one post.", 422);
      const result = await createIllustration(ownerId, postId, brand, look, subject, "slide_illustration");
      made++;
      reportCount("made");
      costUsd += result.costUsd;
      slides.push({ ...slide, image: { assetId: result.asset.id, alt: subject } });
    } catch (error) {
      const droppable = error instanceof AppError && (error.code.startsWith("model_") || error.code === "illustration_cap" || error.code === "illustration_off" || isStorageFull(error) || isBudgetStop(error));
      if (!droppable || planned.length - dropped - 1 < 3) throw error;
      logFailure("slide illustration", { step: "render", postId }, error);
      dropped++;
    }
  }
  return { slides, made, dropped, costUsd };
}

/** "Café Alba: new hours" → "cafe-alba-new-hours"; empty when nothing survives in ASCII. */
const fileSlug = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/gu, "-").slice(0, 60).replace(/^-+|-+$/gu, "");

export type ExportFile = { bytes: Buffer; contentType: string; filename: string };

/** GET /api/studio/posts/:id/export?format=png|zip|pdf|caption[&slide=n]. Only a ready post exports; nothing here calls a model. */
export async function exportPost(user: StudioUser, postId: string, query: ExportQuery): Promise<ExportFile> {
  const post = await requirePost(user.id, postId);
  if (post.status !== "ready" || !post.slides || !post.finalText || !post.slides.assetIds.length) throw new AppError("invalid_state", "Render the slides before exporting.", 409);
  const plan = post.slides;
  const base = fileSlug(`${(await requireBrand(user.id, post.brandId)).name} ${post.title ?? ""}`) || `kely-${post.id.slice(0, 8)}`;
  const caption = Buffer.from(`${post.finalText}\n`, "utf8");
  const slideBytes = async () => Promise.all(plan.assetIds.map(async id => (await readAssetBytes(user.id, id)).bytes));
  let file: ExportFile;
  if (query.format === "caption") file = { bytes: caption, contentType: "text/plain; charset=utf-8", filename: `${base}-caption.txt` };
  else if (query.format === "png") {
    const index = query.slide ?? 0;
    const id = plan.assetIds[index];
    if (!id) throw new AppError("not_found", "That slide does not exist.", 404);
    file = { bytes: (await readAssetBytes(user.id, id)).bytes, contentType: "image/png", filename: `${base}-slide-${index + 1}.png` };
  } else if (query.format === "zip") {
    const entries: Record<string, Uint8Array> = { "caption.txt": caption };
    (await slideBytes()).forEach((bytes, index) => { entries[`slide-${index + 1}.png`] = bytes; });
    file = { bytes: Buffer.from(zipSync(entries, { level: 0 })), contentType: "application/zip", filename: `${base}.zip` };
  } else {
    const pdf = await PDFDocument.create();
    pdf.setTitle(post.finalText.split("\n").find(line => line.trim())?.slice(0, 120) ?? "Kely post");
    pdf.setCreator("Kely");
    for (const bytes of await slideBytes()) {
      const image = await pdf.embedPng(bytes);
      pdf.addPage([SLIDE_WIDTH, SLIDE_HEIGHT]).drawImage(image, { x: 0, y: 0, width: SLIDE_WIDTH, height: SLIDE_HEIGHT });
    }
    file = { bytes: Buffer.from(await pdf.save()), contentType: "application/pdf", filename: `${base}.pdf` };
  }
  await appendEvent(user.id, { postId, type: "post_exported", payload: { format: query.format, ...(query.format === "png" ? { slide: query.slide ?? 0 } : {}) } });
  return file;
}
