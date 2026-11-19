import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { SpikeCase } from "./case";
import { answeredInterview, LANGUAGES, PLATFORMS } from "./case";
import type { CallRecord, Mode } from "./client";
import type { PipelineResult, Question } from "./pipeline";
import { formatUsd } from "./pricing";

export const OUTPUT_ROOT = resolve(process.cwd(), "output/spike/text");
const OLD_EXPORTS = resolve(process.cwd(), "output/playwright");
const OLD_EXPORT_PREFIX: Record<string, string> = { girex: "girex-", "house-of-smile": "house-", "chocolatin-labs": "chocolatin-" };

export type RunMeta = { runId: string; mode: Mode; caseSlug: string; writer: string; startedAt: string; finishedAt: string; error: string | null };

function costTable(calls: CallRecord[]): string[] {
  const lines = ["| Step | Model | Effort | Input | Cached | Cache write | Output | Reasoning | Cost |", "|---|---|---|---|---|---|---|---|---|"];
  for (const call of calls) {
    const u = call.usage;
    const mark = call.estimated ? "~" : "";
    lines.push(`| ${call.step} | ${call.model} | ${call.effort} | ${mark}${u.input_tokens} | ${u.cached_tokens} | ${u.cache_write_tokens} | ${mark}${u.output_tokens} | ${mark}${u.reasoning_tokens} | ${mark}${formatUsd(call.cost_usd)} |`);
  }
  const total = calls.reduce((sum, call) => sum + call.cost_usd, 0);
  const estimated = calls.some((call) => call.estimated);
  lines.push(`| **Total** | | | | | | | | **${estimated ? "~" : ""}${formatUsd(total)}** |`);
  if (estimated) lines.push("", "Figures marked ~ are estimates from prompt length and assumed output sizes; no model was called.");
  return lines;
}

function banner(meta: RunMeta): string[] {
  if (meta.mode === "live") return [];
  return ["> **DRY RUN.** No model was called. Every question, angle, check, draft and critique below is canned placeholder text produced by the script to exercise the pipeline. None of it is AI output and none of it may be shown as such.", ""];
}

function header(spikeCase: SpikeCase, meta: RunMeta, title: string): string[] {
  return [
    `# ${title}: ${spikeCase.brand}${meta.mode === "live" ? "" : " (DRY RUN)"}`,
    "",
    ...banner(meta),
    `- Run: ${meta.runId} (${meta.mode}), ${meta.startedAt} → ${meta.finishedAt}`,
    `- Platform: ${PLATFORMS[spikeCase.platform]}; language: ${LANGUAGES[spikeCase.language]}; job: ${spikeCase.job}`,
    `- Idea: ${spikeCase.idea}`,
    `- Writer model: ${meta.writer}`,
    ...(meta.error ? [`- **Stopped early:** ${meta.error}`] : []),
    "",
  ];
}

export function writeQuestions(dir: string, spikeCase: SpikeCase, meta: RunMeta, questions: Question[], calls: CallRecord[]): void {
  mkdirSync(dir, { recursive: true });
  const interviewStub = questions.map((item) => ({ question: item.question, answer: "" }));
  const md = [
    ...header(spikeCase, meta, "Interview questions"),
    "## Questions",
    "",
    ...questions.flatMap((item, index) => [`${index + 1}. ${item.question}`, `   - purpose: ${item.purpose}; use: ${item.use}`]),
    "",
    "## Paste into the case file's `interview` and fill in `answer`",
    "",
    "```json",
    JSON.stringify(interviewStub, null, 2),
    "```",
    "",
    "## Tokens and cost",
    "",
    ...costTable(calls),
    "",
  ].join("\n");
  writeFileSync(join(dir, "questions.md"), md);
  writeFileSync(join(dir, "questions.json"), `${JSON.stringify({ meta, dry_run: meta.mode !== "live", case: spikeCase.slug, questions, interview_stub: interviewStub, calls }, null, 2)}\n`);
}

