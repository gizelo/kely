import { z } from "zod";

export const LANGUAGES = { en: "English", de: "German", ru: "Russian" } as const;
export const languageSchema = z.enum(["en", "de", "ru"]);
export type Language = z.infer<typeof languageSchema>;

export const PLATFORMS = { linkedin: "LinkedIn", instagram: "Instagram" } as const;
export const platformSchema = z.enum(["linkedin", "instagram"]);
export type Platform = z.infer<typeof platformSchema>;

export const postJobSchema = z.enum(["launch", "case", "hiring", "sales", "expertise", "update"]);
export type PostJob = z.infer<typeof postJobSchema>;

const id = z.uuid();
const timestamp = z.iso.datetime({ offset: true });
const line = (max: number) => z.string().trim().max(max);
const required = (max: number) => z.string().trim().min(1).max(max);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/u);
const publicUrl = z.url({ protocol: /^https?$/u }).max(2000);

// ---------- Brand ----------

export const brandStatusSchema = z.enum(["draft", "analyzing", "review", "ready", "failed"]);
export type BrandStatus = z.infer<typeof brandStatusSchema>;

export const factIdSchema = z.string().regex(/^F[1-9][0-9]?$/u);

export const brandFactSchema = z.object({
  id: factIdSchema,
  claim: required(400),
  url: publicUrl,
  quote: required(1000),
  /** Absent means "site": the quote was checked against the fetched page. A "user" fact is the owner's own words; its url is the brand website or USER_FACT_URL. */
  source: z.enum(["site", "user"]).optional(),
  /** The owner changed the claim; the quote is still the original evidence. */
  edited: z.boolean().optional(),
}).strict();
export type BrandFact = z.infer<typeof brandFactSchema>;
export const USER_FACT_URL = "https://kely.invalid/supplied-by-owner";

export const brandExampleSchema = z.object({
  text: required(5000),
  url: publicUrl.nullable(),
}).strict();
export type BrandExample = z.infer<typeof brandExampleSchema>;

export const brandBriefSchema = z.object({
  audience: required(600),
  positioning: z.array(required(300)).max(8),
  voice: required(600),
  phrases: z.array(required(120)).max(20),
  avoid: z.array(required(120)).max(30),
  constraints: z.array(required(400)).max(12),
  /** Views the brand states itself, in its own words where possible; never invented. */
  opinions: z.array(required(300)).max(8).optional(),
  /** What `voice` and `phrases` rest on: example posts, the site's own copy, or nothing yet. */
  voiceBasis: z.enum(["examples", "site", "none"]).optional(),
}).strict();
export type BrandBrief = z.infer<typeof brandBriefSchema>;

/** How every post of the brand is written; set by the owner once for the brand, never per post. */
export const brandStyleSchema = z.object({
  /** company: "we" or the brand name, never "I"; founder: first person singular. */
  person: z.enum(["company", "founder"]),
  emoji: z.enum(["none", "some"]),
  hashtags: z.enum(["none", "few"]),
  length: z.enum(["short", "medium", "long"]),
  /** How posts address readers; only for languages with a formal and an informal "you" (German, Russian). */
  address: z.enum(["formal", "informal"]).optional(),
}).strict();
export type BrandStyle = z.infer<typeof brandStyleSchema>;
export const DEFAULT_BRAND_STYLE: BrandStyle = { person: "company", emoji: "none", hashtags: "none", length: "medium" };
export const languageHasAddress = (language: Language) => language === "de" || language === "ru";

/** The brand's style with defaults filled in; brands without a stored style speak as the company. */
export function brandStyle(brand: { language: Language; kit: { style?: BrandStyle } | null }): BrandStyle {
  const { address, ...rest } = { ...DEFAULT_BRAND_STYLE, ...brand.kit?.style };
  return languageHasAddress(brand.language) ? { ...rest, address: address ?? "formal" } : rest;
}

export const lookIdSchema = z.enum(["editorial", "index", "block"]);
export type LookId = z.infer<typeof lookIdSchema>;

