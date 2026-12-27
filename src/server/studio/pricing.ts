// USD per 1M tokens, OpenAI pricing page as read on 2026-11-18.
// cacheWrite is the 30-minute TTL rate; studio never requests the 12h TTL.
export const PRICES = {
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
  "gpt-6.1-terra": { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5 },
  "gpt-6.2-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  "gpt-6.3-astra": { input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40 },
} as const;

export type Model = keyof typeof PRICES;

export const LONG_CONTEXT_TOKENS = 272_000;

export type Usage = {
  input_tokens: number;
  cached_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
};

// Price per 1M tokens in USD equals micro-USD per token, so token counts multiply directly.
// Reasoning tokens are billed as output and are already included in output_tokens.
export function costMicros(model: Model, usage: Usage): number {
  if (usage.input_tokens > LONG_CONTEXT_TOKENS) throw new Error("Input is in the long-context price band, which studio does not price.");
  const price = PRICES[model];
  const uncached = Math.max(0, usage.input_tokens - usage.cached_tokens - usage.cache_write_tokens);
  return Math.ceil(uncached * price.input + usage.cached_tokens * price.cachedInput + usage.cache_write_tokens * price.cacheWrite + usage.output_tokens * price.output);
}

export function worstCaseMicros(model: Model, inputTokensUpperBound: number, maxOutputTokens: number): number {
  const price = PRICES[model];
  return Math.ceil(inputTokensUpperBound * price.cacheWrite + maxOutputTokens * price.output);
}

// One token per two UTF-8 bytes overcounts English (~4 bytes/token) and Cyrillic (~5 bytes/token) alike.
export function inputTokensUpperBound(serializedRequest: string): number {
  return Math.ceil(Buffer.byteLength(serializedRequest, "utf8") / 2);
}

/**
 * Image input at `detail: "low"` is fitted into 512×512 px and billed as input tokens: 32 px patches (at most 16×16 = 256)
 * times a per-model multiplier (developers.openai.com/api/docs/guides/images-vision, read 2026-11-19). The GPT-6 text
 * models have no published multiplier; the listed ones run 1.2 to 2.46, so 3 is used for the bound.
 */
export const IMAGE_INPUT_TOKENS_UPPER_BOUND = 256 * 3;

/** The same bound for `detail: "high"` on an image that fits 760×760 px: at most 24×24 = 576 patches, times 3, rounded up. */
export const HIGH_DETAIL_IMAGE_TOKENS_UPPER_BOUND = 1_800;

/** A PDF sent as a file is billed as its text plus a picture of each page; this bounds one of up to 8 pages. */
export const PDF_INPUT_TOKENS_UPPER_BOUND = 40_000;

/** One web search call; the pages it returns are billed as input tokens of the model that asked. */
export const WEB_SEARCH_CALL_MICROS = 10_000;
/** Input the provider may add per search. No limit can be sent, so this is an estimate to correct from studio_spend. */
export const WEB_SEARCH_INPUT_TOKENS = 40_000;

export const microsToUsd = (micros: number) => micros / 1_000_000;
export const usdToMicros = (usd: number) => Math.round(usd * 1_000_000);

// ---------- Image model ----------

// USD per 1M tokens, developers.openai.com/api/docs/models/gpt-image-2.6-flare as read on 2026-11-19. The docs publish
// no per-image price: an image is billed by the output tokens its `usage` reports.
export const IMAGE_PRICES = {
  "gpt-image-2.6-flare": { textInput: 5, imageInput: 8, imageOutput: 30 },
  "gpt-image-2.6-sunburst": { textInput: 5, imageInput: 8, imageOutput: 30 },
} as const;

export type ImageModel = keyof typeof IMAGE_PRICES;
export type ImageUsage = { text_input_tokens: number; image_input_tokens: number; output_tokens: number };

/**
 * Reserved per image before the call. No output cap can be sent with an image request, but the output token count is
 * set by size and quality: three live 1536x1024 medium calls on 2026-11-21 each reported exactly 1,132. The bound
 * leaves about twice that, so a change in the provider's count shows up as a settled cost above estimate, not a
 * refused call.
 */
export const IMAGE_WORST_CASE_OUTPUT_TOKENS = 2_400;
/** Reserved for one picture sent to be edited; the settled cost uses the count the answer reports. */
export const IMAGE_INPUT_TOKENS_BOUND = 6_000;

export function imageCostMicros(model: ImageModel, usage: ImageUsage): number {
  const price = IMAGE_PRICES[model];
  return Math.ceil(usage.text_input_tokens * price.textInput + usage.image_input_tokens * price.imageInput + usage.output_tokens * price.imageOutput);
}

/** The same for a slide painted at 1088x1360, high quality. */
export const POSTER_WORST_CASE_OUTPUT_TOKENS = 6_000;

export function imageWorstCaseMicros(model: ImageModel, promptTokensUpperBound: number, imageInputTokens = 0, outputTokens = IMAGE_WORST_CASE_OUTPUT_TOKENS): number {
  const price = IMAGE_PRICES[model];
  return Math.ceil(promptTokensUpperBound * price.textInput + imageInputTokens * price.imageInput + outputTokens * price.imageOutput);
}
