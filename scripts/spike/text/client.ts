import type { Model, Usage } from "./pricing";
import { costUsd, formatUsd, inputTokensUpperBound, typicalTokens, worstCaseUsd } from "./pricing";
import type { JsonSchema, Prompt } from "./prompts";
import type { LedgerEntry } from "./spend";
import { SpendLedger } from "./spend";

export type Mode = "dry-run" | "live" | "estimate";
export type Effort = "low" | "medium" | "high";

export type StepConfig = { model: Model; effort: Effort; maxOutputTokens: number; typicalOutputTokens: number };

export type CallRecord = {
  step: string;
  model: Model;
  effort: Effort;
  usage: Usage;
  cost_usd: number;
  worst_case_usd: number;
  estimated: boolean;
  response_id: string | null;
};

export class StopRun extends Error {}

export type ResponsesRequest = {
  model: Model;
  input: { role: "developer" | "user"; content: string }[];
  reasoning: { effort: Effort };
  text: { format: { type: "json_schema"; name: string; schema: JsonSchema; strict: true } };
  max_output_tokens: number;
  store: false;
  prompt_cache_key: string;
};

export function buildRequest(shared: string, prompt: Prompt, config: StepConfig, cacheKey: string): ResponsesRequest {
  return {
    model: config.model,
    input: [
      { role: "developer", content: shared },
      { role: "developer", content: prompt.developer },
      { role: "user", content: prompt.user },
    ],
    reasoning: { effort: config.effort },
    text: { format: { type: "json_schema", name: prompt.schemaName, schema: prompt.schema, strict: true } },
    max_output_tokens: config.maxOutputTokens,
    store: false,
    prompt_cache_key: cacheKey,
  };
}

export function validateAgainstSchema(value: unknown, schema: JsonSchema, path = "$"): string[] {
  const type = schema.type as string;
  const errors: string[] = [];
  if (type === "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return [`${path}: expected object`];
    const properties = schema.properties as Record<string, JsonSchema>;
    const record = value as Record<string, unknown>;
    for (const key of schema.required as string[]) if (!(key in record)) errors.push(`${path}.${key}: missing`);
    for (const key of Object.keys(record)) {
      if (!(key in properties)) errors.push(`${path}.${key}: not allowed`);
      else errors.push(...validateAgainstSchema(record[key], properties[key], `${path}.${key}`));
    }
  } else if (type === "array") {
    if (!Array.isArray(value)) return [`${path}: expected array`];
    if (typeof schema.minItems === "number" && value.length < schema.minItems) errors.push(`${path}: fewer than ${schema.minItems} items`);
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) errors.push(`${path}: more than ${schema.maxItems} items`);
    value.forEach((item, index) => errors.push(...validateAgainstSchema(item, schema.items as JsonSchema, `${path}[${index}]`)));
  } else if (type === "string") {
    if (typeof value !== "string") return [`${path}: expected string`];
    if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(`${path}: "${value}" not in enum`);
  } else if (type === "boolean") {
    if (typeof value !== "boolean") errors.push(`${path}: expected boolean`);
  } else if (type === "integer") {
    if (!Number.isInteger(value)) errors.push(`${path}: expected integer`);
  }
  return errors;
}

type CallContext = { runId: string; caseSlug: string; ledger: SpendLedger | null; apiKey: string | null; log: (line: string) => void; printPrompts: boolean; sharedPrinted: { value: boolean } };

export class StepCaller {
  readonly calls: CallRecord[] = [];
  readonly requests: { step: string; body: ResponsesRequest }[] = [];
  private stopped: string | null = null;
  private printedDevelopers = new Set<string>();

  constructor(readonly mode: Mode, private readonly context: CallContext) {
    if (mode === "live" && (!context.apiKey || !context.ledger)) throw new Error("Live mode needs OPENAI_API_KEY and a spend ledger.");
  }

