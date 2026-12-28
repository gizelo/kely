import type { Asset, Brand, Post, PosterSlide, SlideCheck, SlidePoster } from "../../../shared/studio";
import { AppError } from "../../errors";
import { logFailure, reportCount, reportStage } from "../background";
import { sitePage } from "../brand/look";
import { isBudgetStop } from "../spend";
import { assertAssetRoom, createAssets, lastDrawnSlides, listAssets, readAssetBytes, StaleRun, type NewAsset } from "../store";
import { chooseDesignImages, type BrandLook } from "./design";
import { asSlide, layPhoto, paintedUnder, pasteChange, photoArea, photoLayout, placeLogo, withoutPhoto } from "./poster-pixels";
import { asReference, compareProduct, KEEP_TRUE, paintEdit, paintSlide, planPoster, readPoster, type LineEdit, type OfferedPicture, type PosterPlan, type ProductCheck, type Reference } from "./poster";
import { compareWords, plainLine, type PosterReading, type ReadLine } from "./poster-words";
import { SLIDE_HEIGHT, SLIDE_WIDTH } from "./renderer";
import { FALLBACK_KIT } from "./tokens";

/** What the owner has to be told about a set of slides, because Kely could not make it as meant. */
export type DrawNote = "product_differs" | "product_unchecked" | "words_unchecked" | "fell_back";
export type PosterResult = { slides: SlidePoster; notes: DrawNote[]; canned: boolean };
/** `photos` are the real pictures that belong to this post, best first: the owner's, then those found for it. */
export type PosterInput = { ownerId: string; post: Post; brand: Brand; photos: Asset[] };
export type PosterChange = { slide: number | null; request: string; place?: Asset[]; examples?: Asset[] } | { lines: string[][] };

const PAINTINGS_PER_SLIDE = 3;
const EDITS_PER_SLIDE = 2;
const MAX_PHOTOS = 6;
const MAX_BRAND_PICTURES = 5;
/** A finished slide with its painting weighs 4 to 6 MB; checked before anything is paid for. */
const SLIDE_ROOM_BYTES = 6 * 1024 * 1024;

type Checked = { /** Where a printed photo stands, which nothing may cover. */ area?: ReadLine["box"]; painting: Buffer; reading: PosterReading | null; checks: SlideCheck[]; notes: DrawNote[] };
/** `words` and `product` are never shown to an owner as finished; `poor` is worth painting again, not worth losing the slide, `hard` counts the lines among them that are hard to read. */
type Attempt = Checked & { words: string[]; product: string | null; poor: string[]; hard: number };
type Job = { ids: { ownerId: string; postId: string }; brand: Brand; canned: boolean; hasLogo: boolean; photos: Map<string, Buffer> };

const refused = (attempt: Pick<Attempt, "product">) => (attempt.product
  ? new AppError("poster_product_wrong", "The new picture did not come out true to the real photo, so I left everything as it was.", 502)
  : new AppError("poster_words_wrong", "The words on the new picture did not come out right, so I left everything as it was.", 502));

/** A check that could not be made is reported, not guessed. Running out of money or losing the run still ends the step. */
async function orNull<T>(label: string, work: Promise<T>): Promise<T | null> {
  return work.catch(error => {
    if (error instanceof StaleRun || isBudgetStop(error) || !(error instanceof AppError)) throw error;
    logFailure(label, { step: "render" }, error);
    return null;
  });
}

const check = (kind: SlideCheck["kind"], severity: SlideCheck["severity"], slot: string, message: string): SlideCheck => ({ kind, severity, slot, message: message.slice(0, 300) });

/** What is wrong with the words of a painting, from what was read on it. */
export function wordFaults(slide: Pick<PosterSlide, "lines">, reading: PosterReading): { words: string[]; poor: string[]; hard: number } {
  const { missing, extra } = compareWords(slide.lines.map(line => line.text), reading);
  const own = reading.lines.filter(line => line.on === "poster");
  const hard = own.filter(line => line.hard_to_read);
  return {
    hard: hard.length,
    words: [
      ...missing.map(text => `the line "${text}" was not drawn exactly like this`),
      ...extra.map(text => `these words do not belong on the poster or are misspelt: "${text.slice(0, 120)}"`),
    ],
    poor: [
      ...hard.map(line => `"${line.text}" is hard to read: make it larger and set it on a calm, very light or very dark area`),
      ...own.filter(line => line.misdrawn).map(line => `a letter in "${line.text}" is malformed`),
      ...own.filter(({ box: [left, top, right, bottom] }) => left < 2.5 || top < 2 || right > 97.5 || bottom > 98).map(line => `"${line.text}" stands too close to the edge`),
    ],
  };
}

