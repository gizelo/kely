import { z } from "zod";
import { languageSchema, type Language } from "./languages";

export * from "./languages";

export const PLATFORMS = { linkedin: "LinkedIn", instagram: "Instagram" } as const;
/** Preselected for an owner's first post; later ones start from the network of the last. */
export const DEFAULT_PLATFORM = "instagram" as const;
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

export const brandStatusSchema = z.enum(["draft", "analyzing", "ready", "failed"]);
export type BrandStatus = z.infer<typeof brandStatusSchema>;

export const factIdSchema = z.string().regex(/^F[1-9][0-9]?$/u);

export const brandFactSchema = z.object({
  id: factIdSchema,
  claim: required(400),
  url: publicUrl,
  quote: required(1000),
  /** Absent means "site"; "web" is another public page. Both quotes were checked against the fetched page. A "user" fact is the owner's own words; its url is the brand website or USER_FACT_URL. */
  source: z.enum(["site", "web", "user"]).optional(),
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
  /** One full sentence copied from the example posts or the site that shows how the brand sounds; absent when none qualifies. */
  sample: required(300).optional(),
  /** What `voice` and `phrases` rest on: example posts, the site's own copy, or nothing yet. */
  voiceBasis: z.enum(["examples", "site", "none"]).optional(),
  /** What the business is, who it is for and how it sounds, a few words each, in the brand's language; absent on older briefs. */
  short: z.object({ is: required(120), audience: required(120), voice: required(80) }).strict().optional(),
  /** What the facts give a post to be about, each in the brand's language; absent on older briefs. */
  topics: z.array(required(120)).max(5).optional(),
}).strict();
export type BrandBrief = z.infer<typeof brandBriefSchema>;

/** How every post of the brand is written; set by the owner once for the brand, never per post. */
export const brandStyleSchema = z.object({
  /** company: "we" or the brand name, never "I"; founder: first person singular. */
  person: z.enum(["company", "founder"]),
  emoji: z.enum(["none", "some"]),
  hashtags: z.enum(["none", "few"]),
  length: z.enum(["short", "medium", "long"]),
  /** How posts address readers; only for languages with a formal and an informal "you". */
  address: z.enum(["formal", "informal"]).optional(),
}).strict();
export type BrandStyle = z.infer<typeof brandStyleSchema>;
export const DEFAULT_BRAND_STYLE: BrandStyle = { person: "company", emoji: "none", hashtags: "none", length: "medium" };
/** The formal and the informal "you" of the languages that have both. */
const ADDRESS_WORDS: Partial<Record<string, Record<NonNullable<BrandStyle["address"]>, string>>> = {
  bg: { formal: "Вие", informal: "ти" }, cs: { formal: "vy", informal: "ty" }, de: { formal: "Sie", informal: "du" }, el: { formal: "εσείς", informal: "εσύ" },
  es: { formal: "usted", informal: "tú" }, et: { formal: "teie", informal: "sina" }, fi: { formal: "te", informal: "sinä" }, fr: { formal: "vous", informal: "tu" },
  hr: { formal: "vi", informal: "ti" }, hu: { formal: "ön", informal: "te" }, it: { formal: "Lei", informal: "tu" }, lt: { formal: "jūs", informal: "tu" },
  lv: { formal: "jūs", informal: "tu" }, nl: { formal: "u", informal: "je" }, pl: { formal: "Państwo", informal: "ty" }, ro: { formal: "dumneavoastră", informal: "tu" },
  sk: { formal: "vy", informal: "ty" }, sl: { formal: "vi", informal: "ti" }, sr: { formal: "ви", informal: "ти" }, tr: { formal: "siz", informal: "sen" },
  uk: { formal: "ви", informal: "ти" },
};
export const addressWords = (language: Language) => ADDRESS_WORDS[language];

/** The brand's style with defaults filled in; brands without a stored style speak as the company. */
export function brandStyle(brand: { language: Language; kit: { style?: BrandStyle } | null }): BrandStyle {
  const { address, ...rest } = { ...DEFAULT_BRAND_STYLE, ...brand.kit?.style };
  return addressWords(brand.language) ? { ...rest, address: address ?? "formal" } : rest;
}

export const lookIdSchema = z.enum(["editorial", "index", "block"]);
export type LookId = z.infer<typeof lookIdSchema>;

