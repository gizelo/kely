import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Variant } from "../../../shared/studio";
import { AppError } from "../../errors";
import { studioLive } from "../env";
import { writeVariants } from "../post/pipeline";
import { variantOverlap } from "../post/measure";
import { spendSummary } from "../spend";
import { appendEvent, createBrand, createPost, listVariants, replaceVariants, requireBrand, requirePost, updateBrand, updatePost } from "../store";
import { caseInterview, type EvalCase } from "./cases";
import { JUDGE_IDS, type JudgeId } from "./config";
import { judgeTitle, judgeVersion, runJudges, type JudgeOutcome, type JudgeSubject, type Verdict } from "./judges";
import { EVENT, recordVerdict } from "./records";

export const REPORT_DIR = path.resolve(process.cwd(), "output/studio-evals");
export const BASELINE_DIR = path.resolve(process.cwd(), "src/server/studio/evals/baselines");

const isVerdict = (outcome: JudgeOutcome): outcome is Verdict => "pass" in outcome;

export type JudgedVariant = { caseSlug: string | null; postId: string; variantId: string; position: number; angleId: string; text: string; outcomes: JudgeOutcome[] };

export async function judgeVariants(ownerId: string, postId: string, variants: Variant[], judges: readonly JudgeId[], runId: string, caseSlug: string | null = null): Promise<JudgedVariant[]> {
  const post = await requirePost(ownerId, postId);
  const brand = await requireBrand(ownerId, post.brandId);
  const results: JudgedVariant[] = [];
  for (const variant of variants) {
    const subject: JudgeSubject = { text: variant.text, brand, post, ownerId, postId, brandId: brand.id };
    const outcomes = await runJudges(subject, judges);
    for (const outcome of outcomes) if (isVerdict(outcome)) await recordVerdict({ ownerId, postId, variantId: variant.id, text: variant.text }, outcome, runId);
    results.push({ caseSlug, postId, variantId: variant.id, position: variant.position, angleId: variant.angle.id, text: variant.text, outcomes });
  }
  return results;
}

export async function judgeStoredPost(ownerId: string, postId: string, options: { variantId?: string; judges: readonly JudgeId[] }) {
  const all = await listVariants(ownerId, postId);
  const variants = options.variantId ? all.filter(variant => variant.id === options.variantId) : all;
  if (variants.length === 0) throw new AppError("not_found", options.variantId ? "That variant is not a current variant of this post." : "This post has no current variants to judge.", 404);
  return judgeVariants(ownerId, postId, variants, options.judges, `judge-${randomUUID().slice(0, 8)}`);
}

// ---------- Regression ----------

export type CaseRun = { slug: string; postId: string | null; error: string | null; overlap: ReturnType<typeof variantOverlap> | null; variants: JudgedVariant[] };

async function runCase(ownerId: string, evalCase: EvalCase, runId: string, judges: readonly JudgeId[]): Promise<CaseRun> {
  const canned = !studioLive();
  const created = await createBrand(ownerId, { name: `[eval] ${evalCase.brand.name}`.slice(0, 100), website: evalCase.brand.website, language: evalCase.brand.language, examples: evalCase.brand.examples });
  const brand = await updateBrand(ownerId, created.id, { facts: evalCase.brand.facts, brief: evalCase.brand.brief, status: "ready", canned });
  const draft = await createPost(ownerId, { brandId: brand.id, platform: evalCase.platform, job: evalCase.job, idea: evalCase.idea });
  await appendEvent(ownerId, { postId: draft.id, type: EVENT.caseRun, payload: { case: evalCase.slug, runId, canned } });
  const post = await updatePost(ownerId, draft.id, { ...caseInterview(evalCase), status: "generating" }, ["draft"]);
  try {
    const { angles, variants, canned: cannedOutput } = await writeVariants({ ownerId, post, brand });
    const stored = await replaceVariants(ownerId, post.id, variants);
    await updatePost(ownerId, post.id, { angles, canned: cannedOutput, status: "variants_ready" }, ["generating"]);
    return { slug: evalCase.slug, postId: post.id, error: null, overlap: variantOverlap(stored.map(variant => variant.text)), variants: await judgeVariants(ownerId, post.id, stored, judges, runId, evalCase.slug) };
  } catch (error) {
    const code = error instanceof AppError ? error.code : "step_failed";
    const message = (error instanceof Error ? error.message : "Generation failed.").slice(0, 500) || "Generation failed.";
    await updatePost(ownerId, post.id, { status: "failed", error: { step: "generate", code, message } }, ["generating"]).catch(() => undefined);
    return { slug: evalCase.slug, postId: post.id, error: `${code}: ${message}`, overlap: null, variants: [] };
  }
}