export const brandKitSchema = z.object({
  colors: z.object({ background: hexColor, surface: hexColor, text: hexColor, accent: hexColor }).strict(),
  fonts: z.object({ heading: required(80), body: required(80) }).strict(),
  logo: z.object({
    assetId: id.nullable(),
    wordmark: required(60),
    lightOnly: z.boolean(),
  }).strict(),
  handle: line(80),
  look: lookIdSchema,
  /** Where each part came from, for the review screen. `siteFonts` are the families the site declares, before mapping to shipped fonts. */
  origin: z.object({
    colors: z.enum(["site", "default", "user"]),
    fonts: z.enum(["site", "default", "user"]),
    logo: z.enum(["site", "upload", "none"]),
    siteFonts: z.object({ heading: line(120), body: line(120) }).strict(),
  }).strict().optional(),
  /** Stored with the kit so it needs no column and survives re-analysis; read it through `brandStyle`. */
  style: brandStyleSchema.optional(),
}).strict();
export type BrandKit = z.infer<typeof brandKitSchema>;

export const stepErrorSchema = z.object({
  step: z.enum(["analyze", "questions", "generate", "render", "export"]),
  code: z.string().regex(/^[a-z][a-z_]{0,59}$/u),
  message: required(500),
}).strict();
export type StepError = z.infer<typeof stepErrorSchema>;

export const brandSchema = z.object({
  id,
  name: required(100),
  website: line(2000),
  language: languageSchema,
  facts: z.array(brandFactSchema).max(60),
  examples: z.array(brandExampleSchema).max(20),
  brief: brandBriefSchema.nullable(),
  kit: brandKitSchema.nullable(),
  status: brandStatusSchema,
  error: stepErrorSchema.nullable(),
  canned: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
}).strict();
export type Brand = z.infer<typeof brandSchema>;

// ---------- Post ----------

export const postStatusSchema = z.enum(["draft", "questions_ready", "generating", "variants_ready", "text_final", "rendering", "ready", "failed"]);
export type PostStatus = z.infer<typeof postStatusSchema>;
export const POST_IN_PROGRESS: readonly PostStatus[] = ["generating", "rendering"];

/** The last four came with gap-driven questions: what exactly the post is about, a concrete detail of it, who it is for, what readers should do. */
export const questionPurposeSchema = z.enum(["what_happened", "result", "number", "what_went_wrong", "subject", "detail", "who_for", "next_step"]);
export type QuestionPurpose = z.infer<typeof questionPurposeSchema>;

export const questionIdSchema = z.string().regex(/^Q[1-9]$/u);

export const questionSchema = z.object({
  id: questionIdSchema,
  question: required(600),
  purpose: questionPurposeSchema,
  use: required(400),
  /** Short answers the owner can tap instead of typing; only where the plausible answers are few and known. */
  options: z.array(required(80)).max(4).optional(),
  /** Must be answered before variants can be written; optional because stored questions may lack it, and those can be skipped. */
  required: z.boolean().optional(),
}).strict();
export type Question = z.infer<typeof questionSchema>;

export const answerSchema = z.object({
  questionId: questionIdSchema,
  answer: line(3000),
  /** The founder said they do not know; the writer marks the gap with a [NEEDS: ...] placeholder. */
  skipped: z.boolean().optional(),
}).strict();
export type Answer = z.infer<typeof answerSchema>;

export const angleCheckSchema = z.object({
  specific: z.boolean(),
  specific_reason: line(400),
  grounded: z.boolean(),
  grounded_reason: line(400),
  duplicate: z.boolean(),
  duplicate_of: z.string().regex(/^(A[1-9][0-9]?)?$/u),
  duplicate_reason: line(400),
}).strict();
export type AngleCheck = z.infer<typeof angleCheckSchema>;

export const angleIdSchema = z.string().regex(/^A[1-9][0-9]?$/u);
export const materialRefSchema = z.string().regex(/^[IF][1-9][0-9]?$/u);

/** How a post is built, so three variants differ in structure and not only in their first line. */
export const angleFormSchema = z.enum(["story", "steps", "result_first", "problem_solution", "detail_zoom", "opinion"]);
export type AngleForm = z.infer<typeof angleFormSchema>;

export const angleSchema = z.object({
  id: angleIdSchema,
  idea: required(600),
  hook: required(400),
  ref_id: materialRefSchema,
  ref_quote: required(1000),
  takeaway: required(400),
  missing: line(400),
  check: angleCheckSchema.nullable(),
  passed: z.boolean(),
  kept: z.boolean(),
  keep_note: line(300),
  form: angleFormSchema.optional(),
}).strict();
export type Angle = z.infer<typeof angleSchema>;

export const draftSchema = z.object({
  post: required(10000),
  used_refs: z.array(materialRefSchema).max(40),
  placeholders: z.array(required(300)).max(20),
  voice_note: line(600),
  /** Set when the post stayed below the brand's length setting because the material could not carry more; shown to the owner. */
  length_note: line(400).optional(),
  /** Set on every variant of a set with fewer than three: the material did not carry more distinct posts. */
  set_note: line(300).optional(),
}).strict();
export type Draft = z.infer<typeof draftSchema>;