/** What the company's published posts look like, as closed traits read from its own post images. */
export const postTraitsSchema = z.object({
  made_of: z.enum(["photos", "illustration", "type_only", "mixed"]),
  density: z.enum(["airy", "balanced", "dense"]),
  shapes: z.enum(["rounded", "sharp", "mixed"]),
  illustration: z.enum(["none", "flat_geometric", "line_art", "soft_3d", "hand_drawn", "collage", "gradient_abstract"]),
  background: z.enum(["light", "dark", "colour_fields"]),
  type_weight: z.enum(["light", "regular", "heavy"]),
  /** Seen in the posts; the site's colours win, these fill in only when the site gave none. */
  colors: z.object({ background: hexColor.nullable(), text: hexColor.nullable(), accent: hexColor.nullable() }).strict(),
}).strict();
export type PostTraits = z.infer<typeof postTraitsSchema>;

export const ILLUSTRATION_STYLES = ["editorial_still", "swiss_geometric", "bold_shapes", "line_art", "soft_3d", "hand_drawn", "collage", "gradient_abstract"] as const;
export const illustrationStyleSchema = z.enum(ILLUSTRATION_STYLES);
export type IllustrationStyle = z.infer<typeof illustrationStyleSchema>;

/** Decisions code derives from the traits; slides and illustrations read these, never the traits. */
export const postStyleSchema = z.object({
  traits: postTraitsSchema,
  decisions: z.object({
    look: lookIdSchema,
    /** The motif family the slide planner may pick from. */
    motifs: z.array(z.lazy(() => slideMotifSchema)).min(1).max(5),
    illustration: illustrationStyleSchema,
    /** Whether "With pictures" starts on for this brand's posts. */
    picturesDefault: z.boolean(),
    /** The look was applied to `kit.look`; false when the owner had chosen a look of their own. */
    lookApplied: z.boolean(),
    /** The palette came from the posts because the site gave no colours. */
    colorsApplied: z.boolean(),
  }).strict(),
  /** The reference images the traits were read from, and when. */
  from: z.object({ assetIds: z.array(id).max(6), analyzedAt: timestamp }).strict(),
}).strict();
export type PostStyle = z.infer<typeof postStyleSchema>;

/** How the brand looks beyond its palette, read from its own site; the slide designer works from it and the site's graphics. */
export const brandIdentitySchema = z.object({
  /** One or two plain English sentences the owner reads on the brand page. */
  summary: required(400),
  /** Recurring graphic devices, each named so a designer could draw it again. */
  devices: z.array(required(300)).max(6),
  shapes: line(500),
  photos: line(500),
  type: line(500),
  /** What would look foreign next to this brand. */
  avoid: z.array(required(160)).max(4),
}).strict();
export type BrandIdentity = z.infer<typeof brandIdentitySchema>;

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
    /** "posts": the site gave no colours and the palette was read from the company's published posts. */
    colors: z.enum(["site", "default", "user", "posts"]),
    fonts: z.enum(["site", "default", "user"]),
    logo: z.enum(["site", "upload", "none"]),
    siteFonts: z.object({ heading: line(120), body: line(120) }).strict(),
    /** Read from the site, or set by the owner; a later reading never replaces an owner's value. Absent on an analysed brand means the owner's. */
    name: z.enum(["site", "user"]).optional(),
    language: z.enum(["site", "user"]).optional(),
  }).strict().optional(),
  /** Stored with the kit so it needs no column and survives re-analysis; read it through `brandStyle`. */
  style: brandStyleSchema.optional(),
  /** The visual style read from the company's published posts, when it uploaded some. */
  postStyle: postStyleSchema.optional(),
  /** Absent on brands read before it existed and when the site could not be looked at. */
  identity: brandIdentitySchema.optional(),
}).strict();
export type BrandKit = z.infer<typeof brandKitSchema>;

export const stepErrorSchema = z.object({
  step: z.enum(["analyze", "questions", "generate", "render", "export"]),
  code: z.string().regex(/^[a-z][a-z_]{0,59}$/u),
  message: required(500),
}).strict();
export type StepError = z.infer<typeof stepErrorSchema>;

/** The stages each long step reports, in order; the interface words them. */
export const STEP_STAGES = {
  analyze: ["pages", "pictures", "facts", "web", "brief"],
  generate: ["write", "check", "pictures"],
  render: ["plan", "pictures", "render"],
} as const;
export type ProgressStep = keyof typeof STEP_STAGES;
const stageIdSchema = z.string().regex(/^[a-z_]{1,30}$/u);

/**
 * Where a running step is, written by the step under its run id. `startedAt` is when the run started (not the
 * heartbeat); `counts` carries the numbers a stage can say ("4 pages", "1 of 3 pictures").
 */