export type JudgeTally = { judged: number; passed: number; rate: number | null; skipped: number; errors: number; version: string };

export type RegressionReport = {
  runId: string;
  startedAt: string;
  finishedAt: string;
  mode: "live" | "canned";
  ownerId: string;
  cases: CaseRun[];
  skippedCases: { slug: string; reason: string }[];
  judges: Record<JudgeId, JudgeTally>;
  ownerSpendDeltaUsd: number;
};

export function tallyJudges(variants: JudgedVariant[], judges: readonly JudgeId[] = JUDGE_IDS): Record<JudgeId, JudgeTally> {
  const tally = Object.fromEntries(JUDGE_IDS.map(judge => [judge, { judged: 0, passed: 0, rate: null, skipped: 0, errors: 0, version: judgeVersion(judge) }])) as Record<JudgeId, JudgeTally>;
  for (const outcome of variants.flatMap(variant => variant.outcomes)) {
    const row = tally[outcome.judge];
    if (isVerdict(outcome)) { row.judged++; if (outcome.pass) row.passed++; }
    else if ("skipped" in outcome) row.skipped++;
    else row.errors++;
  }
  for (const judge of judges) tally[judge].rate = tally[judge].judged ? Number((tally[judge].passed / tally[judge].judged).toFixed(4)) : null;
  return tally;
}

export async function runRegression(ownerId: string, cases: EvalCase[], judges: readonly JudgeId[] = JUDGE_IDS): Promise<RegressionReport> {
  const runId = `regress-${randomUUID().slice(0, 8)}`;
  const startedAt = new Date().toISOString();
  const before = (await spendSummary(ownerId)).ownerUsd;
  const runs: CaseRun[] = [];
  for (const evalCase of cases.filter(item => item.complete)) runs.push(await runCase(ownerId, evalCase, runId, judges));
  const after = (await spendSummary(ownerId)).ownerUsd;
  return {
    runId, startedAt, finishedAt: new Date().toISOString(), mode: studioLive() ? "live" : "canned", ownerId, cases: runs,
    skippedCases: cases.filter(item => !item.complete).map(item => ({ slug: item.slug, reason: item.incomplete ?? "incomplete" })),
    judges: tallyJudges(runs.flatMap(run => run.variants), judges),
    ownerSpendDeltaUsd: Number((after - before).toFixed(6)),
  };
}

// ---------- Baseline ----------

export type Baseline = { runId: string; createdAt: string; mode: "live" | "canned"; cases: string[]; judges: Record<JudgeId, JudgeTally> };

export type Comparison = { judge: JudgeId; baseline: number | null; current: number | null; deltaPoints: number | null; judgeChanged: boolean; n: [number, number] };

export function compareToBaseline(current: Record<JudgeId, JudgeTally>, baseline: Baseline): Comparison[] {
  return JUDGE_IDS.map(judge => {
    const now = current[judge];
    const then = baseline.judges[judge];
    const delta = now.rate !== null && then?.rate != null ? Number(((now.rate - then.rate) * 100).toFixed(1)) : null;
    return { judge, baseline: then?.rate ?? null, current: now.rate, deltaPoints: delta, judgeChanged: Boolean(then && then.version !== now.version), n: [then?.judged ?? 0, now.judged] };
  });
}

const baselinePath = (mode: Baseline["mode"]) => path.join(BASELINE_DIR, `${mode}.json`);

export function readBaseline(mode: Baseline["mode"]): Baseline | null {
  const file = baselinePath(mode);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Baseline) : null;
}

export function saveBaseline(report: RegressionReport): string {
  mkdirSync(BASELINE_DIR, { recursive: true });
  const baseline: Baseline = { runId: report.runId, createdAt: report.finishedAt, mode: report.mode, cases: report.cases.map(run => run.slug), judges: report.judges };
  writeFileSync(baselinePath(report.mode), `${JSON.stringify(baseline, null, 2)}\n`);
  return baselinePath(report.mode);
}

// ---------- Report ----------

const pct = (rate: number | null) => (rate === null ? "—" : `${(rate * 100).toFixed(0)}%`);
const oneLine = (text: string) => text.replace(/\s+/gu, " ").trim();

