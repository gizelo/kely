import { JUDGE_IDS, MIN_LABELS_PER_CLASS, type JudgeId } from "./config";
import type { JudgedPayload, LabelPayload } from "./records";

export type Rate = { hits: number; of: number; rate: number | null; low: number | null; high: number | null };

/** Wilson score interval at 95%; stays inside [0, 1] and is honest at small n, unlike the normal approximation. */
export function wilson(hits: number, of: number, z = 1.96): Rate {
  if (of === 0) return { hits, of, rate: null, low: null, high: null };
  const p = hits / of;
  const denominator = 1 + (z * z) / of;
  const centre = (p + (z * z) / (2 * of)) / denominator;
  const margin = (z * Math.sqrt((p * (1 - p)) / of + (z * z) / (4 * of * of))) / denominator;
  const round = (value: number) => Number(value.toFixed(4));
  return { hits, of, rate: round(p), low: round(Math.max(0, centre - margin)), high: round(Math.min(1, centre + margin)) };
}

// A "positive" is a post the labeller would not publish: the judge's job is to catch those (fail) and let the rest through (pass).
export type Confusion = { caught: number; missed: number; passedGood: number; flaggedGood: number };

export type JudgeCalibration = {
  judge: JudgeId | "any";
  paired: number;
  confusion: Confusion;
  truePositive: Rate;
  trueNegative: Rate;
  staleVerdicts: number;
  enough: boolean;
};

export type Calibration = {
  labels: number;
  publishable: Rate;
  judges: JudgeCalibration[];
  minPerClass: number;
};

const key = (variantId: string, hash: string) => `${variantId}:${hash}`;

function latest<T>(items: T[], keyOf: (item: T) => string): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) map.set(keyOf(item), item);
  return map;
}

function score(judge: JudgeId | "any", pairs: { publishable: boolean; pass: boolean }[], stale: number, minPerClass: number): JudgeCalibration {
  const confusion: Confusion = { caught: 0, missed: 0, passedGood: 0, flaggedGood: 0 };
  for (const pair of pairs) {
    if (!pair.publishable) confusion[pair.pass ? "missed" : "caught"]++;
    else confusion[pair.pass ? "passedGood" : "flaggedGood"]++;
  }
  const bad = confusion.caught + confusion.missed;
  const good = confusion.passedGood + confusion.flaggedGood;
  return {
    judge, paired: pairs.length, confusion,
    truePositive: wilson(confusion.caught, bad),
    trueNegative: wilson(confusion.passedGood, good),
    staleVerdicts: stale,
    enough: bad >= minPerClass && good >= minPerClass,
  };
}

/**
 * Pairs the latest human label of each variant text with the latest live verdict of each judge on that same text.
 * Verdicts from an older judge version, canned verdicts, labels on canned variants and anything on a since-edited text are not paired.
 */
export function calibrate(labels: LabelPayload[], verdicts: JudgedPayload[], currentVersion: (judge: JudgeId) => string, minPerClass = MIN_LABELS_PER_CLASS): Calibration {
  const labelled = latest(labels.filter(label => !label.cannedVariant), label => key(label.variantId, label.textHash));
  const live = verdicts.filter(verdict => !verdict.canned);
  const current = latest(live.filter(verdict => verdict.version === currentVersion(verdict.judge)), verdict => `${key(verdict.variantId, verdict.textHash)}:${verdict.judge}`);

  const judges = JUDGE_IDS.map(judge => {
    const pairs = [...labelled].flatMap(([textKey, label]) => {
      const verdict = current.get(`${textKey}:${judge}`);
      return verdict ? [{ publishable: label.publishable, pass: verdict.pass }] : [];
    });
    const stale = live.filter(verdict => verdict.judge === judge && verdict.version !== currentVersion(judge) && labelled.has(key(verdict.variantId, verdict.textHash))).length;
    return score(judge, pairs, stale, minPerClass);
  });

  const anyPairs = [...labelled].flatMap(([textKey, label]) => {
    const found = JUDGE_IDS.map(judge => current.get(`${textKey}:${judge}`)).filter(verdict => verdict !== undefined);
    return found.length ? [{ publishable: label.publishable, pass: found.every(verdict => verdict.pass) }] : [];
  });

  const all = [...labelled.values()];
  return {
    labels: all.length,
    publishable: wilson(all.filter(label => label.publishable).length, all.length),
    judges: [...judges, score("any", anyPairs, 0, minPerClass)],
    minPerClass,
  };
}

const percent = (rate: Rate) => (rate.rate === null ? "—" : `${(rate.rate * 100).toFixed(0)}% (${rate.hits}/${rate.of}, 95% CI ${(rate.low! * 100).toFixed(0)}–${(rate.high! * 100).toFixed(0)}%)`);

export function calibrationText(result: Calibration): string {
  if (result.labels === 0) return "No human labels on live variants yet, so no judge can be calibrated. Start with: label --next";
  const lines = [
    `Human labels: ${result.labels}. Publishable after under two minutes of editing: ${percent(result.publishable)}.`,
    "",
    "True-positive rate = share of posts the labeller would NOT publish that the judge failed.",
    "True-negative rate = share of posts the labeller WOULD publish that the judge passed.",
    `"any" fails a post when at least one judge fails it.`,
    "",
  ];
  for (const judge of result.judges) {
    lines.push(`${judge.judge.padEnd(9)} paired ${String(judge.paired).padEnd(4)} TPR ${percent(judge.truePositive)}`);
    lines.push(`${"".padEnd(21)}TNR ${percent(judge.trueNegative)}`);
    if (judge.staleVerdicts) lines.push(`${"".padEnd(21)}${judge.staleVerdicts} verdict(s) from an older judge version ignored; judge those posts again.`);
    if (!judge.enough) lines.push(`${"".padEnd(21)}TOO FEW LABELS: needs at least ${result.minPerClass} unpublishable and ${result.minPerClass} publishable paired posts; these rates mean nothing yet.`);
  }
  return lines.join("\n");
}