export const stepProgressSchema = z.object({
  step: z.enum(["analyze", "generate", "render"]),
  startedAt: timestamp,
  stage: stageIdSchema,
  done: z.array(stageIdSchema).max(10),
  counts: z.record(stageIdSchema, z.number().int().min(0).max(1000)).default({}),
}).strict();
export type StepProgress = z.infer<typeof stepProgressSchema>;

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
  progress: stepProgressSchema.nullable().default(null),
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
  /** The first words of a sentence the owner finishes; the answer continues it. Absent when the question does not fit one. */
  opening: required(120).optional(),
  purpose: questionPurposeSchema,
  use: required(400),
  /** Short answers the owner can tap instead of typing; only where the plausible answers are few and known. */
  options: z.array(required(80)).max(4).optional(),
  /** Must be answered before variants can be written. Only older posts have it; every question asked now can be skipped. */
  required: z.boolean().optional(),
  /** One sentence to the owner on why Kely asks; optional: older rows lack it. */
  why: line(240).optional(),
  /** The question this one replaced after the owner said they did not know; a question is swapped at most once. */
  swappedFrom: line(600).optional(),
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
/** I0 is the idea itself, I<n> an answer or message of the owner, F<n> a brand fact, P<n> something a page opened for the post says. */
export const materialRefSchema = z.string().regex(/^(?:I0|[IFP][1-9][0-9]?)$/u);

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
  /** Who the post is for and what they already think or worry about; set on a written post. */
  reader: line(400).optional(),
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
/**
 * off_style: breaks the brand's style settings (person, form of address, emoji, hashtags).
 * missing_caveat: the sentence that has to carry a condition the post needs and leaves out.
 */
export const spanCategorySchema = z.enum([...clicheCategorySchema.options, "unsupported", "off_style", "missing_caveat"]);

export const critiqueSpanSchema = z.object({
  id: z.string().regex(/^S[1-9][0-9]?$/u),
  text: required(1000),
  type: z.enum(["cliche", "unsupported"]),
  category: spanCategorySchema,
  reason: line(400),
  closest_ref: z.string().regex(/^(I0|[IFP][1-9][0-9]?|none)?$/u),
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
  kind: z.enum(["limit", "overflow", "min_size", "contrast", "margin", "font", "image", "text", "product"]),
  /** error: the slide should not be published as is; warning: worth a look; info: a substitution or fallback was applied. */
  severity: z.enum(["error", "warning", "info"]),
  slot: line(40),
  message: required(300),
}).strict();
export type SlideCheck = z.infer<typeof slideCheckSchema>;

/** Why the last change to the slides did not happen while the ones on show stayed usable. */
const slideProblemSchema = z.object({ code: z.string().regex(/^[a-z][a-z_]{0,59}$/u), message: required(600) }).strict();

export const slidePlanSchema = z.object({
  look: lookIdSchema,
  slides: z.array(slideSpecSchema).min(1).max(6),
  /** Rendered PNG asset per slide, in slide order; empty until the slides are rendered. */
  assetIds: z.array(id).max(6),
  /** Deterministic checks of the last render, one list per slide in slide order. */
  checks: z.array(z.array(slideCheckSchema).max(60)).max(6).optional(),
  /** One-line abstract subject the planner proposes for an optional generated illustration. */
  illustration: line(120).optional(),
  /** The text changed after this plan was made; the next render plans again instead of drawing it. */
  stale: z.literal(true).optional(),
  problem: slideProblemSchema.optional(),
}).strict();
export type SlidePlan = z.infer<typeof slidePlanSchema>;

/** Full redesigns after a post's first design, and changes asked for in the owner's words. Each is a paid model call. */
export const MAX_SLIDE_REDESIGNS = 3;
export const MAX_SLIDE_WORD_EDITS = 10;
/** Caption changes asked for in the owner's words, per post. Each is a paid model call. */
export const MAX_CAPTION_WORD_EDITS = 10;
/** Photos in one message, enough for a before and after. */
export const MAX_SENT_PHOTOS = 3;
/** Messages about a finished post that Kely reads, per post. Each is a small paid call, also when nothing changes. */
export const MAX_CHANGE_READS = 40;

/** What an account gets before the waitlist while KELY_STUDIO_TRIAL is on. */
export const TRIAL_POSTS = 1;
export const TRIAL_EDITS = 2;

/**
 * Slides a model wrote as HTML and CSS. The markup is stored sanitised and stays on the server: a browser client only
 * ever gets `SlideDesignView`.
 */
