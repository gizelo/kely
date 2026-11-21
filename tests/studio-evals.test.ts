import assert from "node:assert/strict";
import test from "node:test";
import { calibrate, wilson } from "../src/server/studio/evals/calibrate";
import { loadCases } from "../src/server/studio/evals/cases";
import type { JudgeId } from "../src/server/studio/evals/config";
import { evidenceInText } from "../src/server/studio/evals/judges";
import { summarise, type MetricsPost } from "../src/server/studio/evals/metrics";
import type { JudgedPayload, LabelPayload } from "../src/server/studio/evals/records";
import { compareToBaseline, tallyJudges, type Baseline } from "../src/server/studio/evals/runner";

const v = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const label = (n: number, publishable: boolean, extra: Partial<LabelPayload> = {}): LabelPayload => ({ variantId: v(n), textHash: "h", publishable, critique: "c", cannedVariant: false, ...extra });
const verdict = (n: number, judge: JudgeId, pass: boolean, extra: Partial<JudgedPayload> = {}): JudgedPayload => ({
  variantId: v(n), textHash: "h", judge, version: "v1", model: "m", pass, evidence: "", evidenceFound: true, reason: "", canned: false, costUsd: 0, runId: "r", ...extra,
});

test("Wilson interval matches the textbook value and is empty without data", () => {
  assert.deepEqual(wilson(5, 10), { hits: 5, of: 10, rate: 0.5, low: 0.2366, high: 0.7634 });
  assert.equal(wilson(0, 0).rate, null);
  assert.equal(wilson(0, 3).low, 0);
});

test("calibration pairs the latest label with current live verdicts on the same text", () => {
  const labels = [
    label(1, true), label(1, false), // changed mind: the later label wins
    label(2, true),
    label(3, false),
    label(4, false, { cannedVariant: true }),
    label(5, false, { textHash: "edited" }),
  ];
  const verdicts = [
    verdict(1, "hook", true, { version: "v0" }), // older judge version
    verdict(1, "hook", false),
    verdict(2, "hook", false),
    verdict(3, "hook", true),
    verdict(3, "stock", false, { canned: true }),
    verdict(4, "hook", false),
    verdict(5, "hook", false),
  ];
  const result = calibrate(labels, verdicts, () => "v1", 2);
  const hook = result.judges.find(row => row.judge === "hook")!;
  assert.equal(result.labels, 4);
  assert.deepEqual(hook.confusion, { caught: 1, missed: 1, passedGood: 0, flaggedGood: 1 });
  assert.equal(hook.truePositive.rate, 0.5);
  assert.equal(hook.trueNegative.rate, 0);
  assert.equal(hook.staleVerdicts, 1);
  assert.equal(hook.enough, false);
  assert.equal(result.judges.find(row => row.judge === "stock")!.paired, 0);
  assert.equal(result.publishable.hits, 1);
});

test("the any-judge row fails a post when one current judge fails it", () => {
  const labels = [label(1, false), label(2, true)];
  const verdicts = [verdict(1, "hook", true), verdict(1, "stock", false), verdict(2, "hook", true), verdict(2, "stock", true)];
  const any = calibrate(labels, verdicts, () => "v1", 1).judges.find(row => row.judge === "any")!;
  assert.deepEqual(any.confusion, { caught: 1, missed: 0, passedGood: 1, flaggedGood: 0 });
  assert.equal(any.enough, true);
});

test("evidence quotes survive typographic quotes, spacing and case but not invention", () => {
  const post = "Two months later I opened the “Girex” carousel.\n\nIt was  beige.";
  assert.equal(evidenceInText("I opened the \"girex\" carousel", post), true);
  assert.equal(evidenceInText("carousel. It was beige…", post), true);
  assert.equal(evidenceInText("", post), true);
  assert.equal(evidenceInText("It was blue.", post), false);
});

test("product metrics aggregate choice, edits, regenerations, time to ready and slide checks", () => {
  const base: MetricsPost = { id: "p", createdAt: new Date("2026-11-19T10:00:00Z"), chosenPosition: null, chosenText: null, finalText: null, firstReadyAt: null, generations: 1, regenerations: 0, slideChecks: null };
  const posts: MetricsPost[] = [
    { ...base, chosenPosition: 0, chosenText: "one two three four", finalText: "one two three four", firstReadyAt: new Date("2026-11-19T10:04:00Z"), slideChecks: [[], [{ kind: "contrast", severity: "warning", slot: "headline", message: "m" }]] },
    { ...base, chosenPosition: 2, chosenText: "one two three four", finalText: "one two three five", generations: 2, regenerations: 1, firstReadyAt: new Date("2026-11-19T10:10:00Z"), slideChecks: [[{ kind: "overflow", severity: "error", slot: "headline", message: "m" }]] },
    { ...base, generations: 0 },
  ];
  const metrics = summarise(posts, [0, 1, 2]);
  assert.deepEqual(metrics.chosenPosition, { current: { 0: 1, 2: 1 }, allChoices: { 0: 1, 1: 1, 2: 1 } });
  assert.deepEqual(metrics.editDistance, { n: 2, median: 0.125, mean: 0.125, unchanged: 1 });
  assert.deepEqual(metrics.regeneration, { postsGenerated: 2, postsRegenerated: 1, share: 0.5, regenerationsPerGeneration: 0.3333 });
  assert.equal(metrics.timeToReady.medianMinutes, 7);
  assert.deepEqual(metrics.slides, { slides: 3, withoutErrors: 2, withoutWarnings: 1, share: 0.6667 });
});

test("baseline comparison reports points and flags a changed judge", () => {
  const current = tallyJudges([{ caseSlug: "c", postId: "p", variantId: v(1), position: 0, angleId: "A1", text: "t", outcomes: [
    { judge: "hook", version: "new", model: "m", pass: false, evidence: "", evidenceFound: true, reason: "", canned: false, costUsd: 0 },
    { judge: "hook", version: "new", model: "m", pass: true, evidence: "", evidenceFound: true, reason: "", canned: false, costUsd: 0 },
    { judge: "voice", skipped: "no examples" },
  ] }]);
  const baseline = { runId: "b", createdAt: "", mode: "live", cases: ["c"], judges: { ...current, hook: { ...current.hook, judged: 4, passed: 3, rate: 0.75, version: "old" } } } as Baseline;
  const hook = compareToBaseline(current, baseline).find(row => row.judge === "hook")!;
  assert.equal(current.hook.rate, 0.5);
  assert.equal(current.voice.skipped, 1);
  assert.deepEqual({ delta: hook.deltaPoints, changed: hook.judgeChanged, n: hook.n }, { delta: -25, changed: true, n: [4, 2] });
});

test("the case set parses and only cases with real interview answers are runnable", () => {
  const cases = loadCases();
  assert.ok(cases.some(item => item.complete));
  for (const item of cases) assert.equal(item.complete, item.interview.some(entry => entry.answer.trim() !== ""), item.slug);
});