const photoOf = (job: Job, slide: PosterSlide) => (slide.subject ? job.photos.get(slide.subject.assetId) ?? null : null);

/** The photo of a real person, whose own pixels go on the slide. */
function printedPhoto(job: Job, slide: PosterSlide): Buffer | null {
  if (slide.subject?.keep !== "person") return null;
  const photo = photoOf(job, slide);
  if (!photo) throw new AppError("image_missing", "The photo for this slide is no longer available. Send it again.", 409);
  return photo;
}

async function inspect(job: Job, slide: PosterSlide, painting: Buffer, withProduct: boolean): Promise<Attempt> {
  const photo = photoOf(job, slide);
  const [reading, compared] = await Promise.all([
    orNull("reading a painted slide", readPoster(job.ids, painting, slide.lines, photo)),
    withProduct && photo ? orNull("comparing the product", compareProduct(job.ids, photo, painting, slide.subject!.keep)) : undefined,
  ]);
  const { words, poor, hard } = reading ? wordFaults(slide, reading) : { words: [], poor: [], hard: 0 };
  const differences = (result: ProductCheck) => result.differences.map(plainLine).filter(Boolean).join("; ") || "it is not the same";
  return {
    painting, reading, words, poor, hard,
    product: !slide.subject && reading?.person ? "the poster shows an invented person: leave every person out" : compared?.severity === "wrong" ? `the ${slide.subject!.keep} is not the real one from the photo: ${differences(compared)}` : null,
    checks: [
      ...(reading ? poor.map(message => check("text", "warning", "words", message)) : [check("text", "warning", "words", "The words on this slide could not be checked.")]),
      ...(compared?.severity === "small" ? [check("product", "warning", "product", `Differs from the photo: ${differences(compared)}`)] : []),
      ...(compared === null ? [check("product", "warning", "product", "The picture could not be compared with the real photo.")] : []),
    ],
    notes: [...(reading ? [] : ["words_unchecked" as const]), ...(compared?.severity === "small" ? ["product_differs" as const] : []), ...(compared === null ? ["product_unchecked" as const] : [])],
  };
}

type Setting = { look: string; index: number; total: number; references: Reference[]; /** The picture the slide starts from, and what changes on it. */ from?: { picture: Buffer; change: string } };

const wrongs = (attempt: Attempt) => attempt.words.length + (attempt.product ? 1 : 0);
/** Wrong before hard to read before untidy. */
const weight = (attempt: Attempt) => wrongs(attempt) * 10_000 + attempt.hard * 100 + attempt.poor.length;