export const clicheCategorySchema = z.enum(["empty_opener", "not_x_but_y", "hype_word", "filler_exposition", "vague_claim", "forced_triplet", "engagement_bait", "emoji_or_hashtag_padding"]);
/** off_style: breaks the brand's style settings (person, form of address, emoji, hashtags). */
export const spanCategorySchema = z.enum([...clicheCategorySchema.options, "unsupported", "off_style"]);

export const critiqueSpanSchema = z.object({
  id: z.string().regex(/^S[1-9][0-9]?$/u),
  text: required(1000),
  type: z.enum(["cliche", "unsupported"]),
  category: spanCategorySchema,
  reason: line(400),
  closest_ref: z.string().regex(/^([IF][1-9][0-9]?|none)?$/u),
  found_in_draft: z.boolean(),
  replacement: line(1000).nullable(),
  applied: z.boolean(),
}).strict();
export type CritiqueSpan = z.infer<typeof critiqueSpanSchema>;

export const variantSchema = z.object({
  id,
  postId: id,
  position: z.number().int().min(0).max(9),
  angle: angleSchema,
  draft: draftSchema,
  spans: z.array(critiqueSpanSchema).max(40),
  text: required(10000),
  canned: z.boolean(),
  createdAt: timestamp,
}).strict();
export type Variant = z.infer<typeof variantSchema>;

// ---------- Slides ----------

export const archetypeIdSchema = z.enum(["cover", "number", "quote", "list", "cta", "image"]);
export type ArchetypeId = z.infer<typeof archetypeIdSchema>;

export type SlotRule = { maxChars: number; maxLines: number; required: boolean; items?: [number, number] };

export const ARCHETYPE_SLOTS: Record<ArchetypeId, Record<string, SlotRule>> = {
  cover: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    headline: { maxChars: 72, maxLines: 4, required: true },
    sub: { maxChars: 110, maxLines: 3, required: false },
  },
  number: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    value: { maxChars: 5, maxLines: 1, required: true },
    context: { maxChars: 14, maxLines: 1, required: false },
    label: { maxChars: 48, maxLines: 2, required: true },
    value2: { maxChars: 5, maxLines: 1, required: false },
    context2: { maxChars: 14, maxLines: 1, required: false },
    label2: { maxChars: 48, maxLines: 2, required: false },
    body: { maxChars: 130, maxLines: 3, required: false },
  },
  quote: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    quote: { maxChars: 150, maxLines: 6, required: true },
    attribution: { maxChars: 40, maxLines: 1, required: false },
  },
  list: {
    title: { maxChars: 56, maxLines: 3, required: true },
    items: { maxChars: 70, maxLines: 2, required: true, items: [3, 5] },
  },
  cta: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    headline: { maxChars: 70, maxLines: 4, required: true },
    body: { maxChars: 120, maxLines: 3, required: false },
    action: { maxChars: 28, maxLines: 1, required: true },
  },
  image: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    headline: { maxChars: 56, maxLines: 2, required: true },
    caption: { maxChars: 100, maxLines: 2, required: false },
  },
};

export type SlotIssue = { slot: string; problem: string };

export function slotIssues(slide: SlideSpec): SlotIssue[] {
  const rules = ARCHETYPE_SLOTS[slide.archetype];
  const issues: SlotIssue[] = [];
  for (const [slot, rule] of Object.entries(rules)) {
    const value = slide.slots[slot];
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
      if (rule.required) issues.push({ slot, problem: "missing required slot" });
      continue;
    }
    const values = Array.isArray(value) ? value : [value];
    if (Array.isArray(value) !== Boolean(rule.items)) issues.push({ slot, problem: rule.items ? "expected a list" : "expected text" });
    if (rule.items && (values.length < rule.items[0] || values.length > rule.items[1])) issues.push({ slot, problem: `${values.length} items, allowed ${rule.items[0]}-${rule.items[1]}` });
    values.forEach((text, index) => {
      const length = [...text].length;
      if (length > rule.maxChars) issues.push({ slot: values.length > 1 ? `${slot}[${index}]` : slot, problem: `${length} chars, limit ${rule.maxChars}` });
    });
  }
  for (const slot of Object.keys(slide.slots)) if (!(slot in rules)) issues.push({ slot, problem: "unknown slot for this archetype" });
  if (slide.archetype === "image" && !slide.image) issues.push({ slot: "image", problem: "missing image" });
  return issues;
}