export const slideDesignSchema = z.object({
  kind: z.literal("design"),
  css: z.string().max(80_000),
  /** Inner HTML of each slide. */
  slides: z.array(z.string().min(1).max(40_000)).min(1).max(6),
  /** The pictures the markup may name as `assets/<name>`. */
  images: z.array(z.object({ name: z.string().regex(/^[a-z0-9-]{1,40}\.(?:svg|png|jpg|webp)$/u), assetId: id }).strict()).max(12),
  /** The PNGs on show. While `todo` is set they are an earlier version, or empty when nothing has been drawn yet. */
  assetIds: z.array(id).max(6),
  checks: z.array(z.array(slideCheckSchema).max(60)).max(6).optional(),
  /** Paid work not finished yet. "revise": draw, then ask for the revision; "draw": only draw. The next render resumes here. */
  todo: z.enum(["revise", "draw"]).optional(),
  /** The text changed after this design was made; the next render designs again. */
  stale: z.literal(true).optional(),
  problem: slideProblemSchema.optional(),
}).strict();
export type SlideDesign = z.infer<typeof slideDesignSchema>;

export const posterLineSchema = z.object({
  role: z.enum(["headline", "support", "price", "detail", "action"]),
  text: required(160),
}).strict();
export type PosterLine = z.infer<typeof posterLineSchema>;

export const posterSlideSchema = z.object({
  /** Every word on the slide, in reading order. The picture is checked against exactly these. */
  lines: z.array(posterLineSchema).min(1).max(8),
  /** What the picture shows, for the image model. */
  scene: required(1500),
  /** The real photo the picture is built around, and what must stay true to it. */
  subject: z.object({ assetId: id, keep: z.enum(["product", "person", "place"]) }).strict().nullable(),
}).strict();
export type PosterSlide = z.infer<typeof posterSlideSchema>;

/** Slides painted whole by the image model. Kely places the real logo itself, on top of the painting. */
export const slidePosterSchema = z.object({
  kind: z.literal("poster"),
  /** The art direction all slides of the set share. */
  look: required(2000),
  slides: z.array(posterSlideSchema).min(1).max(6),
  logo: z.object({ assetId: id }).strict().nullable(),
  /** The paintings without the logo; an edit starts from these. */
  paintingIds: z.array(id).max(6),
  /** The finished PNGs on show, in slide order. */
  assetIds: z.array(id).max(6),
  checks: z.array(z.array(slideCheckSchema).max(60)).max(6).optional(),
  stale: z.literal(true).optional(),
  problem: slideProblemSchema.optional(),
}).strict();
export type SlidePoster = z.infer<typeof slidePosterSchema>;

export const postSlidesSchema = z.union([slidePlanSchema, slideDesignSchema, slidePosterSchema]);
export type PostSlides = z.infer<typeof postSlidesSchema>;
/** Slides made before Kely designed or painted them: filled templates. */
export const isPlan = <T extends object>(slides: T | null | undefined): slides is Exclude<T, { kind: string }> => Boolean(slides && !("kind" in slides));
export const isPoster = <T extends object>(slides: T | null | undefined): slides is Extract<T, { kind: "poster" }> => Boolean(slides && "kind" in slides && slides.kind === "poster");
export const isDesign = <T extends object>(slides: T | null | undefined): slides is Extract<T, { kind: "design" }> => Boolean(slides && "kind" in slides && slides.kind === "design");

/**
 * `texts` holds the plain text pieces of each slide, for editing by hand; empty while the design waits to be drawn.
 * `pictures` is set when a slide shows a picture of the brand or the post, not counting the logo.
 */
export type SlideDesignView = Omit<SlideDesign, "css" | "slides" | "images"> & { texts: string[][]; pictures?: true };
export type SlidePosterView = Pick<SlidePoster, "kind" | "assetIds" | "checks" | "stale" | "problem"> & { texts: string[][]; pictures?: true };
export type PostSlidesView = SlidePlan | SlideDesignView | SlidePosterView;

// ---------- Assets, events, spend ----------

/** "reference": an image of a post the company already published; read for its style, never placed on slides. */
export const assetKindSchema = z.enum(["slide", "export", "logo", "illustration", "image", "photo", "reference", "font"]);
export type AssetKind = z.infer<typeof assetKindSchema>;
export const assetContentTypeSchema = z.enum(["image/png", "image/jpeg", "image/webp", "image/svg+xml", "application/pdf", "application/zip", "text/plain; charset=utf-8", "font/ttf"]);
export type AssetContentType = z.infer<typeof assetContentTypeSchema>;

/**
 * What a brand picture is. "graphic", "pattern" and "icon" are pieces of the brand's identity rather than pictures of
 * something; "page" is a screenshot of the site itself, shown to the designer and never placed on a slide.
 */
export const assetRoleSchema = z.enum(["photo", "product", "screenshot", "illustration", "graphic", "pattern", "icon", "page"]);
export type AssetRole = z.infer<typeof assetRoleSchema>;
export const IDENTITY_ROLES: readonly AssetRole[] = ["illustration", "graphic", "pattern", "icon"];