export function verdictLines(variants: JudgedVariant[]): string[] {
  const lines: string[] = [];
  for (const variant of variants) {
    lines.push(`Variant #${variant.position + 1} (${variant.angleId}, ${variant.variantId})${variant.caseSlug ? ` from case ${variant.caseSlug}` : ""}`);
    for (const outcome of variant.outcomes) {
      if ("skipped" in outcome) lines.push(`  ${outcome.judge.padEnd(9)} skipped: ${outcome.skipped}`);
      else if ("error" in outcome) lines.push(`  ${outcome.judge.padEnd(9)} ERROR ${outcome.error}`);
      else lines.push(`  ${outcome.judge.padEnd(9)} ${outcome.pass ? "pass" : "FAIL"}${outcome.canned ? " (canned)" : ""}  "${oneLine(outcome.evidence)}"${outcome.evidenceFound ? "" : " [quote not found in post]"}  — ${oneLine(outcome.reason)}`);
    }
  }
  return lines;
}

export function regressionMarkdown(report: RegressionReport, comparison: { baseline: Baseline; rows: Comparison[] } | null): string {
  const lines = [
    `# Studio regression ${report.runId}`,
    "",
    `- Mode: **${report.mode}**${report.mode === "canned" ? " — canned output, not a measurement of quality" : ""}`,
    `- Started ${report.startedAt}, finished ${report.finishedAt}`,
    `- Owner spend during the run: $${report.ownerSpendDeltaUsd.toFixed(4)}`,
    `- Cases run: ${report.cases.map(run => run.slug).join(", ") || "none"}`,
    ...report.skippedCases.map(item => `- Not run, incomplete: ${item.slug} — ${item.reason}`),
    "",
    "## Pass rate per judge",
    "",
    "| Judge | Criterion | Passed | Judged | Rate | Skipped | Errors |",
    "|---|---|---|---|---|---|---|",
    ...JUDGE_IDS.map(judge => {
      const row = report.judges[judge];
      return `| ${judge} | ${judgeTitle(judge)} | ${row.passed} | ${row.judged} | ${pct(row.rate)} | ${row.skipped} | ${row.errors} |`;
    }),
    "",
    "## Baseline",
    "",
  ];
  if (!comparison) lines.push(`No ${report.mode} baseline saved yet; run with --save-baseline to make this run the baseline.`);
  else {
    lines.push(`Against ${comparison.baseline.runId} (${comparison.baseline.createdAt}).`, "", "| Judge | Baseline | Now | Δ points | n (then, now) | Note |", "|---|---|---|---|---|---|");
    for (const row of comparison.rows) lines.push(`| ${row.judge} | ${pct(row.baseline)} | ${pct(row.current)} | ${row.deltaPoints ?? "—"} | ${row.n.join(", ")} | ${row.judgeChanged ? "judge prompt or model changed since baseline" : ""} |`);
  }
  lines.push("", "## Failing evidence", "");
  const failures = report.cases.flatMap(run => run.variants.flatMap(variant => variant.outcomes.filter(isVerdict).filter(outcome => !outcome.pass).map(outcome => ({ run, variant, outcome }))));
  if (failures.length === 0) lines.push("No judge failed a variant.");
  for (const { run, variant, outcome } of failures) {
    lines.push(`- **${run.slug}** variant #${variant.position + 1} (${variant.angleId}) · ${outcome.judge}: "${oneLine(outcome.evidence)}"${outcome.evidenceFound ? "" : " *(quote not found in the post)*"} — ${oneLine(outcome.reason)}`);
  }
  lines.push("", "## Cases", "");
  for (const run of report.cases) {
    lines.push(`### ${run.slug}`, "", `Post ${run.postId ?? "—"}${run.error ? ` — generation failed: ${run.error}` : ""}`);
    if (run.overlap) lines.push("", `Variant overlap: trigram Jaccard ${run.overlap.trigramJaccard}, shared trigram share ${run.overlap.sharedTrigramShare}, identical sentences ${run.overlap.sharedSentences}`);
    for (const variant of run.variants) lines.push("", `#### Variant #${variant.position + 1} (${variant.angleId})`, "", "```text", variant.text, "```", "", ...verdictLines([variant]).slice(1).map(line => `- ${line.trim()}`));
    lines.push("");
  }
  return lines.join("\n");
}

export function writeReport(report: RegressionReport, markdown: string): { markdown: string; json: string } {
  mkdirSync(REPORT_DIR, { recursive: true });
  const stamp = report.finishedAt.replace(/[:.]/gu, "-").slice(0, 19);
  const base = path.join(REPORT_DIR, `${stamp}-${report.mode}-${report.runId}`);
  writeFileSync(`${base}.md`, markdown);
  writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
  return { markdown: `${base}.md`, json: `${base}.json` };
}