/** Code-drawn graphic language of a post; the planner picks one, the renderer draws it in each look's style. */
export const SLIDE_MOTIFS = ["rise", "flow", "grid", "orbit", "spark"] as const;
export const slideMotifSchema = z.enum(SLIDE_MOTIFS);
export type SlideMotif = z.infer<typeof slideMotifSchema>;
/** List icons the renderer can draw; the names match the vendored set in src/server/studio/visual/icons/. */
export const SLIDE_ICONS = [
  "check", "circle-check", "shield-check", "lock", "key-round", "credit-card", "wallet", "coins", "banknote", "receipt", "percent", "globe",
  "smartphone", "user", "users", "handshake", "message-circle", "mail", "calendar", "clock", "chart-column", "trending-up", "target", "zap",
  "search", "settings", "wrench", "file-text", "image", "camera", "heart", "star", "award", "package", "truck", "house", "store",
  "shopping-bag", "map-pin", "gift", "sparkles", "lightbulb", "rocket", "leaf", "coffee", "graduation-cap", "scale", "repeat", "link",
  "layers", "triangle-alert", "pen-line",
] as const;
export const slideIconSchema = z.enum(SLIDE_ICONS);
export type SlideIcon = z.infer<typeof slideIconSchema>;
/** Image treatment: a photo fills its frame; a screenshot sits whole inside a window frame. */
export const imageTreatmentSchema = z.enum(["photo", "screenshot"]);
export type ImageTreatment = z.infer<typeof imageTreatmentSchema>;

export const slideSpecSchema = z.object({
  archetype: archetypeIdSchema,
  slots: z.record(z.string().regex(/^[a-z][a-z0-9]{0,19}$/u), z.union([line(400), z.array(line(400)).max(8)])),
  image: z.object({ assetId: id, alt: line(300), focus: line(40).optional(), treatment: imageTreatmentSchema.optional() }).strict().optional(),
  /** Enumerated graphic choices; optional because stored plans may lack them, and those get a motif from the post id. */
  art: z.object({
    motif: slideMotifSchema.optional(),
    icons: z.array(slideIconSchema).max(5).optional(),
    /** Subject of the illustration Kely generated for this image slide. */
    illustration: line(120).optional(),
  }).strict().optional(),
}).strict().superRefine((slide, context) => {
  for (const issue of slotIssues(slide)) context.addIssue({ code: "custom", path: ["slots", issue.slot], message: issue.problem });
});
export type SlideSpec = z.infer<typeof slideSpecSchema>;

export const slideCheckSchema = z.object({
  kind: z.enum(["limit", "overflow", "min_size", "contrast", "margin", "font"]),
  /** error: the slide should not be published as is; warning: worth a look; info: a substitution or fallback was applied. */
  severity: z.enum(["error", "warning", "info"]),
  slot: line(40),
  message: required(300),
}).strict();
export type SlideCheck = z.infer<typeof slideCheckSchema>;

export const slidePlanSchema = z.object({
  look: lookIdSchema,
  slides: z.array(slideSpecSchema).min(1).max(6),
  /** Rendered PNG asset per slide, in slide order; empty until the slides are rendered. */
  assetIds: z.array(id).max(6),
  /** Deterministic checks of the last render, one list per slide in slide order. */
  checks: z.array(z.array(slideCheckSchema).max(60)).max(6).optional(),
  /** One-line abstract subject the planner proposes for an optional generated illustration. */
  illustration: line(120).optional(),
}).strict();
export type SlidePlan = z.infer<typeof slidePlanSchema>;

// ---------- Assets, events, spend ----------

export const assetKindSchema = z.enum(["slide", "export", "logo", "illustration", "image", "photo"]);
export type AssetKind = z.infer<typeof assetKindSchema>;
export const assetContentTypeSchema = z.enum(["image/png", "image/jpeg", "image/webp", "image/svg+xml", "application/pdf", "application/zip", "text/plain; charset=utf-8"]);
export type AssetContentType = z.infer<typeof assetContentTypeSchema>;