/** Paints a slide and looks at it; painted again with its faults named, at most twice. */
async function paintChecked(job: Job, slide: PosterSlide, { look, index, total, references: others, from }: Setting): Promise<Checked> {
  const photo = photoOf(job, slide);
  const printed = printedPhoto(job, slide);
  const area = printed ? await photoArea(printed) : undefined;
  const fixed: Reference[] = [
    ...(from ? [{ bytes: printed ? await withoutPhoto(from.picture, printed) : from.picture, role: "the slide as it is now. Keep its composition, setting, light and lettering, and change only what is asked for" }] : printed ? [{ bytes: await photoLayout(printed), role: "the layout only, not a style: the flat block at the lower right is where the photo is printed afterwards. Leave a flat, empty block of the same size in exactly that place and build the poster around it" }] : []),
    ...(photo && slide.subject!.keep !== "person" ? [{ bytes: await asReference(photo), role: KEEP_TRUE[slide.subject!.keep] }] : []),
    ...others,
  ];
  let best: Attempt | null = null;
  let last: Attempt | null = null;
  let covered = false;
  for (let painted = 1; painted <= PAINTINGS_PER_SLIDE; painted += 1) {
    // With the right product only the type has to be mended; a wrong one, or a picture where the photo goes, is painted afresh.
    const references: Reference[] = last && !last.product && !covered ? [...fixed, { bytes: printed ? await withoutPhoto(last.painting, printed) : last.painting, role: "the earlier attempt. Keep its composition, objects and light, and correct only the faults named below" }] : fixed;
    const faults: string[] = last ? [...(last.product ? [last.product] : []), ...last.words, ...last.poor] : [];
    const { bytes, canned } = await paintSlide({ ids: job.ids, brand: job.brand, look, slide, index, total, hasLogo: job.hasLogo, references, area, change: from?.change, faults, photo, ...(last ? { note: `again: object ${last.product ? 1 : 0}, words ${last.words.length}, hard to read ${last.hard}, untidy ${last.poor.length - last.hard}` } : {}) });
    job.canned ||= canned;
    const painting = await asSlide(bytes);
    last = await inspect(job, slide, printed ? await layPhoto(painting, printed) : painting, !printed);
    covered = printed !== null && await paintedUnder(painting, printed);
    if (covered) last.poor.push("the lower right, where a photo is printed later, was filled with a picture or object: leave the flat, empty block there");
    if (!best || weight(last) < weight(best)) best = last;
    // Right words that are only untidy or hard to read are worth one more try, not two.
    if (!wrongs(best) && (!best.poor.length || painted >= 2)) break;
  }
  if (wrongs(best!)) throw refused(best!);
  return { ...best!, area };
}

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Where the printed lines stand that a line of the plan was set in. */
function placesOf(reading: PosterReading, text: string) {
  const wanted = letters(text);
  return reading.lines.filter(line => { const got = letters(line.text); return got && (wanted.includes(got) || got.includes(wanted)); }).map(line => line.box);
}

/** Changes only the named lines: the rest of the painting stays pixel for pixel. `texts` has an empty string for a line to take off. */
async function editChecked(job: Job, before: PosterSlide, after: PosterSlide, texts: string[], painting: Buffer): Promise<Checked> {
  const edits: LineEdit[] = before.lines.flatMap((line, index) => (line.text === texts[index] ? [] : [{ from: line.text, to: texts[index] }]));
  const there = await readPoster(job.ids, painting, before.lines, null);
  const printed = printedPhoto(job, after);
  let faults: string[] = [];
  const area = printed ? await photoArea(printed) : undefined;
  let right: Attempt | null = null;
  for (let tried = 0; tried < EDITS_PER_SLIDE; tried += 1) {
    const { bytes, canned } = await paintEdit({ ids: job.ids, brand: job.brand, slide: after, picture: painting, edits, faults, photo: photoOf(job, after) });
    job.canned ||= canned;
    const edited = await asSlide(bytes);
    const now = await readPoster(job.ids, edited, after.lines, null);
    const places = edits.flatMap(({ from, to }) => [...placesOf(there, from), ...(to ? placesOf(now, to) : [])]);
    const pasted = await pasteChange(painting, edited, places.length ? places : [[0, 0, 100, 100]]);
    if (!pasted) { faults = ["the line did not change"]; continue; }
    const attempt = await inspect(job, after, printed ? await layPhoto(pasted, printed) : pasted, false);
    const hard = (attempt.reading?.lines ?? []).filter(line => line.hard_to_read && edits.some(({ to }) => to && letters(to).includes(letters(line.text))));
    if (!attempt.words.length && !hard.length) return { ...attempt, area };
    if (!attempt.words.length) right = attempt;
    faults = [...attempt.words, ...hard.map(line => `"${line.text}" is hard to read: give it more contrast against its ground`)];
  }
  if (right) return { ...right, area };
  throw refused({ product: null });
}

// ---------- Material ----------

async function bytesOf(ownerId: string, assetId: string): Promise<Buffer | null> {
  return (await readAssetBytes(ownerId, assetId).catch(error => { if (error instanceof AppError && error.code === "not_found") return null; throw error; }))?.bytes ?? null;
}

const RASTER = new Set(["image/png", "image/jpeg", "image/webp"]);

