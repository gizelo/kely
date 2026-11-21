import { z } from "zod";
import { AppError } from "../errors";
import { studioLive } from "./env";
import { costMicros, IMAGE_INPUT_TOKENS_UPPER_BOUND, imageCostMicros, imageWorstCaseMicros, inputTokensUpperBound, microsToUsd, worstCaseMicros, type ImageModel, type ImageUsage, type Model, type Usage } from "./pricing";
import { failSpend, markSpendUnknown, reserveSpend, settleSpend } from "./spend";

export type Effort = "low" | "medium" | "high";
export type StepConfig = { model: Model; effort: Effort; maxOutputTokens: number };

export const STUDIO_MODELS = {
  brief: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 8_000 },
  questions: { model: "gpt-6-luna", effort: "low", maxOutputTokens: 4_000 },
  angles: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 16_000 },
  filter: { model: "gpt-6-luna", effort: "low", maxOutputTokens: 8_000 },
  draft: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 12_000 },
  critique: { model: "gpt-6.2-sol", effort: "medium", maxOutputTokens: 12_000 },
  rewrite: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 8_000 },
  slides: { model: "gpt-6.1-terra", effort: "medium", maxOutputTokens: 8_000 },
  vision: { model: "gpt-6-luna", effort: "low", maxOutputTokens: 4_000 },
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

type RawResponse = {
  id?: unknown;
  status?: unknown;
  incomplete_details?: unknown;
  usage?: { input_tokens?: unknown; output_tokens?: unknown; input_tokens_details?: Record<string, unknown>; output_tokens_details?: Record<string, unknown> };
  output?: { type?: unknown; content?: { type?: unknown; text?: unknown; refusal?: unknown }[] }[];
};

const count = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0);