  async call<T>(shared: string, prompt: Prompt, config: StepConfig, canned: () => T): Promise<T> {
    const body = buildRequest(shared, prompt, config, `kely-spike-${this.context.caseSlug}`);
    this.requests.push({ step: prompt.step, body });
    const serialized = JSON.stringify(body);
    const worst = worstCaseUsd(config.model, inputTokensUpperBound(serialized), config.maxOutputTokens);
    if (this.context.printPrompts) this.printRequest(prompt, body);
    if (this.mode !== "live") return this.fake(prompt, config, body, worst, canned);
    // Parallel variants share this caller: after one live failure no further call starts.
    if (this.stopped) throw new StopRun(`${prompt.step}: not sent because an earlier call stopped the run (${this.stopped}).`);
    try {
      return await this.live<T>(prompt, config, serialized, worst);
    } catch (error) {
      this.stopped ??= prompt.step;
      throw error;
    }
  }

  private printRequest(prompt: Prompt, body: ResponsesRequest): void {
    const log = this.context.log;
    log(`\n======== REQUEST ${prompt.step} → ${body.model} (effort ${body.reasoning.effort}, max_output_tokens ${body.max_output_tokens}) ========`);
    if (!this.context.sharedPrinted.value) {
      log("---- developer[0]: shared material (identical in every request of this case) ----");
      log(body.input[0].content);
      this.context.sharedPrinted.value = true;
    } else {
      log("---- developer[0]: shared material (printed above) ----");
    }
    if (this.printedDevelopers.has(body.input[1].content)) {
      log("---- developer[1]: same as printed above ----");
    } else {
      log("---- developer[1] ----");
      log(body.input[1].content);
      this.printedDevelopers.add(body.input[1].content);
    }
    log("---- user ----");
    log(body.input[2].content);
    log(`---- schema ${body.text.format.name} ----`);
    log(JSON.stringify(body.text.format.schema, null, 2));
  }

  private fake<T>(prompt: Prompt, config: StepConfig, body: ResponsesRequest, worst: number, canned: () => T): T {
    const output = canned();
    const errors = validateAgainstSchema(output, prompt.schema);
    if (errors.length > 0) throw new Error(`Canned output for ${prompt.step} does not match its schema: ${errors.join("; ")}`);
    const inputText = body.input.map((message) => message.content).join("\n") + JSON.stringify(body.text.format.schema);
    const visible = typicalTokens(JSON.stringify(output));
    const usage: Usage = {
      input_tokens: typicalTokens(inputText),
      cached_tokens: 0,
      cache_write_tokens: 0,
      output_tokens: Math.max(visible, config.typicalOutputTokens),
      reasoning_tokens: Math.max(0, config.typicalOutputTokens - visible),
    };
    const record: CallRecord = { step: prompt.step, model: config.model, effort: config.effort, usage, cost_usd: costUsd(config.model, usage), worst_case_usd: worst, estimated: true, response_id: null };
    this.calls.push(record);
    this.context.log(`[cost est.] ${prompt.step.padEnd(14)} ${config.model.padEnd(14)} in ~${usage.input_tokens} out ~${usage.output_tokens} (reasoning ~${usage.reasoning_tokens}) → ~${formatUsd(record.cost_usd)} (worst ${formatUsd(worst)})`);
    return output;
  }

