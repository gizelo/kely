import sharp from "sharp";
import { illustrationRequestSchema, type Asset, type Brand, type BrandKit, type IllustrationQuote, type LookId, type PostResponse, type SlideMotif } from "../../../shared/studio";
import { AppError, requireCondition } from "../../errors";
import type { StudioUser } from "../background";
import { prepareImage } from "../brand/images";
import { callImageModel, imageQuote } from "../openai";
import { appendEvent, createAsset, postView, requireBrand, requirePost } from "../store";
import { CANNED } from "./canned";
import { FALLBACK_KIT } from "./tokens";

const LOOK_STYLE: Record<LookId, string> = {
  editorial: "quiet editorial still life: soft daylight, fine paper and glass textures, generous empty space, one calm focal form",
  index: "precise Swiss modernist composition: flat geometric blocks on a strict grid, crisp edges, no gradients",
  block: "bold graphic composition: large rounded flat shapes, saturated colour fields, soft shadows, poster-like",
};

const MOTIF_SUBJECT: Record<SlideMotif, string> = {
  rise: "abstract forms rising in steps",
  flow: "abstract ribbons flowing across the frame",
  grid: "abstract tiles arranged on a grid",
  orbit: "abstract spheres in orbit around a centre",
  spark: "an abstract burst of light from one point",
};

const cleanSubject = (value: string) => value.replace(/[\p{Cc}\p{Cf}"<>{}[\]]/gu, " ").replace(/\s+/gu, " ").trim().slice(0, 120);

/**
 * The whole prompt is written here from the brand kit; the only free text is the planner's one-line subject (or the
 * person's edit of it), which is inserted as a quoted description, never as instructions.
 */
export function illustrationPrompt(kit: Pick<BrandKit, "colors"> | null, look: LookId, subject: string): string {
  const colors = kit?.colors ?? FALLBACK_KIT.colors;
  return [
    "An abstract illustration for a social media slide, in the brand's own colours.",
    `Subject, as a short description: "${cleanSubject(subject)}".`,
    `Style: ${LOOK_STYLE[look]}.`,
    `Palette: background ${colors.background}, secondary ${colors.surface}, accent ${colors.accent}, contrast ${colors.text}. Use only these colours and their tints.`,
    "Strict rules: no text, letters, numbers, logos, symbols of real brands, watermarks or interface elements.",
    "Not a photograph and not photorealistic. No people, faces, hands or bodies, no real products and no real places or landmarks.",
    "Keep the main form away from the edges so the image can be cropped.",
  ].join("\n");
}

/** Stands in for the image model when image calls are off: drawn by code and labelled so it is never mistaken for a real image. */
export async function cannedIllustration(kit: Pick<BrandKit, "colors"> | null, subject: string): Promise<Buffer> {
  const { background, surface, accent, text } = kit?.colors ?? FALLBACK_KIT.colors;
  const escape = (value: string) => value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
  const stripes = Array.from({ length: 14 }, (_, i) => `<rect x="${i * 140 - 400}" y="-200" width="56" height="1600" fill="${accent}" opacity="0.18" transform="rotate(30 768 512)"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024" viewBox="0 0 1536 1024">
<rect width="1536" height="1024" fill="${surface}"/>${stripes}
<circle cx="1120" cy="420" r="260" fill="${accent}"/><rect x="260" y="560" width="520" height="300" rx="48" fill="${background}"/>
<rect x="248" y="402" width="1040" height="220" rx="24" fill="${background}" opacity="0.94"/>
<text x="768" y="490" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="54" font-weight="700" fill="${text}">${escape(CANNED)} illustration placeholder</text>
<text x="768" y="545" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="28" fill="${text}">No image model was called.</text>
<text x="768" y="590" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="28" fill="${text}">${escape(cleanSubject(subject).slice(0, 64))}</text>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function context(user: StudioUser, postId: string) {
  const post = await requirePost(user.id, postId);
  const brand = await requireBrand(user.id, post.brandId);
  const look = post.slides?.look ?? brand.kit?.look ?? "editorial";
  const motif = post.slides?.slides.find(slide => slide.art?.motif)?.art?.motif ?? "grid";
  const planned = post.slides?.slides.find(slide => slide.art?.illustration)?.art?.illustration ?? post.slides?.illustration;
  return { post, brand, look, subject: planned ?? MOTIF_SUBJECT[motif] };
}

/** GET posts/:id/illustration: the price shown before the button, from the same reservation the call will make. */
export async function illustrationQuote(user: StudioUser, postId: string): Promise<{ quote: IllustrationQuote }> {
  const { brand, look, subject } = await context(user, postId);
  const quote = imageQuote(illustrationPrompt(brand.kit, look, "x".repeat(120)));
  return { quote: { ...quote, subject } };
}

/**
 * One illustration through the spend guard (a labelled placeholder unless image calls are live), stored as a
 * post-scoped asset the planner and renderer treat like a photo.
 */
export async function createIllustration(ownerId: string, postId: string, brand: Pick<Brand, "kit">, look: LookId, subject: string, step = "illustration"): Promise<{ asset: Asset; costUsd: number; canned: boolean }> {
  const clean = cleanSubject(subject) || MOTIF_SUBJECT.grid;
  const result = await callImageModel({ step, prompt: illustrationPrompt(brand.kit, look, clean), ownerId, postId, canned: () => cannedIllustration(brand.kit, clean) });
  const prepared = await prepareImage(result.bytes, "photo").catch(() => { throw new AppError("model_invalid_output", "The illustration could not be read as an image."); });
  const asset = await createAsset(ownerId, {
    postId, kind: "illustration", contentType: prepared.contentType, bytes: prepared.bytes,
    meta: { width: prepared.width, height: prepared.height, label: clean, ...(result.canned ? { canned: true } : {}) },
  });
  return { asset, costUsd: result.costUsd, canned: result.canned };
}

const inFlight = new Set<string>();

/**
 * POST posts/:id/illustration: one image, only on this explicit request. The result is stored as a post-scoped
 * illustration the planner can place like a photo on the next plan.
 */
export async function generateIllustration(user: StudioUser, postId: string, input: unknown): Promise<PostResponse> {
  const request = illustrationRequestSchema.parse(input);
  const { post, brand, look, subject: proposed } = await context(user, postId);
  requireCondition(post.finalText && !["generating", "rendering"].includes(post.status), "invalid_state", "Finish the text before adding an illustration.", 409);
  requireCondition(!inFlight.has(postId), "busy", "An illustration for this post is already being made.", 409);
  const subject = cleanSubject(request.subject ?? proposed) || proposed;
  const prompt = illustrationPrompt(brand.kit, look, subject);
  const quote = imageQuote(prompt);
  requireCondition(quote.worstCaseUsd <= request.acceptUsd + 1e-9, "price_changed", `The price is now up to $${quote.worstCaseUsd.toFixed(2)}; check it and ask again.`, 409);
  inFlight.add(postId);
  try {
    const result = await createIllustration(user.id, postId, brand, look, subject);
    const asset = result.asset;
    await appendEvent(user.id, { postId, type: "illustration_generated", payload: { assetId: asset.id, canned: result.canned, costUsd: result.costUsd, look } });
  } finally {
    inFlight.delete(postId);
  }
  return { post: await postView(user.id, postId) };
}