// One attempt per call: a failed call is never retried here, the user restarts the step.
export async function callModel<S extends z.ZodType>(call: ModelCall<S>): Promise<ModelResult<z.output<S>>> {
  const body = buildRequest(call);
  if (!studioLive()) {
    return { output: call.schema.parse(call.canned()), canned: true, spendId: null, usage: null, costUsd: 0, responseId: null };
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw modelError("model_not_configured", "Live generation is on but no OpenAI key is configured.");

  const serialized = JSON.stringify(body);
  const worst = worstCaseMicros(call.model, requestTokensUpperBound(body), call.maxOutputTokens);
  const spendId = await reserveSpend({ ownerId: call.ownerId, postId: call.postId, brandId: call.brandId, step: call.step, model: call.model, worstCaseMicros: worst });

  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: serialized,
      signal: AbortSignal.timeout(600_000),
    });
  } catch (error) {
    await markSpendUnknown(spendId, { httpStatus: null, note: `No response (${(error as Error).name}); worst case kept because the request may have been billed.` });
    throw modelError("model_no_response", "The model did not respond. Nothing was retried; start the step again when ready.");
  }

  const requestId = response.headers.get("x-request-id");
  const raw = await response.text().catch(() => null);
  if (raw === null) {
    await markSpendUnknown(spendId, { httpStatus: response.status, note: `${requestId ?? "no request id"}: body could not be read; worst case kept.` });
    throw modelError("model_no_response", "The model response could not be read. Nothing was retried.");
  }
  if (!response.ok) {
    await failSpend(spendId, { httpStatus: response.status, note: `${requestId ?? "no request id"}: ${raw.slice(0, 1500)}` });
    throw modelError("model_http_error", `The model provider returned HTTP ${response.status}. Nothing was retried.`);
  }

  let parsed: RawResponse;
  try {
    parsed = JSON.parse(raw) as RawResponse;
  } catch {
    await markSpendUnknown(spendId, { httpStatus: response.status, note: "HTTP 200 with a body that is not JSON; worst case kept." });
    throw modelError("model_invalid_output", "The model provider returned an unreadable response.");
  }
  const responseId = typeof parsed.id === "string" ? parsed.id : null;
  const rawUsage = parsed.usage;
  if (!rawUsage || typeof rawUsage.input_tokens !== "number" || typeof rawUsage.output_tokens !== "number") {
    await markSpendUnknown(spendId, { httpStatus: response.status, responseId, note: "Response carried no usable usage block; worst case kept." });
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
    usage, costMicros: cost, httpStatus: response.status, responseId,
    note: [parsed.incomplete_details ? `incomplete: ${JSON.stringify(parsed.incomplete_details)}` : "", unpriced.length ? `unpriced input detail keys: ${unpriced.join(",")}` : ""].filter(Boolean).join("; "),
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

/** Image calls need their own switch on top of live text calls, so a live text session never draws a paid image by accident. */
export const studioImagesLive = () => studioLive() && process.env.KELY_STUDIO_IMAGES_LIVE === "true";

export type ImageCall = { step: string; prompt: string; ownerId: string; postId: string; canned: () => Promise<Buffer> };
export type ImageResult = { bytes: Buffer; canned: boolean; spendId: string | null; costUsd: number; worstCaseUsd: number };

export function imageQuote(prompt = "x".repeat(2000)) {
  return { model: STUDIO_IMAGE_MODEL.model, live: studioImagesLive(), worstCaseUsd: microsToUsd(imageWorstCaseMicros(STUDIO_IMAGE_MODEL.model, inputTokensUpperBound(prompt))) };
}

/** One image, same guard as callModel: worst case reserved first, settled from `usage`, nothing retried. */
export async function callImageModel(call: ImageCall): Promise<ImageResult> {
  const { model, size, quality } = STUDIO_IMAGE_MODEL;
  const body = JSON.stringify({ model, prompt: call.prompt, size, quality, n: 1, output_format: "png", background: "opaque", moderation: "auto" });
  const worst = imageWorstCaseMicros(model, inputTokensUpperBound(body));
  if (!studioImagesLive()) return { bytes: await call.canned(), canned: true, spendId: null, costUsd: 0, worstCaseUsd: microsToUsd(worst) };
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw modelError("model_not_configured", "Live images are on but no OpenAI key is configured.");
  const spendId = await reserveSpend({ ownerId: call.ownerId, postId: call.postId, step: call.step, model, worstCaseMicros: worst });

  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/images/generations", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` }, body, signal: AbortSignal.timeout(600_000) });
  } catch (error) {
    await markSpendUnknown(spendId, { httpStatus: null, note: `No response (${(error as Error).name}); worst case kept because the request may have been billed.` });
    throw modelError("model_no_response", "The image model did not respond. Nothing was retried.");
  }
  const requestId = response.headers.get("x-request-id");
  const raw = await response.text().catch(() => null);
  if (raw === null) {
    await markSpendUnknown(spendId, { httpStatus: response.status, note: `${requestId ?? "no request id"}: body could not be read; worst case kept.` });
    throw modelError("model_no_response", "The image response could not be read. Nothing was retried.");
  }
  if (!response.ok) {
    await failSpend(spendId, { httpStatus: response.status, note: `${requestId ?? "no request id"}: ${raw.slice(0, 1500)}` });
    throw modelError("model_http_error", `The image provider returned HTTP ${response.status}. Nothing was retried.`);
  }
  let parsed: { data?: { b64_json?: unknown }[]; usage?: { input_tokens?: unknown; output_tokens?: unknown; input_tokens_details?: { text_tokens?: unknown; image_tokens?: unknown } } };
  try {
    parsed = JSON.parse(raw);
  } catch {
    await markSpendUnknown(spendId, { httpStatus: response.status, note: "HTTP 200 with a body that is not JSON; worst case kept." });
    throw modelError("model_invalid_output", "The image provider returned an unreadable response.");
  }
  const usage = parsed.usage;
  if (!usage || typeof usage.output_tokens !== "number" || typeof usage.input_tokens !== "number") {
    await markSpendUnknown(spendId, { httpStatus: response.status, note: `${requestId ?? "no request id"}: no usable usage block; worst case kept.` });
    throw modelError("model_invalid_output", "The image response had no usage information.");
  }
  const details = usage.input_tokens_details ?? {};
  const imageInput = count(details.image_tokens);
  const priced: ImageUsage = { text_input_tokens: Math.max(0, count(usage.input_tokens) - imageInput), image_input_tokens: imageInput, output_tokens: count(usage.output_tokens) };
  const cost = imageCostMicros(model, priced);
  await settleSpend(spendId, {
    usage: { input_tokens: count(usage.input_tokens), cached_tokens: 0, cache_write_tokens: 0, output_tokens: priced.output_tokens, reasoning_tokens: 0 },
    costMicros: cost, httpStatus: response.status, responseId: requestId, note: `image ${size} ${quality}`,
  });
  const b64 = parsed.data?.[0]?.b64_json;
  if (typeof b64 !== "string" || !b64) throw modelError("model_invalid_output", "The image response carried no image.");
  return { bytes: Buffer.from(b64, "base64"), canned: false, spendId, costUsd: microsToUsd(cost), worstCaseUsd: microsToUsd(worst) };
}