async function offered(ownerId: string, assets: Asset[], letter: "R" | "B"): Promise<OfferedPicture[]> {
  const loaded = await Promise.all(assets.filter(asset => RASTER.has(asset.contentType)).map(async asset => ({ asset, bytes: await bytesOf(ownerId, asset.id) })));
  return loaded.flatMap(({ asset, bytes }) => (bytes ? [{ asset, bytes }] : [])).map((picture, index) => ({ ref: `${letter}${index + 1}`, ...picture }));
}

/** A photo found for the post is often one of the brand's own too; offered twice, the plan may name the copy that cannot be placed. */
const sameFile = (a: Asset, b: Asset) => { const [first, second] = [a, b].map(({ meta }) => meta.url?.split("?")[0]); return Boolean(first) && first === second; };

type Material = { photos: OfferedPicture[]; brandPictures: OfferedPicture[]; look: BrandLook; logo: { assetId: string; bytes: Buffer; contentType: string } | null };

async function material({ ownerId, post, brand, photos }: PosterInput, current?: SlidePoster, shown: Asset[] = []): Promise<Material> {
  const [brandAssets, postAssets] = await Promise.all([listAssets(ownerId, { brandId: brand.id }), listAssets(ownerId, { postId: post.id })]);
  const used = new Set(current?.slides.flatMap(slide => slide.subject?.assetId ?? []));
  const chosen = photos.slice(0, MAX_PHOTOS);
  const real = [...chosen, ...[...brandAssets, ...postAssets].filter(asset => used.has(asset.id) && !chosen.some(photo => photo.id === asset.id))];
  const byId = new Map(brandAssets.map(asset => [asset.id, asset]));
  const forLook = chooseDesignImages(brand, brandAssets, [], post.finalText ?? "", true).flatMap(choice => byId.get(choice.assetId) ?? []).filter(asset => asset.kind !== "logo" && !real.some(photo => photo.id === asset.id || sameFile(photo, asset)));
  const all = async (ids: string[]) => (await Promise.all(ids.map(id => bytesOf(ownerId, id)))).filter(item => item !== null);
  const page = sitePage(brandAssets);
  const mark = brandAssets.find(asset => asset.id === brand.kit?.logo.assetId);
  const [site, previous, examples, markBytes] = await Promise.all([
    page ? bytesOf(ownerId, page.id) : null,
    lastDrawnSlides(ownerId, brand.id, post.id).then(all),
    all([...shown, ...postAssets.filter(asset => asset.meta.use === "example" && !asset.meta.hidden && !shown.some(other => other.id === asset.id))].slice(0, 2).map(asset => asset.id)),
    mark ? bytesOf(ownerId, mark.id) : null,
  ]);
  return {
    look: { site, previous, examples },
    photos: await offered(ownerId, real, "R"), brandPictures: await offered(ownerId, forLook.slice(0, MAX_BRAND_PICTURES), "B"),
    logo: mark && markBytes ? { assetId: mark.id, bytes: markBytes, contentType: mark.contentType } : null,
  };
}

// ---------- Making and changing a set ----------

type Kept = { paintingId: string; assetId: string; checks: SlideCheck[] };
type Finished = { slide: PosterSlide } & ({ made: Checked } | { kept: Kept });

async function store({ ownerId, post, brand }: PosterInput, look: string, finished: Finished[], logo: Material["logo"], canned: boolean): Promise<SlidePoster> {
  const files: NewAsset[] = [];
  const placed: { final: number | string; raw: number | string; checks: SlideCheck[] }[] = [];
  for (const [index, item] of finished.entries()) {
    if ("kept" in item) { placed.push({ final: item.kept.assetId, raw: item.kept.paintingId, checks: item.kept.checks }); continue; }
    const { painting, reading, checks, area } = item.made;
    const signed = logo && await placeLogo(painting, logo, (brand.kit ?? FALLBACK_KIT).colors, [...reading?.lines.map(line => line.box) ?? [], ...(area ? [area] : [])])
      .catch(error => { logFailure("placing the logo", { step: "render", postId: post.id }, error); return null; });
    const file = (bytes: Buffer, hidden: boolean) => files.push({ postId: post.id, kind: "slide", contentType: "image/png", bytes, meta: { index, width: SLIDE_WIDTH, height: SLIDE_HEIGHT, ...(canned || post.canned ? { canned: true } : {}), ...(hidden ? { hidden } : {}) } }) - 1;
    const final = file(signed ?? painting, false);
    placed.push({ final, raw: signed ? file(painting, true) : final, checks: logo && !signed ? [...checks, check("image", "info", "logo", "The logo is not on this slide: there was no free corner for it.")] : checks });
  }
  const stored = files.length ? await createAssets(ownerId, files) : [];
  const idOf = (place: number | string) => (typeof place === "string" ? place : stored[place].id);
  return {
    kind: "poster", look, slides: finished.map(({ slide: { lines, scene, subject } }) => ({ lines, scene, subject })), logo: logo && { assetId: logo.assetId },
    assetIds: placed.map(place => idOf(place.final)), paintingIds: placed.map(place => idOf(place.raw)), checks: placed.map(place => place.checks),
  };
}