  private async live<T>(prompt: Prompt, config: StepConfig, serialized: string, worst: number): Promise<T> {
    const ledger = this.context.ledger!;
    const reservation = ledger.reserve(worst, `${prompt.step} on ${config.model}`);
    const entry = (fields: Partial<LedgerEntry>): LedgerEntry => ({
      time: new Date().toISOString(), run: this.context.runId, case: this.context.caseSlug, step: prompt.step, model: config.model,
      status: "completed", http_status: null, response_id: null, usage: null, cost_usd: 0, cost_uncertain: false, note: "", ...fields,
    });

    let response: Response;
    try {
      response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.context.apiKey}` },
        body: serialized,
        signal: AbortSignal.timeout(600_000),
      });
    } catch (error) {
      ledger.settle(reservation, entry({ status: "network_error", cost_usd: worst, cost_uncertain: true, note: `No response (${(error as Error).name}); worst case booked because the request may have been billed.` }));
      throw new StopRun(`${prompt.step}: no response from OpenAI (${(error as Error).message}). Worst case ${formatUsd(worst)} booked to the ledger. Not retried.`);
    }

    const raw = await response.text();
    if (!response.ok) {
      const requestId = response.headers.get("x-request-id");
      ledger.settle(reservation, entry({ status: "http_error", http_status: response.status, note: `${requestId ?? "no request id"}: ${raw.slice(0, 1500)}` }));
      throw new StopRun(`${prompt.step}: HTTP ${response.status} from OpenAI (request ${requestId ?? "?"}): ${raw.slice(0, 1500)}\nRecorded in the ledger at $0. Not retried.`);
    }

    let parsed: Record<string, any>;
    try {
      parsed = JSON.parse(raw);
    } catch {
      ledger.settle(reservation, entry({ status: "network_error", http_status: response.status, cost_usd: worst, cost_uncertain: true, note: "HTTP 200 with a body that is not JSON; worst case booked." }));
      throw new StopRun(`${prompt.step}: HTTP 200 but the body was not JSON. Worst case booked.`);
    }

    const rawUsage = parsed.usage as Record<string, any> | undefined;
    if (!rawUsage || typeof rawUsage.input_tokens !== "number" || typeof rawUsage.output_tokens !== "number") {
      ledger.settle(reservation, entry({ http_status: response.status, response_id: parsed.id ?? null, cost_usd: worst, cost_uncertain: true, status: "incomplete", note: "Response carried no usable usage block; worst case booked." }));
      throw new StopRun(`${prompt.step}: response had no usage block. Worst case ${formatUsd(worst)} booked.`);
    }
    const usage: Usage = {
      input_tokens: rawUsage.input_tokens,
      cached_tokens: rawUsage.input_tokens_details?.cached_tokens ?? 0,
      cache_write_tokens: rawUsage.input_tokens_details?.cache_write_tokens ?? 0,
      output_tokens: rawUsage.output_tokens,
      reasoning_tokens: rawUsage.output_tokens_details?.reasoning_tokens ?? 0,
    };
    const cost = costUsd(config.model, usage);
    const messageParts = ((parsed.output ?? []) as any[]).filter((item) => item?.type === "message").flatMap((item) => item.content ?? []);
    const refusal = messageParts.find((part) => part?.type === "refusal");
    const outputText = messageParts.find((part) => part?.type === "output_text")?.text;
    const status: LedgerEntry["status"] = refusal ? "refused" : parsed.status === "completed" ? "completed" : "incomplete";
    const unknownUsageKeys = Object.keys(rawUsage.input_tokens_details ?? {}).filter((key) => !["cached_tokens", "cache_write_tokens"].includes(key));
    ledger.settle(reservation, entry({
      status, http_status: response.status, response_id: parsed.id ?? null, usage, cost_usd: cost,
      note: [parsed.incomplete_details ? `incomplete: ${JSON.stringify(parsed.incomplete_details)}` : "", unknownUsageKeys.length ? `unpriced input detail keys: ${unknownUsageKeys.join(",")}` : ""].filter(Boolean).join("; "),
    }));
    const record: CallRecord = { step: prompt.step, model: config.model, effort: config.effort, usage, cost_usd: cost, worst_case_usd: worst, estimated: false, response_id: parsed.id ?? null };
    this.calls.push(record);
    this.context.log(`[cost] ${prompt.step.padEnd(14)} ${config.model.padEnd(14)} in ${usage.input_tokens} (cached ${usage.cached_tokens}, write ${usage.cache_write_tokens}) out ${usage.output_tokens} (reasoning ${usage.reasoning_tokens}) → ${formatUsd(cost)} | ledger total ${formatUsd(ledger.totalUsd())}`);

    if (refusal) throw new StopRun(`${prompt.step}: the model refused: ${String(refusal.refusal).slice(0, 500)}`);
    if (status !== "completed" || typeof outputText !== "string") throw new StopRun(`${prompt.step}: response status ${parsed.status} (${JSON.stringify(parsed.incomplete_details ?? null)}); no usable output. Raise max_output_tokens for this step only after checking reasoning_tokens.`);
    let output: unknown;
    try {
      output = JSON.parse(outputText);
    } catch {
      throw new StopRun(`${prompt.step}: output_text is not JSON: ${outputText.slice(0, 300)}`);
    }
    const errors = validateAgainstSchema(output, prompt.schema);
    if (errors.length > 0) throw new StopRun(`${prompt.step}: output does not match the schema: ${errors.slice(0, 5).join("; ")}`);
    return output as T;
  }
}
