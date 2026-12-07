import { z } from "zod";
import { AppError } from "../errors";
import { heartbeat } from "./background";
import { studioImagesLive, studioLive } from "./env";
import { costMicros, IMAGE_INPUT_TOKENS_UPPER_BOUND, imageCostMicros, imageWorstCaseMicros, inputTokensUpperBound, microsToUsd, worstCaseMicros, type ImageModel, type ImageUsage, type Model, type Usage } from "./pricing";
import { failSpend, markSpendUnknown, reserveSpend, settleSpend } from "./spend";

export type Effort = "low" | "medium" | "high";
/** `fallback` answers the step instead when `model` is unavailable (see withFallback). */
export type StepConfig = { model: Model; effort: Effort; maxOutputTokens: number; fallback?: Model };

// Limits include reasoning tokens. Each is kept at about 2.5 times the largest output of its step in studio_spend:
// the guard reserves the full limit before every call, and an answer cut off at the limit fails and is still billed.
export const STUDIO_MODELS = {
  brief: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 2_000 },
  facts: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 4_000 },
  questions: { model: "gpt-6-luna", effort: "low", maxOutputTokens: 3_000, fallback: "gpt-6.1-terra" },
  angles: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 4_500 },
  filter: { model: "gpt-6-luna", effort: "low", maxOutputTokens: 4_000, fallback: "gpt-6.1-terra" },
  draft: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 3_000 },
  critique: { model: "gpt-6.2-sol", effort: "medium", maxOutputTokens: 2_000 },
  rewrite: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 2_000 },
  slides: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 2_500 },
  vision: { model: "gpt-6-luna", effort: "low", maxOutputTokens: 1_000, fallback: "gpt-6.1-terra" },
} satisfies Record<string, StepConfig>;

/** An image is sent inline as a data URL; `low` detail fits it into 512×512, which bounds its tokens (see IMAGE_INPUT_TOKENS_UPPER_BOUND). */
export type ModelContentPart = { type: "input_text"; text: string } | { type: "input_image"; image_url: `data:image/${"jpeg" | "png"};base64,${string}`; detail: "low" };
export type ModelMessage = { role: "developer" | "user"; content: string | ModelContentPart[] };

/** Request size for the worst case: image data is counted by its token bound, not by its base64 bytes. */
export function requestTokensUpperBound(body: ReturnType<typeof buildRequest>): number {
  let images = 0;
  const textOnly = JSON.stringify(body, (key, value) => {
    if (key === "image_url" && typeof value === "string") { images += 1; return ""; }
    return value;
  });
  return inputTokensUpperBound(textOnly) + images * IMAGE_INPUT_TOKENS_UPPER_BOUND;
}

export type ModelCall<S extends z.ZodType> = {
  step: string;
  model: Model;
  messages: ModelMessage[];
  schema: S;
  schemaName?: string;
  effort: Effort;
  maxOutputTokens: number;
  fallback?: Model;
  /** Added to the spend record's note. */
  note?: string;
  ownerId: string | null;
  postId?: string | null;
  brandId?: string | null;
  cacheKey?: string;
  canned: () => z.input<S>;
};

export type ModelResult<T> = {
  output: T;
  canned: boolean;
  spendId: string | null;
  usage: Usage | null;
  costUsd: number;
  responseId: string | null;
};

const SUPPORTED_FORMATS = new Set(["date-time", "time", "date", "duration", "email", "hostname", "ipv4", "ipv6", "uuid"]);

function tighten(node: unknown, path: string): unknown {
  if (Array.isArray(node)) return node.map((item, index) => tighten(item, `${path}[${index}]`));
  if (!node || typeof node !== "object") return node;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "$schema") continue;
    if (key === "format" && typeof value === "string" && !SUPPORTED_FORMATS.has(value)) continue;
    if ((key === "minimum" || key === "maximum") && Math.abs(Number(value)) === Number.MAX_SAFE_INTEGER) continue;
    result[key] = key === "properties" && value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).map(([name, child]) => [name, tighten(child, `${path}.${name}`)]))
      : tighten(value, `${path}.${key}`);
  }
  if (result.type === "object") {
    const keys = Object.keys((result.properties ?? {}) as object);
    const requiredKeys = new Set((result.required ?? []) as string[]);
    const optional = keys.filter(key => !requiredKeys.has(key));
    if (optional.length) throw new Error(`Strict model schema at ${path}: every property must be required (${optional.join(", ")}); use nullable instead.`);
    if (result.additionalProperties !== false) throw new Error(`Strict model schema at ${path}: objects must not allow additional properties.`);
  }
  return result;
}

