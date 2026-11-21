// Measurement CLI for studio: binary judges, regression set, product metrics, human labels, calibration.
// Canned unless KELY_STUDIO_LIVE=true. Always runs against the local kely_revival database unless KELY_EVALS_DATABASE_URL says otherwise.

process.env.KELY_DATABASE_URL = process.env.KELY_EVALS_DATABASE_URL ?? "postgresql://kely:kely_local_only@127.0.0.1:55432/kely_revival";
process.env.KELY_RUNTIME = "local";
process.env.KELY_PROVIDER_MODE = "fixture";
process.env.KELY_LIVE_ENABLED = "false";

const USAGE = `Usage: node --import tsx scripts/studio-evals.ts <command> [options]

  cases                                   list the case set and which cases can run
  judge <postId> [--variant <id>] [--only <judges>] [--estimate] [--confirm-spend]
                                          judge the post's current variants (or one) with every judge
  regress --owner <userId> [--case <slug>] [--save-baseline] [--estimate] [--confirm-spend]
                                          run the text pipeline on each complete case, judge every variant, write a dated report
  metrics [--owner <userId>] [--include-canned] [--json]
                                          product metrics from the studio_* tables
  label <variantId> --yes|--no --note "<one-line critique>"
                                          record "I would publish this after under two minutes of editing"
  label --next [--owner <userId>]         print a random unlabelled live variant, blind
  calibrate [--owner <userId>]            true-positive and true-negative rate of each judge against the labels

Judges: specific, grounded, stock, voice, hook, job.
Live model calls need KELY_STUDIO_LIVE=true; a live judge or regress run prints its worst-case cost and stops unless --confirm-spend is given.`;

type Flags = { positional: string[]; values: Map<string, string>; switches: Set<string> };

const VALUE_FLAGS = new Set(["--variant", "--only", "--owner", "--case", "--note"]);