export function writeResult(dir: string, spikeCase: SpikeCase, meta: RunMeta, result: PipelineResult | null, calls: CallRecord[]): void {
  mkdirSync(dir, { recursive: true });
  const interview = answeredInterview(spikeCase);
  const md: string[] = [...header(spikeCase, meta, "Text spike")];
  if (result?.warnings.length) md.push("## Warnings", "", ...result.warnings.map((warning) => `- ${warning}`), "");

  md.push("## Interview", "");
  if (interview.length === 0) md.push("No answers in the case file.", "");
  interview.forEach((item, index) => md.push(`**I${index + 1}. ${item.question}**`, "", item.answer, ""));

  if (result) {
    md.push("## Angles", "", "| ID | Hook | Rests on | Specific | Grounded | Duplicate | Kept |", "|---|---|---|---|---|---|---|");
    for (const angle of result.angles) {
      const check = angle.check;
      const cell = (ok: boolean | undefined, reason: string | undefined) => (check ? `${ok ? "pass" : "FAIL"}: ${reason}` : "no check");
      md.push(`| ${angle.id} | ${angle.hook.replace(/\|/g, "/")} | ${angle.ref_id}: "${angle.ref_quote.replace(/\|/g, "/")}" | ${cell(check?.specific, check?.specific_reason)} | ${cell(check?.grounded, check?.grounded_reason)} | ${check ? (check.duplicate ? `FAIL: duplicate of ${check.duplicate_of}. ${check.duplicate_reason}` : `pass: ${check.duplicate_reason}`) : "no check"} | ${angle.kept ? `yes (${angle.keep_note})` : "no"} |`);
    }
    md.push("", "Angle details:", "");
    for (const angle of result.angles) md.push(`- **${angle.id}** ${angle.idea} Takeaway: ${angle.takeaway}${angle.missing ? ` Missing: ${angle.missing}` : ""}`);
    md.push("");

    md.push("## Variants", "");
    result.variants.forEach((variant, index) => {
      md.push(`### Variant ${index + 1}: angle ${variant.angle.id}`, "");
      md.push(`Angle: ${variant.angle.idea}`, `Rests on ${variant.angle.ref_id}: "${variant.angle.ref_quote}"`, "");
      md.push("**Final text**", "", "```text", variant.final_post, "```", "");
      md.push(`Placeholders left: ${variant.final_placeholders.length ? variant.final_placeholders.join(", ") : "none"}`, "");
      md.push(`Voice note: ${variant.draft.voice_note}`, `Material used: ${variant.draft.used_refs.join(", ") || "none listed"}`, "");
      md.push("**Critique spans**", "");
      if (variant.spans.length === 0) md.push("None flagged; the draft stands as written.", "");
      for (const span of variant.spans) md.push(`- ${span.id} [${span.type}/${span.category}] "${span.text}": ${span.reason}${span.closest_ref ? ` (closest: ${span.closest_ref})` : ""}${span.found_in_draft ? "" : " (NOT found verbatim in the draft, ignored)"}`);
      if (variant.spans.length) md.push("");
      if (variant.replacements.length) {
        md.push("**Rewrites**", "");
        for (const item of variant.replacements) md.push(`- ${item.span_id}: "${item.original}" → "${item.replacement}"${item.applied ? "" : " (NOT applied)"}: ${item.note}`);
        md.push("", "<details><summary>Draft before rewrite</summary>", "", "```text", variant.draft.post, "```", "", "</details>", "");
      }
    });
  }

  md.push("## Tokens and cost", "", ...costTable(calls), "");
  writeFileSync(join(dir, "result.md"), md.join("\n"));
  writeFileSync(join(dir, "result.json"), `${JSON.stringify({ meta, dry_run: meta.mode !== "live", case: spikeCase, result, calls, total_cost_usd: calls.reduce((sum, call) => sum + call.cost_usd, 0) }, null, 2)}\n`);
}

export function writeRequests(dir: string, requests: unknown): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "requests.json"), `${JSON.stringify(requests, null, 2)}\n`);
}

const PROVENANCE_MARKER = "\n---\nKely local export";

export function writeBefore(spikeCase: SpikeCase): string {
  const dir = join(OUTPUT_ROOT, spikeCase.slug);
  mkdirSync(dir, { recursive: true });
  const prefix = OLD_EXPORT_PREFIX[spikeCase.slug];
  const lines = [`# Before: ${spikeCase.brand}, old pipeline`, ""];
  const exports = prefix && existsSync(OLD_EXPORTS) ? readdirSync(OLD_EXPORTS).filter((name) => name.startsWith(prefix) && existsSync(join(OLD_EXPORTS, name, "post.txt"))).sort() : [];
  if (exports.length === 0) {
    lines.push("The old pipeline produced no export for this brand in output/playwright/, so there is no before text.");
  } else {
    lines.push("Caption text copied verbatim from the old exports in output/playwright/ (the slide images are next to each post.txt there). Identical captions are shown once.", "");
    const seen = new Map<string, string[]>();
    for (const name of exports) {
      const raw = readFileSync(join(OLD_EXPORTS, name, "post.txt"), "utf8");
      const caption = raw.split(PROVENANCE_MARKER)[0].trim();
      seen.set(caption, [...(seen.get(caption) ?? []), name]);
    }
    for (const [caption, names] of seen) lines.push(`## ${names.map((name) => `output/playwright/${name}`).join(", ")}`, "", "```text", caption, "```", "");
  }
  const path = join(dir, "before.md");
  writeFileSync(path, `${lines.join("\n")}\n`);
  return path;
}
