import type { Brand, Post } from "../../../shared/studio";
import { STUDIO_MODELS, type StepConfig } from "../openai";
import { inputTokensUpperBound, microsToUsd, worstCaseMicros } from "../pricing";
import { sharedContext } from "../post/material";
import { JUDGE_IDS, type JudgeId } from "./config";
import { judgeRequest, skipReason, type JudgeSubject } from "./judges";

export type CostLine = { step: string; model: string; calls: number; worstUsd: number };

// Room for step prompts, a 10,000-character draft and its spans on top of the shared context.
const PIPELINE_PROMPT_ALLOWANCE_BYTES = 40_000;
// The longest post the pipeline stores, in a two-byte script so the bound holds for every language.
const LONGEST_POST = "ü".repeat(10_000);

const usd = (micros: number) => Number(microsToUsd(micros).toFixed(4));

export function judgeCost(subject: JudgeSubject, judges: readonly JudgeId[] = JUDGE_IDS): CostLine[] {
  return judges.filter(judge => !skipReason(judge, subject)).map(judge => {
    const request = judgeRequest(judge, subject);
    return { step: `eval ${judge}`, model: request.model, calls: 1, worstUsd: usd(worstCaseMicros(request.model, inputTokensUpperBound(JSON.stringify(request)), request.max_output_tokens)) };
  });
}

/** Every call one generation can make for a post whose interview is already answered: questions are not asked again. */
export function pipelineCost(brand: Brand, post: Pick<Post, "platform" | "job" | "idea" | "questions" | "answers">): CostLine[] {
  const bytes = Buffer.byteLength(sharedContext({ brand, post, withInterview: true }), "utf8") + PIPELINE_PROMPT_ALLOWANCE_BYTES;
  const line = (step: string, config: StepConfig, calls: number): CostLine => ({
    step, model: config.model, calls, worstUsd: usd(calls * worstCaseMicros(config.model, Math.ceil(bytes / 2), config.maxOutputTokens)),
  });
  return [
    line("write", STUDIO_MODELS.compose, 1),
    line("critique", STUDIO_MODELS.critique, 1),
    // The second pass runs only when a claim is still open or a fix breaks the brand's style again.
    line("rewrite", STUDIO_MODELS.fix, 2),
  ];
}

export function regressionCost(brand: Brand, post: Pick<Post, "platform" | "job" | "idea" | "questions" | "answers">): CostLine[] {
  const subject: JudgeSubject = { text: LONGEST_POST, brand, post, ownerId: null, postId: null, brandId: null };
  return [...pipelineCost(brand, post), ...judgeCost(subject)];
}

export const totalUsd = (lines: CostLine[]) => Number(lines.reduce((sum, line) => sum + line.worstUsd, 0).toFixed(4));

export function costTable(lines: CostLine[]): string {
  const merged = new Map<string, CostLine>();
  for (const line of lines) {
    const key = `${line.step}|${line.model}`;
    const seen = merged.get(key);
    merged.set(key, seen ? { ...seen, calls: seen.calls + line.calls, worstUsd: Number((seen.worstUsd + line.worstUsd).toFixed(4)) } : line);
  }
  const rows = [...merged.values()].map(line => `  ${line.step.padEnd(16)} ${line.model.padEnd(14)} ×${String(line.calls).padEnd(3)} $${line.worstUsd.toFixed(4)}`);
  return [...rows, `  ${"worst case".padEnd(36)}$${totalUsd(lines).toFixed(4)}`].join("\n");
}