function parse(argv: string[]): Flags {
  const flags: Flags = { positional: [], values: new Map(), switches: new Set() };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[++index];
      if (value === undefined) throw new Error(`${arg} needs a value.`);
      flags.values.set(arg, value);
    } else if (arg.startsWith("--")) flags.switches.add(arg);
    else flags.positional.push(arg);
  }
  return flags;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parse(rest);
  if (!command || command === "help" || flags.switches.has("--help")) { console.log(USAGE); return; }

  const { pool } = await import("../src/server/db");
  const { studioLive } = await import("../src/server/studio/env");
  const { spendSummary } = await import("../src/server/studio/spend");
  const { requireBrand, requirePost } = await import("../src/server/studio/store");
  const { caseBrand, caseInterview, loadCases } = await import("../src/server/studio/evals/cases");
  const { JUDGE_IDS } = await import("../src/server/studio/evals/config");
  const { costTable, judgeCost, regressionCost, totalUsd } = await import("../src/server/studio/evals/estimate");
  const { judgeVersion } = await import("../src/server/studio/evals/judges");
  const { calibrate, calibrationText } = await import("../src/server/studio/evals/calibrate");
  const { loadMetrics, metricsText } = await import("../src/server/studio/evals/metrics");
  const { findPostOwner, findVariant, loadLabels, loadVerdicts, nextUnlabelled, recordLabel } = await import("../src/server/studio/evals/records");
  const runner = await import("../src/server/studio/evals/runner");
  type JudgeId = (typeof JUDGE_IDS)[number];

  const live = studioLive();
  const mode = live ? "LIVE (spends money, capped by the studio spend guard)" : "canned (no model calls, $0)";
  const owner = flags.values.get("--owner") ?? null;

  const judges = (): JudgeId[] => {
    const only = flags.values.get("--only");
    if (!only) return [...JUDGE_IDS];
    const picked = only.split(",").map(item => item.trim());
    const unknown = picked.filter(item => !(JUDGE_IDS as readonly string[]).includes(item));
    if (unknown.length) throw new Error(`Unknown judge(s): ${unknown.join(", ")}. Known: ${JUDGE_IDS.join(", ")}.`);
    return picked as JudgeId[];
  };

  // Returns true when the caller should go on and spend.
  async function gate(lines: Parameters<typeof totalUsd>[0]): Promise<boolean> {
    const spend = await spendSummary(owner ?? "");
    console.log(`Mode: ${mode}`);
    console.log(`Worst-case cost if every call is live:\n${costTable(lines)}`);
    console.log(`Studio spend so far: $${spend.committedUsd.toFixed(4)} settled, $${spend.pendingUsd.toFixed(4)} in flight, cap $${spend.capUsd.toFixed(2)}, headroom $${spend.remainingUsd.toFixed(4)}.`);
    if (flags.switches.has("--estimate")) { console.log("Estimate only: nothing was called."); return false; }
    if (live && !flags.switches.has("--confirm-spend")) { console.log("Live run not started: add --confirm-spend to spend up to the worst case above."); return false; }
    return true;
  }

  try {
    switch (command) {
      case "cases": {
        for (const item of loadCases()) {
          console.log(`${item.slug.padEnd(16)} ${item.complete ? "complete  " : "INCOMPLETE"} ${item.brand.language} ${item.platform} ${item.job.padEnd(9)} facts ${String(item.brand.facts.length).padEnd(3)} examples ${item.brand.examples.length} answers ${item.interview.filter(entry => entry.answer.trim()).length}${item.incomplete ? `  — ${item.incomplete}` : ""}`);
        }
        break;
      }

      case "judge": {
        const postId = flags.positional[0];
        if (!postId) throw new Error("judge needs a post id.");
        const ownerId = await findPostOwner(postId);
        if (!ownerId) throw new Error("No post with that id.");
        const post = await requirePost(ownerId, postId);
        const brand = await requireBrand(ownerId, post.brandId);
        const { listVariants } = await import("../src/server/studio/store");
        const variantId = flags.values.get("--variant");
        const variants = (await listVariants(ownerId, postId)).filter(variant => !variantId || variant.id === variantId);
        if (variants.length === 0) throw new Error(variantId ? "That variant is not a current variant of this post." : "This post has no current variants.");
        const lines = variants.flatMap(variant => judgeCost({ text: variant.text, brand, post, ownerId, postId, brandId: brand.id }, judges()));
        if (!(await gate(lines))) break;
        const results = await runner.judgeStoredPost(ownerId, postId, { variantId, judges: judges() });
        console.log(runner.verdictLines(results).join("\n"));
        const cost = results.flatMap(result => result.outcomes).reduce((sum, outcome) => sum + ("costUsd" in outcome ? outcome.costUsd : 0), 0);
        console.log(`Actual cost of these judge calls (settled from usage): $${cost.toFixed(6)}. Verdicts stored as eval_judged events on post ${postId}.`);
        break;
      }

      case "regress": {
        const slug = flags.values.get("--case");
        const cases = loadCases().filter(item => !slug || item.slug === slug);
        if (cases.length === 0) throw new Error(`No case named ${slug}.`);
        const runnable = cases.filter(item => item.complete);
        for (const item of cases.filter(entry => !entry.complete)) console.log(`Skipping ${item.slug}: ${item.incomplete}`);
        const lines = runnable.flatMap(item => regressionCost(caseBrand(item), { platform: item.platform, job: item.job, idea: item.idea, ...caseInterview(item) }));
        if (!(await gate(lines))) break;
        if (!owner) throw new Error("regress needs --owner <userId>: the eval brands and posts are stored under that account.");
        const report = await runner.runRegression(owner, cases, judges());
        const baseline = runner.readBaseline(report.mode);
        const comparison = baseline ? { baseline, rows: runner.compareToBaseline(report.judges, baseline) } : null;
        const files = runner.writeReport(report, runner.regressionMarkdown(report, comparison));
        for (const judge of JUDGE_IDS) {
          const row = report.judges[judge];
          const delta = comparison?.rows.find(item => item.judge === judge)?.deltaPoints;
          console.log(`${judge.padEnd(9)} ${row.passed}/${row.judged} passed${row.skipped ? `, ${row.skipped} skipped` : ""}${row.errors ? `, ${row.errors} errors` : ""}${delta !== undefined && delta !== null ? `, ${delta >= 0 ? "+" : ""}${delta} points vs baseline` : ""}`);
        }
        for (const run of report.cases) if (run.error) console.log(`Case ${run.slug} failed: ${run.error}`);
        console.log(`Owner spend during the run: $${report.ownerSpendDeltaUsd.toFixed(4)}.`);
        console.log(`Report: ${files.markdown}`);
        if (flags.switches.has("--save-baseline")) console.log(`Baseline saved: ${runner.saveBaseline(report)}`);
        break;
      }

      case "metrics": {
        const metrics = await loadMetrics({ ownerId: owner, includeCanned: flags.switches.has("--include-canned") });
        console.log(flags.switches.has("--json") ? JSON.stringify(metrics, null, 2) : metricsText(metrics));
        if (!flags.switches.has("--include-canned")) console.log("(Canned posts left out; add --include-canned to count them. Regression posts are always left out.)");
        break;
      }

      case "label": {
        if (flags.switches.has("--next")) {
          const next = await nextUnlabelled(owner);
          if (!next) { console.log("Every live variant is labelled."); break; }
          console.log(`Variant ${next.id}\n\n${next.text}\n\nLabel it with:\n  label ${next.id} --yes --note "..."\n  label ${next.id} --no --note "..."`);
          break;
        }
        const variantId = flags.positional[0];
        const yes = flags.switches.has("--yes");
        const no = flags.switches.has("--no");
        const note = flags.values.get("--note")?.trim() ?? "";
        if (!variantId || yes === no) throw new Error('label needs a variant id and exactly one of --yes or --no.');
        if (!note || note.includes("\n") || note.length > 300) throw new Error("--note needs a one-line critique of at most 300 characters.");
        const variant = await findVariant(variantId);
        if (!variant) throw new Error("No variant with that id.");
        if (variant.canned) console.log("Warning: this variant is canned output; the label is stored but calibration ignores it.");
        await recordLabel({ ownerId: variant.owner_id, postId: variant.post_id, variantId: variant.id, text: variant.text, canned: variant.canned }, yes, note);
        console.log(`Label stored: ${yes ? "publishable" : "not publishable"} — ${note}`);
        break;
      }

      case "calibrate": {
        const result = calibrate((await loadLabels(owner)).map(item => item.payload), (await loadVerdicts(owner)).map(item => item.payload), judgeVersion);
        console.log(calibrationText(result));
        break;
      }

      default:
        console.log(USAGE);
        process.exitCode = 2;
    }
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