export function strictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return tighten(z.toJSONSchema(schema, { target: "draft-2020-12" }), "$") as Record<string, unknown>;
}

export function buildRequest(call: Pick<ModelCall<z.ZodType>, "step" | "model" | "messages" | "schema" | "schemaName" | "effort" | "maxOutputTokens" | "cacheKey">) {
  return {
    model: call.model,
    input: call.messages,
    reasoning: { effort: call.effort },
    text: { format: { type: "json_schema" as const, name: call.schemaName ?? `studio_${call.step.replace(/[^a-z0-9]+/gu, "_")}`.slice(0, 64), schema: strictJsonSchema(call.schema), strict: true } },
    max_output_tokens: call.maxOutputTokens,
    store: false,
    ...(call.cacheKey ? { prompt_cache_key: call.cacheKey } : {}),
  };
}

function modelError(code: string, message: string) {
  return new AppError(code, message, 502);
}

// The slowest call measured locally took 76 s (angles); a call that has not answered by this point is treated as lost.
const MODEL_TIMEOUT_MS = 180_000;

/**
 * The provider answered that it cannot serve the model right now (5xx, overloaded 429); another model may.
 * No response at all is not this: the request may have been billed, so it is never repeated elsewhere.
 */
export class ModelUnavailable extends AppError {
  constructor(message: string, public httpStatus: number) {
    super("model_http_error", message, 502);
  }
}

const quotaExhausted = (status: number, body: string) => status === 429 && /insufficient_quota|billing/iu.test(body);

// A 429 for an exhausted quota or billing limit fails on every model of the account, so it is not an outage.
export function providerUnavailable(status: number, body: string): boolean {
  if (status >= 500) return true;
  return status === 429 && !quotaExhausted(status, body);
}

/**
 * Runs the call once; if the model is unavailable and the step names a fallback, runs it once more on the fallback.
 * Request errors (4xx), refusals and bad output never switch models. Each attempt has its own spend record.
 */
export async function withFallback<T>(call: ModelCall<z.ZodType>, attempt: (call: ModelCall<z.ZodType>) => Promise<T>): Promise<T> {
  try {
    return await attempt(call);
  } catch (error) {
    if (!(error instanceof ModelUnavailable) || !call.fallback || call.fallback === call.model) throw error;
    console.warn("Studio model unavailable; repeating the step once on the fallback model.", { step: call.step, model: call.model, fallback: call.fallback, httpStatus: error.httpStatus });
    return attempt({ ...call, model: call.fallback, fallback: undefined, note: `fallback for ${call.model} (HTTP ${error.httpStatus})` });
  }
}

type RawResponse = {
  id?: unknown;
  status?: unknown;
  incomplete_details?: unknown;
  usage?: { input_tokens?: unknown; output_tokens?: unknown; input_tokens_details?: Record<string, unknown>; output_tokens_details?: Record<string, unknown> };
  output?: { type?: unknown; content?: { type?: unknown; text?: unknown; refusal?: unknown }[] }[];
};

const count = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0);

/** What an error body may record: its `type` and `code`, never the message, which can quote the request or a key fragment. */
function errorSummary(raw: string): string {
  try {
    const error = (JSON.parse(raw) as { error?: { type?: unknown; code?: unknown } }).error;
    return `type=${typeof error?.type === "string" ? error.type.slice(0, 80) : "none"} code=${typeof error?.code === "string" ? error.code.slice(0, 80) : "none"}`;
  } catch {
    return "error body is not JSON";
  }
}

/**
 * Sends one request whose worst case is already reserved as `spendId` and returns its JSON body. Every other ending is
 * booked here: no response or an unreadable body keeps the worst case, an HTTP error is booked at $0. Nothing is retried.
 */