export const assetMetaSchema = z.object({
  index: z.number().int().min(0).max(20).optional(),
  width: z.number().int().positive().max(10000).optional(),
  height: z.number().int().positive().max(10000).optional(),
  format: z.enum(["png", "zip", "pdf", "caption"]).optional(),
  canned: z.boolean().optional(),
  label: line(200).optional(),
  /** For brand images and logos: "site" were collected from the brand's website during analysis, "upload" came from the owner, "generated" was drawn by the image model from the brand's own pictures. */
  source: z.enum(["site", "upload", "generated"]).optional(),
  role: assetRoleSchema.optional(),
  /** For a font file: the family and weight it is one of. */
  family: line(80).optional(),
  weight: z.number().int().min(100).max(900).optional(),
  /** The subject stands on a transparent ground. */
  cutout: z.literal(true).optional(),
  /** The mid-tones were lifted; nothing in the picture was drawn anew. */
  lightened: z.literal(true).optional(),
  /** Found for a post, but nothing on the page says for certain that it shows the subject; the owner has to confirm it. */
  unconfirmed: z.literal(true).optional(),
  /** The background was made by the image model; the subject is the photo's own. */
  newBackground: z.literal(true).optional(),
  /** The photo this one was cut out of or lightened from; it takes that photo's place on slides. */
  from: id.optional(),
  /** Why the owner sent a photo that is not meant for a slide: as a look they like, or for the text in it. */
  use: z.enum(["example", "read"]).optional(),
  /** Text copied from a photo the owner sent as a source, such as the prices on a menu. */
  reads: line(600).optional(),
  /** Where a site image was found. */
  url: publicUrl.optional(),
  /** The question this photo was sent in reply to, so the conversation can show it there. */
  replyTo: line(20).optional(),
  /** Kept off slides; the data is kept and the owner can switch it back. */
  hidden: z.boolean().optional(),
  /** Who hid it: the owner, or the analysis because the picture is decorative (`hiddenReason` says why). */
  hiddenBy: z.enum(["owner", "model"]).optional(),
  hiddenReason: line(200).optional(),
  /** Where `label` came from: page text next to the image, a model looking at the picture, or the owner. An owner label is never replaced. */
  labelBy: z.enum(["site", "model", "owner"]).optional(),
  /** For a site image: the page text found next to it, kept when the label is replaced by a description of the picture. */
  context: line(200).optional(),
  /** For a picture Kely found for one post: what it shows, checked against what the post is about. */
  subject: line(200).optional(),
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

// ---------- Conversation and sources ----------

/** Something a page says that can change or end (a price, the terms of an offer, a piece of news), or a detail that makes its subject worth telling about. */
export const currentThingSchema = z.object({
  kind: z.enum(["price", "offer", "terms", "news", "detail"]),
  /** In the words of the page, as short as it stays exact. */
  claim: required(400),
  quote: line(500),
  /** The quote was found in the page's own text by code; false for a scan or a PDF that only the model read. */
  quoted: z.boolean(),
  /** ISO days; null when the page names none. */
  starts: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).nullable(),
  ends: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).nullable(),
}).strict();
export type CurrentThing = z.infer<typeof currentThingSchema>;

export const pageSourceSchema = z.object({
  id, brandId: id, postId: id.nullable(),
  url: publicUrl,
  title: line(300),
  /** False when the page did not open: nothing it said before counts as checked. */
  opened: z.boolean(),
  things: z.array(currentThingSchema).max(20),
  checkedAt: timestamp,
}).strict();
export type PageSource = z.infer<typeof pageSourceSchema>;

const cardOption = z.object({ value: z.string().regex(/^[a-z0-9_-]{1,40}$/u), label: required(80) }).strict();
/** What the owner can press under one of Kely's messages. `chosen` is set once it is settled; then nothing can be pressed. */
export const messageCardSchema = z.discriminatedUnion("kind", [
  /** One question with ready answers; the owner may also just write. */
  z.object({ kind: z.literal("options"), options: z.array(cardOption).min(1).max(5), chosen: line(40).optional() }).strict(),
  /** What the post will be made from; "make" starts it. */
  z.object({
    kind: z.literal("brief"),
    title: required(80),
    points: z.array(z.object({ text: required(300), url: publicUrl.nullable() }).strict()).min(1).max(8),
    assetIds: z.array(id).max(6),
    chosen: line(40).optional(),
  }).strict(),
  /** The owner and a page say different things about a price, date or term. The owner's choice holds for this post. */
  z.object({
    kind: z.literal("conflict"),
    about: required(120),
    owner: required(200), page: required(200), url: publicUrl,
    chosen: z.enum(["owner", "page"]).optional(),
  }).strict(),
  /** May this fact be kept for the business and later posts? */
  z.object({ kind: z.literal("remember"), was: line(400).nullable(), now: required(400), chosen: z.enum(["always", "post"]).optional() }).strict(),
  /** A photo of a client may be published. */
  z.object({ kind: z.literal("consent"), assetIds: z.array(id).min(1).max(MAX_SENT_PHOTOS), chosen: z.enum(["yes", "no"]).optional() }).strict(),
  /** A change that was made; `changeId` is its event, `undone` once it was taken back. */
  z.object({ kind: z.literal("change"), changeId: id, undone: z.literal(true).optional() }).strict(),
  /** The post is finished. */
  z.object({ kind: z.literal("ready") }).strict(),
  /** Something failed; "retry" starts the same thing again. */
  z.object({ kind: z.literal("failed"), code: line(60), chosen: line(40).optional() }).strict(),
]);
export type MessageCard = z.infer<typeof messageCardSchema>;