export const assetMetaSchema = z.object({
  index: z.number().int().min(0).max(20).optional(),
  width: z.number().int().positive().max(10000).optional(),
  height: z.number().int().positive().max(10000).optional(),
  format: z.enum(["png", "zip", "pdf", "caption"]).optional(),
  canned: z.boolean().optional(),
  label: line(200).optional(),
  /** For brand images and logos: "site" were collected from the brand's website during analysis, "upload" came from the owner. */
  source: z.enum(["site", "upload"]).optional(),
  /** Where a site image was found. */
  url: publicUrl.optional(),
  /** Kept off slides; the data is kept and the owner can switch it back. */
  hidden: z.boolean().optional(),
  /** Who hid it: the owner, or the analysis because the picture is decorative (`hiddenReason` says why). */
  hiddenBy: z.enum(["owner", "model"]).optional(),
  hiddenReason: line(200).optional(),
  /** Where `label` came from: page text next to the image, a model looking at the picture, or the owner. An owner label is never replaced. */
  labelBy: z.enum(["site", "model", "owner"]).optional(),
  /** For a site image: the page text found next to it, kept when the label is replaced by a description of the picture. */
  context: line(200).optional(),
  /** For photos and screenshots added to a post: how the slide frames it. */
  treatment: imageTreatmentSchema.optional(),
}).strict();
export type AssetMeta = z.infer<typeof assetMetaSchema>;

export const assetSchema = z.object({
  id,
  postId: id.nullable(),
  brandId: id.nullable(),
  kind: assetKindSchema,
  contentType: assetContentTypeSchema,
  sizeBytes: z.number().int().positive(),
  meta: assetMetaSchema,
  url: z.string().startsWith("/api/studio/assets/"),
  createdAt: timestamp,
}).strict();
export type Asset = z.infer<typeof assetSchema>;

export const eventTypeSchema = z.string().regex(/^[a-z][a-z_]{0,59}$/u);
export const eventSchema = z.object({
  id,
  postId: id.nullable(),
  brandId: id.nullable(),
  type: eventTypeSchema,
  payload: z.record(z.string(), z.unknown()),
  createdAt: timestamp,
}).strict();
export type StudioEvent = z.infer<typeof eventSchema>;

export const spendStatusSchema = z.enum(["pending", "settled", "failed", "unknown"]);
export type SpendStatus = z.infer<typeof spendStatusSchema>;

export const spendSummarySchema = z.object({
  live: z.boolean(),
  capUsd: z.number().nonnegative(),
  committedUsd: z.number().nonnegative(),
  pendingUsd: z.number().nonnegative(),
  remainingUsd: z.number(),
  ownerUsd: z.number().nonnegative(),
  recent: z.array(z.object({
    step: z.string(),
    model: z.string(),
    status: spendStatusSchema,
    costUsd: z.number().nonnegative(),
    createdAt: timestamp,
  }).strict()).max(50),
}).strict();
export type SpendSummary = z.infer<typeof spendSummarySchema>;

/** What `GET spend` shows an owner: their own spend, and only whether the shared cap still has room. */
export type OwnerSpend = Pick<SpendSummary, "live" | "capUsd" | "ownerUsd" | "recent"> & { capReached: boolean };

// ---------- Views ----------

export const postSchema = z.object({
  id,
  brandId: id,
  platform: platformSchema,
  job: postJobSchema,
  idea: required(2000),
  status: postStatusSchema,
  questions: z.array(questionSchema).max(6),
  answers: z.array(answerSchema).max(6),
  angles: z.array(angleSchema).max(12),
  chosenVariantId: id.nullable(),
  finalText: z.string().max(10000).nullable(),
  slides: slidePlanSchema.nullable(),
  error: stepErrorSchema.nullable(),
  canned: z.boolean(),
  /** "With pictures" at variant choice: brand and site images and generated illustrations may go on the slides. */
  withPictures: z.boolean().default(true),
  createdAt: timestamp,
  updatedAt: timestamp,
}).strict();
export type Post = z.infer<typeof postSchema>;

export const postViewSchema = postSchema.extend({
  variants: z.array(variantSchema),
  assets: z.array(assetSchema),
}).strict();
export type PostView = z.infer<typeof postViewSchema>;

// ---------- HTTP requests ----------

export const createBrandRequestSchema = z.object({
  name: required(100),
  website: z.union([publicUrl, z.literal("")]).default(""),
  language: languageSchema,
  examples: z.array(brandExampleSchema).max(20).default([]),
}).strict();
export type CreateBrandRequest = z.input<typeof createBrandRequestSchema>;