async function postReserved(spendId: string, url: string, body: string, apiKey: string, options: { who: "model" | "image"; fallbackable: boolean }) {
  const subject = options.who === "model" ? "The model" : "The image model";
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` }, body, signal: AbortSignal.timeout(MODEL_TIMEOUT_MS) });
  } catch (error) {
    await markSpendUnknown(spendId, { httpStatus: null, note: `No response (${(error as Error).name}); worst case kept because the request may have been billed.` });
    throw modelError("model_no_response", `${subject} did not respond. Nothing was retried; start the step again when ready.`);
  }
  const requestId = response.headers.get("x-request-id");
  const raw = await response.text().catch(() => null);
  if (raw === null) {
    await markSpendUnknown(spendId, { httpStatus: response.status, note: `${requestId ?? "no request id"}: body could not be read; worst case kept.` });
    throw modelError("model_no_response", `${subject} response could not be read. Nothing was retried.`);
  }
  if (!response.ok) {
    await failSpend(spendId, { httpStatus: response.status, note: `${requestId ?? "no request id"}: ${errorSummary(raw)}` });
    if (quotaExhausted(response.status, raw)) throw new AppError("provider_quota", "Kely's beta budget is used up for now, so this step stopped. Nothing was charged, and your work so far is kept.", 502);
    const message = `The ${options.who} provider returned HTTP ${response.status}.`;
    if (options.fallbackable && providerUnavailable(response.status, raw)) throw new ModelUnavailable(message, response.status);
    throw modelError("model_http_error", `${message} Nothing was retried.`);
  }
  try {
    return { status: response.status, requestId, json: JSON.parse(raw) as unknown };
  } catch {
    await markSpendUnknown(spendId, { httpStatus: response.status, note: "HTTP 200 with a body that is not JSON; worst case kept." });
    throw modelError("model_invalid_output", `The ${options.who} provider returned an unreadable response.`);
  }
}

// No retries on the same model; an unavailable model with a fallback gets one more attempt there (withFallback).
export async function callModel<S extends z.ZodType>(call: ModelCall<S>): Promise<ModelResult<z.output<S>>> {
  const result = await withFallback(call, attempt => callOnce(attempt as ModelCall<S>));
  await heartbeat();
  return result;
}

async function callOnce<S extends z.ZodType>(call: ModelCall<S>): Promise<ModelResult<z.output<S>>> {
  await heartbeat();
  const body = buildRequest(call);
  if (!studioLive()) {
    return { output: call.schema.parse(call.canned()), canned: true, spendId: null, usage: null, costUsd: 0, responseId: null };
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw modelError("model_not_configured", "Live generation is on but no OpenAI key is configured.");

  const worst = worstCaseMicros(call.model, requestTokensUpperBound(body), call.maxOutputTokens);
  const spendId = await reserveSpend({ ownerId: call.ownerId, postId: call.postId, brandId: call.brandId, step: call.step, model: call.model, worstCaseMicros: worst });
  const posted = await postReserved(spendId, "https://api.openai.com/v1/responses", JSON.stringify(body), apiKey, { who: "model", fallbackable: true });
  const { status } = posted;
  const parsed = posted.json as RawResponse;
  const responseId = typeof parsed.id === "string" ? parsed.id : null;
  const rawUsage = parsed.usage;
  if (!rawUsage || typeof rawUsage.input_tokens !== "number" || typeof rawUsage.output_tokens !== "number") {
    await markSpendUnknown(spendId, { httpStatus: status, responseId, note: "Response carried no usable usage block; worst case kept." });
    throw modelError("model_invalid_output", "The model response had no usage information.");
  }
  const usage: Usage = {
    input_tokens: count(rawUsage.input_tokens),
    cached_tokens: count(rawUsage.input_tokens_details?.cached_tokens),
    cache_write_tokens: count(rawUsage.input_tokens_details?.cache_write_tokens),
    output_tokens: count(rawUsage.output_tokens),
    reasoning_tokens: count(rawUsage.output_tokens_details?.reasoning_tokens),
  };
  const cost = costMicros(call.model, usage);
  const unpriced = Object.keys(rawUsage.input_tokens_details ?? {}).filter(key => !["cached_tokens", "cache_write_tokens"].includes(key));
  await settleSpend(spendId, {
    usage, costMicros: cost, httpStatus: status, responseId,
    note: [call.note ?? "", parsed.incomplete_details ? `incomplete: ${JSON.stringify(parsed.incomplete_details)}` : "", unpriced.length ? `unpriced input detail keys: ${unpriced.join(",")}` : ""].filter(Boolean).join("; "),
  });

  const parts = (parsed.output ?? []).filter(item => item?.type === "message").flatMap(item => item.content ?? []);
  if (parts.some(part => part?.type === "refusal")) throw modelError("model_refused", "The model declined this step.");
  const outputText = parts.find(part => part?.type === "output_text")?.text;
  if (parsed.status !== "completed" || typeof outputText !== "string") throw modelError("model_incomplete", "The model stopped before finishing this step.");
  let json: unknown;
  try {
    json = JSON.parse(outputText);
  } catch {
    throw modelError("model_invalid_output", "The model returned text that is not JSON.");
  }
  const checked = call.schema.safeParse(json);
  if (!checked.success) throw modelError("model_invalid_output", "The model output did not match the expected shape.");
  return { output: checked.data, canned: false, spendId, usage, costUsd: microsToUsd(cost), responseId };
}

// ---------- Images ----------

export const STUDIO_IMAGE_MODEL = { model: "gpt-image-2.6-flare", size: "1536x1024", quality: "medium" } as const satisfies { model: ImageModel; size: string; quality: string };


export type ImageCall = { step: string; prompt: string; ownerId: string; postId: string; canned: () => Promise<Buffer> };
export type ImageResult = { bytes: Buffer; canned: boolean; spendId: string | null; costUsd: number; worstCaseUsd: number };

export function imageQuote(prompt = "x".repeat(2000)) {
  return { model: STUDIO_IMAGE_MODEL.model, live: studioImagesLive(), worstCaseUsd: microsToUsd(imageWorstCaseMicros(STUDIO_IMAGE_MODEL.model, inputTokensUpperBound(prompt))) };
}

/** One image, same guard as callModel: worst case reserved first, settled from `usage`, nothing retried. */
export async function callImageModel(call: ImageCall): Promise<ImageResult> {
  await heartbeat();
  const result = await callImageOnce(call);
  await heartbeat();
  return result;
}

async function callImageOnce(call: ImageCall): Promise<ImageResult> {
  const { model, size, quality } = STUDIO_IMAGE_MODEL;
  const body = JSON.stringify({ model, prompt: call.prompt, size, quality, n: 1, output_format: "png", background: "opaque", moderation: "auto" });
  const worst = imageWorstCaseMicros(model, inputTokensUpperBound(body));
  if (!studioImagesLive()) return { bytes: await call.canned(), canned: true, spendId: null, costUsd: 0, worstCaseUsd: microsToUsd(worst) };
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw modelError("model_not_configured", "Live images are on but no OpenAI key is configured.");
  const spendId = await reserveSpend({ ownerId: call.ownerId, postId: call.postId, step: call.step, model, worstCaseMicros: worst });

  const { status, requestId, json } = await postReserved(spendId, "https://api.openai.com/v1/images/generations", body, apiKey, { who: "image", fallbackable: false });
  const parsed = json as { data?: { b64_json?: unknown }[]; usage?: { input_tokens?: unknown; output_tokens?: unknown; input_tokens_details?: { text_tokens?: unknown; image_tokens?: unknown } } };
  const usage = parsed.usage;
  if (!usage || typeof usage.output_tokens !== "number" || typeof usage.input_tokens !== "number") {
    await markSpendUnknown(spendId, { httpStatus: status, note: `${requestId ?? "no request id"}: no usable usage block; worst case kept.` });
    throw modelError("model_invalid_output", "The image response had no usage information.");
  }
  const details = usage.input_tokens_details ?? {};
  const imageInput = count(details.image_tokens);
  const priced: ImageUsage = { text_input_tokens: Math.max(0, count(usage.input_tokens) - imageInput), image_input_tokens: imageInput, output_tokens: count(usage.output_tokens) };
  const cost = imageCostMicros(model, priced);
  await settleSpend(spendId, {
    usage: { input_tokens: count(usage.input_tokens), cached_tokens: 0, cache_write_tokens: 0, output_tokens: priced.output_tokens, reasoning_tokens: 0 },
    costMicros: cost, httpStatus: status, responseId: requestId, note: `image ${size} ${quality}`,
  });
  const b64 = parsed.data?.[0]?.b64_json;
  if (typeof b64 !== "string" || !b64) throw modelError("model_invalid_output", "The image response carried no image.");
  return { bytes: Buffer.from(b64, "base64"), canned: false, spendId, costUsd: microsToUsd(cost), worstCaseUsd: microsToUsd(worst) };
}