export const postMessageSchema = z.object({
  id,
  author: z.enum(["owner", "kely"]),
  text: line(4000),
  assetIds: z.array(id).max(MAX_SENT_PHOTOS),
  card: messageCardSchema.nullable(),
  createdAt: timestamp,
}).strict();
export type PostMessage = z.infer<typeof postMessageSchema>;

/**
 * POST posts/:id/messages. `press` answers a card: "make" on a brief, "retry" on a failure, otherwise one of the
 * card's values; `text` is then the label that was pressed. The answer arrives by polling the post.
 */
export const sendMessageRequestSchema = z.object({
  text: line(2000),
  assetIds: z.array(id).max(MAX_SENT_PHOTOS).default([]),
  /** The slide on screen. */
  slide: z.number().int().min(0).max(5).nullable().default(null),
  press: z.object({ messageId: id, value: z.string().regex(/^[a-z0-9_-]{1,40}$/u) }).strict().optional(),
}).strict().refine(input => input.text || input.assetIds.length || input.press, "Write a message or add a photo.");
export type SendMessageRequest = z.input<typeof sendMessageRequestSchema>;

/** POST posts/:id/version: a finished post made again for one other network, with its own text. It counts as another post. */
export const versionRequestSchema = z.object({ platform: platformSchema }).strict();
export type VersionRequest = z.infer<typeof versionRequestSchema>;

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
  slides: postSlidesSchema.nullable(),
  error: stepErrorSchema.nullable(),
  canned: z.boolean(),
  /** "With pictures", set with the idea or at variant choice: brand and site images and generated illustrations may go on the slides. */
  withPictures: z.boolean().default(true),
  /** A short title for lists and headings, written with the questions; null until then. */
  title: line(80).nullable().default(null),
  /** Kely chose `job` from the idea; the owner did not pick it. */
  jobInferred: z.boolean().default(false),
  progress: stepProgressSchema.nullable().default(null),
  /** The post this one was made from for another network. */
  versionOf: id.nullable().default(null),
  createdAt: timestamp,
  updatedAt: timestamp,
}).strict();
export type Post = z.infer<typeof postSchema>;

/** A post as it leaves the server. */
export type ListedPost = Omit<Post, "slides"> & { slides: PostSlidesView | null };
/** One change asked for in the conversation, and what Kely answered. */
export type PostChange = { request: string; result: string; assetIds?: string[]; undone?: boolean };
export type Trial = { postsLeft: number; editsLeft: number };
export type PostView = ListedPost & {
  messages: PostMessage[];
  /** Kely is working on an answer; writing more is fine meanwhile. */
  thinking: boolean;
  /** The pages opened for this post, latest check of each. */
  sources: PageSource[];
  /** This post for the other networks, itself left out. */
  versions: { id: string; platform: Platform }[];
  changes: PostChange[];
  /** The latest change can be taken back: what it changed is still as it left it. */
  canUndo: boolean;
  /** What is left of the free allowance; null when the account has none to count. */
  trial: Trial | null;
  variants: Variant[];
  assets: Asset[];
  /** What is left of MAX_SLIDE_REDESIGNS and MAX_SLIDE_WORD_EDITS. */
  slideChanges: { redesigns: number; wordEdits: number };
};

// ---------- HTTP requests ----------

/** `name` and `language` may be left out: the analysis reads both from the site. Until then the name is a guess from the host. */
export const createBrandRequestSchema = z.object({
  name: required(100).optional(),
  website: z.union([publicUrl, z.literal("")]).default(""),
  language: languageSchema.optional(),
  examples: z.array(brandExampleSchema).max(20).default([]),
}).strict().transform(input => ({ ...input, name: input.name ?? nameFromHost(input.website), language: input.language ?? "en" }));