/** Two at a time. After a failure none is started, but those under way finish first, so no paid call runs on alone. */
async function twoAtATime<T>(jobs: (() => Promise<T>)[]): Promise<T[]> {
  const results: T[] = [];
  const failures: unknown[] = [];
  let next = 0;
  await Promise.all([0, 1].map(async () => {
    while (next < jobs.length && !failures.length) {
      const index = next++;
      try { results[index] = await jobs[index](); } catch (error) { failures.push(error); }
    }
  }));
  if (failures.length) throw failures[0];
  return results;
}

type Planned = PosterPlan["slides"][number];
type Current = { poster: SlidePoster; paintings: Buffer[] };

/** `only`: the plan holds this one slide and the others are kept. */
async function paintSet(input: PosterInput, plan: PosterPlan, found: Material, current?: Current, request?: string, only?: number): Promise<PosterResult> {
  const job: Job = { ids: { ownerId: input.ownerId, postId: input.post.id }, brand: input.brand, canned: plan.canned, hasLogo: Boolean(found.logo), photos: new Map(found.photos.map(photo => [photo.asset.id, photo.bytes])) };
  const before = (index: number) => current?.poster.slides[index];
  const total = only === undefined ? plan.slides.length : current!.poster.slides.length;
  const rewords = (slide: Planned, old: PosterSlide) => slide.change === "words" && slide.lines.length === old.lines.length && slide.subject?.assetId === old.subject?.assetId && slide.subject?.keep === old.subject?.keep;
  const untouched = (slide: Planned, old?: PosterSlide) => old && (slide.change === "same" || (rewords(slide, old) && slide.lines.every((line, at) => line.text === old.lines[at].text)));
  const work = plan.slides.map((slide, at) => ({ slide, index: only ?? at })).filter(({ slide, index }) => !untouched(slide, before(index)));
  if (current && !work.length && total === current.poster.slides.length) throw new AppError("nothing_changed", "I found nothing to change on the slides for this request. Try saying it another way.", 422);
  reportStage("pictures", { slides: total, wanted: work.length, made: 0 });

  const props: Reference[] = await Promise.all(plan.props.map(async ({ picture, take }) => ({ bytes: await asReference(picture.bytes), role: `a picture of the brand's own. Take only this from it: ${take}. No other object, person, text or logo` })));
  const make = async ({ change, ...planned }: Planned, index: number, series?: Buffer): Promise<Finished> => {
    const old = before(index);
    const slide = { ...planned, lines: planned.lines.filter(line => line.text) };
    const painting = change === "new" ? undefined : current?.paintings[index];
    const made = old && painting && rewords({ change, ...planned }, old)
      ? await editChecked(job, old, slide, planned.lines.map(line => line.text), painting)
      : await paintChecked(job, slide, {
        look: plan.look, index, total,
        ...(painting
          ? { references: [], from: { picture: painting, change: request ? JSON.stringify(plainLine(request)) : "the words" } }
          : { references: [...(series ? [{ bytes: series, role: "a finished slide of the same set. Match its palette, light, materials, lettering and level of finish; do not repeat its words, product or composition" }] : []), ...props] }),
      });
    reportCount("made");
    return { slide, made };
  };

  const done = new Map<number, Finished>();
  let series = current?.paintings.find((_, index) => index < total && !work.some(item => item.index === index));
  const [first, ...others] = work;
  if (first) {
    const item = await make(first.slide, first.index, series);
    done.set(first.index, item);
    if (!series && "made" in item) series = item.made.painting;
  }
  (await twoAtATime(others.map(({ slide, index }) => () => make(slide, index, series)))).forEach((item, at) => done.set(others[at].index, item));

  const finished = Array.from({ length: total }, (_, index): Finished => done.get(index)
    ?? { slide: before(index)!, kept: { paintingId: current!.poster.paintingIds[index], assetId: current!.poster.assetIds[index], checks: current!.poster.checks?.[index] ?? [] } });
  reportStage("render", { slides: total });
  return {
    slides: await store(input, only === undefined ? plan.look : current!.poster.look, finished, found.logo, job.canned),
    notes: [...new Set(finished.flatMap(item => ("made" in item ? item.made.notes : [])))], canned: job.canned,
  };
}