export const updateBrandRequestSchema = z.object({
  name: required(100).optional(),
  website: z.union([publicUrl, z.literal("")]).optional(),
  language: languageSchema.optional(),
  examples: z.array(brandExampleSchema).max(20).optional(),
  brief: brandBriefSchema.optional(),
  kit: brandKitSchema.optional(),
  confirm: z.literal(true).optional(),
  facts: z.array(brandFactSchema).max(60).optional(),
}).strict().refine(value => Object.keys(value).length > 0, "Send at least one field.");
export type UpdateBrandRequest = z.infer<typeof updateBrandRequestSchema>;

export const analyzeBrandRequestSchema = z.object({
  /** Saved with the brand before the analysis starts, so a brand still being set up keeps the owner's choice. */
  style: brandStyleSchema.optional(),
}).strict();
export type AnalyzeBrandRequest = z.infer<typeof analyzeBrandRequestSchema>;

/** PATCH /api/studio/assets/:id, for a brand's photos and site images only. */
export const updateAssetRequestSchema = z.object({
  label: required(200).optional(),
  hidden: z.boolean().optional(),
}).strict().refine(value => Object.keys(value).length > 0, "Send at least one field.");
export type UpdateAssetRequest = z.infer<typeof updateAssetRequestSchema>;

/** PATCH posts/:id/assets. Uploads to the same path are multipart: `file`, `label` (2–120 chars), `treatment`. */
export const postImageUpdateSchema = z.object({
  assetId: id,
  label: required(120).optional(),
  hidden: z.boolean().optional(),
}).strict().refine(value => value.label !== undefined || value.hidden !== undefined, "Send a label or hidden.");
export type PostImageUpdateRequest = z.infer<typeof postImageUpdateSchema>;

/** POST posts/:id/illustration. `acceptUsd` is the price the person saw; the call is refused if the reserve is higher. */
export const illustrationRequestSchema = z.object({
  subject: required(120).optional(),
  acceptUsd: z.number().positive().max(5),
}).strict();
export type IllustrationRequest = z.infer<typeof illustrationRequestSchema>;
export type IllustrationQuote = { model: string; live: boolean; worstCaseUsd: number; subject: string };

export const createPostRequestSchema = z.object({
  brandId: id,
  platform: platformSchema,
  job: postJobSchema,
  idea: required(2000),
}).strict();
export type CreatePostRequest = z.infer<typeof createPostRequestSchema>;

export const questionsRequestSchema = z.object({}).strict();
export type QuestionsRequest = z.infer<typeof questionsRequestSchema>;

export const answersRequestSchema = z.object({
  answers: z.array(answerSchema).min(1).max(6),
}).strict();
export type AnswersRequest = z.infer<typeof answersRequestSchema>;

export const generateRequestSchema = z.object({}).strict();
export type GenerateRequest = z.infer<typeof generateRequestSchema>;

/** Choosing the already chosen variant with only `withPictures` changes the setting and keeps the edited text. */
export const chooseRequestSchema = z.object({ variantId: id, withPictures: z.boolean().optional() }).strict();
export type ChooseRequest = z.infer<typeof chooseRequestSchema>;

export const textRequestSchema = z.object({ text: required(10000) }).strict();
export type TextRequest = z.infer<typeof textRequestSchema>;

export const renderRequestSchema = z.object({
  look: lookIdSchema.optional(),
  /** Hand-edited slot text for the current plan; archetypes and images must stay as planned. Re-renders without a model call. */
  slides: z.array(slideSpecSchema).min(1).max(6).optional(),
  /** Plan the slides again from the final text (one model call). Without it an existing plan is only re-rendered. */
  replan: z.literal(true).optional(),
}).strict();
export type RenderRequest = z.infer<typeof renderRequestSchema>;

export const exportFormatSchema = z.enum(["png", "zip", "pdf", "caption"]);
export type ExportFormat = z.infer<typeof exportFormatSchema>;
export const exportQuerySchema = z.object({
  format: exportFormatSchema.default("zip"),
  slide: z.coerce.number().int().min(0).max(5).optional(),
}).strict();
export type ExportQuery = z.infer<typeof exportQuerySchema>;

export const listPostsQuerySchema = z.object({ brandId: id.optional() }).strict();

// ---------- HTTP responses ----------

export type BrandResponse = { brand: Brand };
export type BrandListResponse = { brands: Brand[] };
export type PostResponse = { post: PostView };
export type PostListResponse = { posts: Post[] };
export type SpendResponse = { spend: OwnerSpend };
export type AssetResponse = { asset: Asset };
export type ApiErrorBody = { error: { code: string; message: string } };