/** "houseofsmile.de" → "Houseofsmile": a placeholder until the site's own name is read. */
export function nameFromHost(website: string): string {
  try {
    const label = new URL(website).hostname.replace(/^www\./u, "").split(".")[0] ?? "";
    return (label.charAt(0).toUpperCase() + label.slice(1)).slice(0, 100) || "My brand";
  } catch { return "My brand"; }
}
export type CreateBrandRequest = z.input<typeof createBrandRequestSchema>;

export const updateBrandRequestSchema = z.object({
  name: required(100).optional(),
  website: z.union([publicUrl, z.literal("")]).optional(),
  language: languageSchema.optional(),
  examples: z.array(brandExampleSchema).max(20).optional(),
  brief: brandBriefSchema.optional(),
  kit: brandKitSchema.optional(),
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

/** The idea of a post started from a photo alone; Kely then asks what the photo is for. */
export const PHOTO_ONLY_IDEA = "A photo, sent without words.";

/** Without `platform` the post takes the owner's last post's platform; without `job` Kely infers it with the questions. */
export const createPostRequestSchema = z.object({
  brandId: id,
  platform: platformSchema.optional(),
  job: postJobSchema.optional(),
  idea: required(2000),
  withPictures: z.boolean().optional(),
  /** The page the idea came from; Kely opens it first. */
  url: publicUrl.optional(),
  /** Photos follow in a message, so Kely waits for it. */
  wait: z.boolean().optional(),
}).strict();
export type CreatePostRequest = z.infer<typeof createPostRequestSchema>;

/** PATCH posts/:id: the owner changes what Kely inferred or, before the post is made, the network it is for. */
export const updatePostRequestSchema = z.object({ job: postJobSchema.optional(), platform: platformSchema.optional() }).strict().refine(value => Object.keys(value).length > 0, "Send at least one field.");
export type UpdatePostRequest = z.infer<typeof updatePostRequestSchema>;

/** POST posts/:id/questions/:questionId/swap: the owner does not know; Kely asks the same thing another way, once. */
export const swapQuestionRequestSchema = z.object({}).strict();

/** Current versions a post can hold: the first one and what "Another version" adds. */
export const MAX_VERSIONS = 5;

/** How the owner wants the next version to differ; without one Kely takes another direction. */
export const versionWishSchema = z.enum(["shorter", "longer", "more_personal", "more_direct"]);
export type VersionWish = z.infer<typeof versionWishSchema>;

/** POST posts/:id/variants: write one more version beside the current ones. */
export const anotherVersionRequestSchema = z.object({ wish: versionWishSchema.optional() }).strict();
export type AnotherVersionRequest = z.infer<typeof anotherVersionRequestSchema>;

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

/** With `redraw` the slides stay on screen and are designed again from the new text in the background, while redesigns are left. */
export const textRequestSchema = z.object({ text: required(10000), redraw: z.literal(true).optional(), /** The caption the edit was made from; a different stored one refuses the save. */ was: z.string().max(10000).optional() }).strict();
export type TextRequest = z.infer<typeof textRequestSchema>;

export const renderRequestSchema = z.object({
  look: lookIdSchema.optional(),
  /** Hand-edited slot text for the current plan; archetypes and images must stay as planned. Re-renders without a model call. */
  slides: z.array(slideSpecSchema).min(1).max(6).optional(),
  /** Hand-edited text of a design: the same pieces `SlideDesignView.texts` listed, in the same order. No model call. */
  texts: z.array(z.array(z.string().max(1000)).max(400)).min(1).max(6).optional(),
  /** Design the slides again from the final text. Without it existing slides are only drawn again. */
  replan: z.literal(true).optional(),
}).strict();
export type RenderRequest = z.infer<typeof renderRequestSchema>;

/**
 * POST posts/:id/change: one message to Kely beside a finished post. `slide` is the one on screen, `assetIds` the photos
 * sent along, and `choice` the owner's answer when the last response had `ask`.
 */
export const changeRequestSchema = z.object({
  request: line(500), slide: z.number().int().min(0).max(5), assetIds: z.array(id).max(MAX_SENT_PHOTOS).default([]),
  choice: z.enum(["caption", "slides", "place", "example", "shown", "post", "always"]).optional(),
}).strict().refine(input => input.request || input.assetIds.length, "Write what to change or add a photo.");
export type ChangeRequest = z.infer<typeof changeRequestSchema>;

/** POST posts/:id/undo. With `changeId` only that change is taken back, and only while it is the latest. */
export const undoRequestSchema = z.object({ changeId: id.optional() }).strict();

/** POST membership. */
export const emptyRequestSchema = z.object({}).strict();

export const exportFormatSchema = z.enum(["png", "zip", "pdf", "caption"]);
export type ExportFormat = z.infer<typeof exportFormatSchema>;
export const exportQuerySchema = z.object({
  format: exportFormatSchema.default("zip"),
  slide: z.coerce.number().int().min(0).max(5).optional(),
}).strict();
export type ExportQuery = z.infer<typeof exportQuerySchema>;

export const listPostsQuerySchema = z.object({ brandId: id.optional() }).strict();

// ---------- HTTP responses ----------

/** A brand as one brand's endpoints return it: `readingNotes` are what the latest analysis could not do, in the owner's words. */
export type BrandView = Brand & { readingNotes: string[] };
export type BrandResponse = { brand: BrandView };
/** News and offers found on request, each with the page that says so. They hold for a day. */
export const brandIdeasSchema = z.object({ checkedAt: timestamp, items: z.array(z.object({ idea: z.string().max(400), url: z.string().url().max(2000), ends: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).optional() }).strict()).max(5) }).strict();
export type BrandIdeas = z.infer<typeof brandIdeasSchema>;
export type BrandIdeasResponse = { ideas: BrandIdeas };
export type BrandListResponse = { brands: Brand[] };
export type PostResponse = { post: PostView };
/** With `ask` nothing was changed: the owner has to say whether the caption or a slide is meant, what the photo is for, or whether it goes for this post or for the business. */
export type ChangeResponse = PostResponse & { ask?: "target" | "photo" | "scope"; slide?: number };
export type PostListResponse = { posts: ListedPost[] };
export type AssetResponse = { asset: Asset };

// ---------- Rules the server enforces and the interface mirrors ----------

const answerGiven = (answer: Answer | undefined) => Boolean(answer && !answer.skipped && answer.answer.trim());

/** Required questions still without a non-empty answer; optional: older posts have no required questions. */
export function unansweredRequired(post: Pick<Post, "questions" | "answers">): Question[] {
  const byQuestion = new Map(post.answers.map(answer => [answer.questionId, answer]));
  return post.questions.filter(question => question.required && !answerGiven(byQuestion.get(question.id)));
}

export const isAnswered = (post: Pick<Post, "answers">, question: Pick<Question, "id">) => answerGiven(post.answers.find(answer => answer.questionId === question.id));

/** The [NEEDS: …] gaps a draft leaves for details only the owner knows. */
export const NEEDS_PATTERN = /\[NEEDS:\s*([^\]]*)\]/gu;
export const gapsIn = (text: string) => [...text.matchAll(NEEDS_PATTERN)].map(match => ({ token: match[0], ask: match[1].trim() }));

