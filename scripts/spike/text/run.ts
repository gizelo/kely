import { join } from "node:path";
import { answeredInterview, loadCase } from "./case";
import type { CallRecord, Mode } from "./client";
import { StepCaller, StopRun } from "./client";
import type { PipelineResult, Question } from "./pipeline";
import { DEFAULT_WRITER, interviewForEstimate, runPipeline, runQuestions, WRITER_CHOICES } from "./pipeline";
import type { Model } from "./pricing";
import { formatUsd, isModel } from "./pricing";
import type { RunMeta } from "./report";
import { OUTPUT_ROOT, writeBefore, writeQuestions, writeRequests, writeResult } from "./report";
import { SpendLedger, SpendRefused } from "./spend";

const USAGE = `Usage: node --import tsx scripts/spike/text/run.ts <case> [--dry-run | --live | --estimate] [--questions] [--writer gpt-6.1-terra|gpt-6.2-sol] [--allow-empty-interview] [--quiet]

  <case>                   file stem in scripts/spike/cases/ (girex, house-of-smile, chocolatin-labs, kely) or a path to a .json case
  --dry-run                default. Canned responses, prints every prompt and schema, no network.
  --live                   real OpenAI calls; needs OPENAI_API_KEY; spend-guarded by .local/spike-spend.json and KELY_SPEND_CAP_USD (default 7)
  --estimate               expected and worst-case cost of a live run, no calls, no files
  --questions              only step 1: interview questions
  --writer <model>         writer for drafts and span rewrite (default ${DEFAULT_WRITER})
  --allow-empty-interview  let --live run the full pipeline with no interview answers
  --quiet                  do not print prompts in dry-run`;

type Args = { caseName: string; mode: Mode; questions: boolean; writer: Model; allowEmptyInterview: boolean; quiet: boolean };

function parseArgs(argv: string[]): Args {
  let caseName = "";
  const modes = new Set<Mode>();
  let questions = false;
  let writer: Model = DEFAULT_WRITER;
  let allowEmptyInterview = false;
  let quiet = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") modes.add("dry-run");
    else if (arg === "--live") modes.add("live");
    else if (arg === "--estimate") modes.add("estimate");
    else if (arg === "--questions") questions = true;
    else if (arg === "--allow-empty-interview") allowEmptyInterview = true;
    else if (arg === "--quiet") quiet = true;
    else if (arg === "--writer") {
      const value = argv[++i] ?? "";
      if (!isModel(value) || !WRITER_CHOICES.includes(value)) throw new Error(`--writer must be one of ${WRITER_CHOICES.join(", ")}`);
      writer = value;
    } else if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else if (arg.startsWith("--")) throw new Error(`Unknown flag ${arg}\n\n${USAGE}`);
    else if (!caseName) caseName = arg;
    else throw new Error(`Unexpected argument ${arg}\n\n${USAGE}`);
  }
  if (!caseName) throw new Error(USAGE);
  if (modes.size > 1) throw new Error("Choose one of --dry-run, --live, --estimate.");
  return { caseName, mode: [...modes][0] ?? "dry-run", questions, writer, allowEmptyInterview, quiet };
}

function timestamp(date: Date): string {
  return date.toISOString().replace(/:/g, "-").replace(".", "-");
}

function summarize(calls: CallRecord[], mode: Mode): void {
  const total = calls.reduce((sum, call) => sum + call.cost_usd, 0);
  const worst = calls.reduce((sum, call) => sum + call.worst_case_usd, 0);
  console.log(`\n${mode === "live" ? "Total for this run" : "Estimated total for a live run"}: ${mode === "live" ? "" : "~"}${formatUsd(total)} across ${calls.length} calls (worst case ${formatUsd(worst)}).`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const spikeCase = loadCase(args.caseName);
  const apiKey = process.env.OPENAI_API_KEY?.trim() || null;
  const startedAt = new Date();
  const runId = `${spikeCase.slug}-${timestamp(startedAt)}`;

  if (args.mode === "live") {
    if (!apiKey) throw new Error("--live needs OPENAI_API_KEY in the environment (launch with --env-file=.env.local).");
    if (!args.questions && answeredInterview(spikeCase).length === 0 && !args.allowEmptyInterview) {
      throw new Error(`Case ${spikeCase.slug} has no interview answers. Run --questions first and fill in the case file, or pass --allow-empty-interview to spend on a facts-only run.`);
    }
  }
  if (args.mode === "dry-run") console.log("DRY RUN: canned responses, no network calls. Output is marked DRY RUN.");

  let estimateNote = "";
  if (args.mode === "estimate" && !args.questions && answeredInterview(spikeCase).length === 0) {
    spikeCase.interview = interviewForEstimate();
    estimateNote = " (interview is empty, so 4 answers of ~480 characters are assumed)";
  }

  const ledger = args.mode === "live" ? new SpendLedger() : null;
  if (ledger) console.log(`Spend ledger ${ledger.path}: ${formatUsd(ledger.totalUsd())} spent of cap ${formatUsd(ledger.capUsd)}.`);

  const caller = new StepCaller(args.mode, {
    runId,
    caseSlug: spikeCase.slug,
    ledger,
    apiKey: args.mode === "live" ? apiKey : null,
    log: (line) => console.log(line),
    printPrompts: args.mode === "dry-run" && !args.quiet,
    sharedPrinted: { value: false },
  });

  let questions: Question[] | null = null;
  let result: PipelineResult | null = null;
  let error: string | null = null;
  try {
    if (args.questions) questions = await runQuestions(caller, spikeCase, args.writer);
    else result = await runPipeline(caller, spikeCase, args.writer);
  } catch (caught) {
    if (!(caught instanceof StopRun || caught instanceof SpendRefused)) throw caught;
    error = caught.message;
    console.error(`\nSTOPPED: ${caught.message}`);
  }

  if (args.mode === "estimate") {
    console.log(`\nEstimate for ${spikeCase.slug}${args.questions ? " --questions" : ""}, writer ${args.writer}${estimateNote}.`);
    summarize(caller.calls, args.mode);
    return;
  }

  const meta: RunMeta = { runId, mode: args.mode, caseSlug: spikeCase.slug, writer: args.writer, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), error };
  const dir = join(OUTPUT_ROOT, spikeCase.slug, `${timestamp(startedAt)}${args.questions ? "-questions" : ""}${args.mode === "live" ? "" : "-dry-run"}`);
  if (args.questions) {
    if (questions) writeQuestions(dir, spikeCase, meta, questions, caller.calls);
  } else {
    writeResult(dir, spikeCase, meta, result, caller.calls);
  }
  writeRequests(dir, caller.requests);
  const before = writeBefore(spikeCase);
  summarize(caller.calls, args.mode);
  if (ledger) console.log(`Ledger total now ${formatUsd(ledger.totalUsd())} of cap ${formatUsd(ledger.capUsd)}.`);
  console.log(`Output: ${dir}\nBefore: ${before}`);
  if (error) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