async function currentSet(ownerId: string, poster: SlidePoster): Promise<Current> {
  const paintings = (await Promise.all(poster.paintingIds.map(id => bytesOf(ownerId, id)))).filter(bytes => bytes !== null);
  if (paintings.length !== poster.slides.length) throw new AppError("image_missing", "A picture of this post is no longer available. Ask for a new one.", 409);
  return { poster, paintings };
}

const planInput = ({ ownerId, post, brand }: PosterInput, found: Material) => ({ ids: { ownerId, postId: post.id }, brand, post, photos: found.photos, brandPictures: found.brandPictures, look: found.look });

/** Plans and paints the slides of a post from its final text, and checks each one before it is returned. Stores the pictures, not the post. */
export async function drawPoster(input: PosterInput & { wish?: string }): Promise<PosterResult> {
  await assertAssetRoom(input.ownerId, SLIDE_ROOM_BYTES);
  const found = await material(input);
  return paintSet(input, await planPoster({ ...planInput(input, found), request: input.wish }), found);
}

/** Changes finished slides: `lines` are words edited by hand, `request` a change in the owner's words. Slides that are not named stay byte for byte. */
export async function changePoster(input: PosterInput & { slides: SlidePoster; change: PosterChange }): Promise<PosterResult> {
  const { ownerId, slides: poster, change } = input;
  const reworded = "lines" in change ? withLines(poster, change.lines) : null;
  const only = "lines" in change ? undefined : change.slide ?? undefined;
  if (only !== undefined && !poster.slides[only]) throw new AppError("invalid_input", "This slide does not exist.", 400);
  const place = "lines" in change ? [] : change.place ?? [];
  if (only !== undefined && place.length > 1) throw new AppError("invalid_input", "A slide carries one photo. Tell me which one to use.", 400);
  const photos = [...place, ...input.photos.filter(photo => !place.some(other => other.id === photo.id))];
  await assertAssetRoom(ownerId, SLIDE_ROOM_BYTES);
  const [found, current] = await Promise.all([material({ ...input, photos }, poster, "lines" in change ? [] : change.examples), currentSet(ownerId, poster)]);
  if (reworded || "lines" in change) return paintSet(input, { look: poster.look, props: [], slides: reworded!, canned: false }, found, current);
  const plan = await planPoster({ ...planInput(input, found), current: { look: poster.look, slides: poster.slides, pngs: current.paintings }, request: change.request, only, place: place.map(photo => photo.id) });
  // Asked before anything is painted.
  if (place.some(photo => !plan.slides.some(slide => slide.subject?.assetId === photo.id))) throw new AppError("photo_not_used", "I couldn't place your photo. Tell me which slide it belongs on.", 422);
  return paintSet(input, plan, found, current, change.request, only);
}

/** The set with the words typed by hand. An emptied line comes off the slide. */
export function withLines(poster: SlidePoster, texts: string[][]): PosterPlan["slides"] {
  if (texts.length !== poster.slides.length || poster.slides.some((slide, index) => slide.lines.length !== texts[index].length)) throw new AppError("invalid_input", "The text does not match these slides. Reload the page and try again.", 400);
  return poster.slides.map((slide, index) => {
    const lines = slide.lines.map((line, at) => ({ ...line, text: plainLine(texts[index][at]) }));
    if (lines.some(line => line.text.length > 160)) throw new AppError("invalid_input", "A line on a slide can have up to 160 characters.", 400);
    if (!lines.some(line => line.text)) throw new AppError("invalid_input", "A slide needs at least one line of text.", 400);
    return { ...slide, lines, change: "words" as const };
  });
}