export const MAX_FACTS = 60;
/** A brand is written from at least this many facts; a reading that ends with fewer asks the owner for more. */
export const MIN_FACTS = 3;
// Words whose full stop does not end a sentence, in the languages Kely reads.
const ABBREVIATIONS = new Set("dr prof mr mrs ms st inc ltd co corp no approx ca vs e.g i.e z.b u.a d.h bzw inkl exkl zzgl ggf nr str mwst sog вул ім просп тис напр".split(" "));
/** Prose about a company, one sentence per line. Initials and common abbreviations do not end a sentence. */
export const sentenceLines = (text: string) => text.replace(/(\S*?)([.!?…]["”»)]?)[^\S\n]+(?=["“„«(]?[\p{Lu}\d])/gu, (whole, word: string, stop: string) => {
  const bare = word.replace(/^[("“„«]+/u, "");
  return stop.startsWith(".") && (/^\p{L}$/u.test(bare) || ABBREVIATIONS.has(bare.toLowerCase())) ? whole : `${word}${stop}\n`;
});
const splitFactLines = (text: string) => text.split(/\n+/u).flatMap(line => (line.length <= 400 ? [line] : line.split(/(?<=[.!?])\s+/u))).map(line => line.trim().slice(0, 400)).filter(line => line.length >= 3);

/**
 * Owner-supplied lines become facts in the owner's own words; long paragraphs are split at sentence ends. Ids take the
 * free numbers among F1–F99, so removing and adding facts never runs out of ids. `rejected` counts lines that did not fit.
 */
export function linesToFacts(text: string, existing: Pick<BrandFact, "id">[], website = ""): { facts: BrandFact[]; rejected: number } {
  const lines = splitFactLines(text);
  const used = new Set(existing.map(fact => fact.id));
  const free = Array.from({ length: 99 }, (_, index) => `F${index + 1}`).filter(factId => !used.has(factId));
  const room = Math.max(0, Math.min(free.length, MAX_FACTS - existing.length));
  const facts = lines.slice(0, room).map((claim, index) => ({ id: free[index], claim, quote: claim, url: website || USER_FACT_URL, source: "user" as const }));
  return { facts, rejected: lines.length - facts.length };
}
