// USD per 1M tokens, OpenAI Pricing page as read on 2026-11-18
// (research_notes/Kely ресерч качества генерации/openai_platform.md).
// cacheWrite is the 30-minute TTL rate; the spike never requests the 12h TTL.
export const PRICES = {
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
  "gpt-6.1-terra": { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5 },
  "gpt-6.2-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
} as const;

export type Model = keyof typeof PRICES;

export const LONG_CONTEXT_TOKENS = 272_000;

export function isModel(value: string): value is Model {
  return Object.hasOwn(PRICES, value);
}

export type Usage = {
  input_tokens: number;
  cached_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
};

// Reasoning tokens are billed as output and are already included in output_tokens.
export function costUsd(model: Model, usage: Usage): number {
  if (usage.input_tokens > LONG_CONTEXT_TOKENS) throw new Error(`Input of ${usage.input_tokens} tokens is in the long-context price band, which the spike does not price.`);
  const p = PRICES[model];
  const uncached = Math.max(0, usage.input_tokens - usage.cached_tokens - usage.cache_write_tokens);
  return (uncached * p.input + usage.cached_tokens * p.cachedInput + usage.cache_write_tokens * p.cacheWrite + usage.output_tokens * p.output) / 1_000_000;
}

// Upper bound for one call: every input token billed as a cache write, and the
// full max_output_tokens spent (reasoning counts against that cap).
export function worstCaseUsd(model: Model, inputTokensUpperBound: number, maxOutputTokens: number): number {
  const p = PRICES[model];
  return (inputTokensUpperBound * p.cacheWrite + maxOutputTokens * p.output) / 1_000_000;
}

// Deliberately pessimistic: one token per two UTF-8 bytes overcounts English
// (~4 bytes/token) and Cyrillic (~5 bytes/token) alike.
export function inputTokensUpperBound(serializedRequest: string): number {
  return Math.ceil(Buffer.byteLength(serializedRequest, "utf8") / 2);
}

// Rough typical count used for --estimate and dry-run cost lines.
export function typicalTokens(text: string): number {
  let cyrillic = 0;
  for (const ch of text) if (/[Ѐ-ӿ]/.test(ch)) cyrillic++;
  const other = [...text].length - cyrillic;
  return Math.ceil(cyrillic / 2.5 + other / 4);
}

export function formatUsd(value: number): string {
  return `$${value.toFixed(4)}`;
}
