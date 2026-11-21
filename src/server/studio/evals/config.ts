import type { StepConfig } from "../openai";

export const JUDGE_IDS = ["specific", "grounded", "stock", "voice", "hook", "job"] as const;
export type JudgeId = (typeof JUDGE_IDS)[number];

// The writer is gpt-6.1-terra; a judge from the same model would share its blind spots.
export const EVAL_MODELS: Record<JudgeId, StepConfig> = {
  specific: { model: "gpt-6.2-sol", effort: "low", maxOutputTokens: 3_000 },
  grounded: { model: "gpt-6.2-sol", effort: "low", maxOutputTokens: 3_000 },
  stock: { model: "gpt-6.2-sol", effort: "low", maxOutputTokens: 3_000 },
  voice: { model: "gpt-6.2-sol", effort: "low", maxOutputTokens: 3_000 },
  hook: { model: "gpt-6.2-sol", effort: "low", maxOutputTokens: 3_000 },
  job: { model: "gpt-6.2-sol", effort: "low", maxOutputTokens: 3_000 },
};

// Below this many labels in either class a rate is reported but called noise.
export const MIN_LABELS_PER_CLASS = 10;
