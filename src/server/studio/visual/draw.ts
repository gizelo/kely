import { isDesign, isPoster, type Asset, type Brand, type Post, type PostSlides } from "../../../shared/studio";
import { AppError } from "../../errors";
import { logFailure } from "../background";
import { studioNewPictures } from "../env";
import { isBudgetStop } from "../spend";
import { appendEvent, isStorageFull, listAssets, StaleRun } from "../store";
import { changeDesign, designSet, resumeDesign, undrawable, withTexts, type DesignRun } from "./design-set";
import { placeableImages } from "./plan";
import { changePoster, drawPoster, type DrawNote } from "./poster-run";

export type { DrawNote };
export type Drawn = { slides: PostSlides; notes: DrawNote[]; canned: boolean; milliseconds?: number };
/** `lines`: every text of every slide, edited by hand. `slide` null: the whole set. `place` has to end up on the slides, `examples` only show a look. */
export type SlidesChange = { slide: number | null; request: string; place?: Asset[]; examples?: Asset[] } | { lines: string[][] };

/** Slides are painted where new pictures may be made; otherwise, or for a post without pictures, they are set as HTML. */
export const paintsSlides = (post: Pick<Post, "withPictures">) => studioNewPictures() && post.withPictures;

/** The real pictures a post has of its own: what the owner sent and what was found for it. */
export const ownPhotos = async (ownerId: string, postId: string): Promise<Asset[]> => placeableImages([], await listAssets(ownerId, { postId })).filter(asset => asset.kind === "photo");

/** What ends the work whichever way the slides are made. */
const final = (error: unknown) => !(error instanceof AppError) || error instanceof StaleRun || isBudgetStop(error) || isStorageFull(error);

/** A design that cannot be drawn does not count as one the post has used. */
async function designed(run: DesignRun, photos: Asset[], wish?: string) {
  return designSet(run, photos, wish).catch(async error => {
    if (undrawable(error)) await appendEvent(run.ownerId, { postId: run.post.id, type: "slide_design_void" });
    throw error;
  });
}

/**
 * Makes the slides of a finished text and stores their pictures. A painting that cannot be made true to the words or the
 * product is replaced by slides set in real type around the real photo.
 */
export async function drawSet(run: DesignRun, photos: Asset[], wish?: string): Promise<Drawn & { revised?: boolean }> {
  const { ownerId, post, brand } = run;
  const paints = paintsSlides(post);
  if (paints) {
    try {
      const drawn = await drawPoster({ ownerId, post, brand, photos, wish });
      await appendEvent(ownerId, { postId: post.id, type: "slide_design_used" });
      return drawn;
    } catch (error) {
      if (final(error)) throw error;
      logFailure("painting the slides (they are designed instead)", { step: "render", postId: post.id }, error);
    }
  }
  return { ...await designed(run, photos, wish), notes: paints ? ["fell_back"] : [] };
}

/** drawSet for a caller that keeps the post's status and row itself. */
export const drawSlides = (ownerId: string, post: Post, brand: Brand, photos: Asset[], wish?: string): Promise<Drawn> => drawSet({ ownerId, post, brand }, photos, wish);

/** Changes finished slides of either kind; when it does not work it throws and the slides stay as they are. The post's status, row and undo snapshot are the caller's. */
export async function changeSlidesFor(ownerId: string, post: Post, brand: Brand, photos: Asset[], change: SlidesChange): Promise<Drawn> {
  const { slides } = post;
  const run = { ownerId, post, brand };
  if (isDesign(slides)) {
    if ("lines" in change) return { ...await resumeDesign(run, withTexts(slides, change.lines)), notes: [] };
    const { slide, request, place, examples } = change;
    if (slide !== null && !slides.slides[slide]) throw new AppError("invalid_input", "This slide does not exist.", 400);
    return { ...await changeDesign(run, slides, { request, place, offer: photos, ...(slide === null ? {} : { slides: [slide] }), ...(examples?.length ? { shown: { as: "example", photos: examples } } : {}) }), notes: [] };
  }
  if (!isPoster(slides)) throw new AppError("invalid_state", "This older post only supports caption changes.", 409);
  if (!paintsSlides(post)) throw new AppError("illustration_off", "I can’t repaint these slides here right now. You can still change the caption.", 409);
  const drawn = await changePoster({ ownerId, post, brand, photos, slides, change });
  await appendEvent(ownerId, { postId: post.id, type: "slide_words_used" });
  return drawn;
}
