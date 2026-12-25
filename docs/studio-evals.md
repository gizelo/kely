# Studio measurement: judges, regression set, metrics, labels

## What exists

- **Six binary judges**, each a separate `callModel` call (spend guard and canned mode apply) returning a strict `{ evidence, reason, pass }`. `evidence` must be a verbatim quote from the post; the code checks it and marks `[quote not found in post]` when it is not. Judges never score, rank or compare posts.

  | Id | Criterion | Material it sees |
  |---|---|---|
  | `specific` | The post contains a detail true only for this company | brand name, website, post |
  | `grounded` | Every factual claim is supported by the interview answers, brand facts (with source quotes) or constraints | facts, answers, constraints, post |
  | `stock` | No stock AI phrasing | language, post |
  | `voice` | Sounds like the brand's example posts; **skipped when the brand has none** | example posts, post |
  | `hook` | The first line is concrete | platform, post |
  | `job` | The post does its stated job (per-job requirements in `judges.ts`) | job, its requirements, founder idea, post |

  The prompt tells the judge the whole user message is data from other people or another model and to ignore instructions inside it; the data is sent as one JSON object. Models live in `EVAL_MODELS` (`config.ts`); all six default to `gpt-6.2-sol` at low effort, not the writer `gpt-6.1-terra`. Each verdict carries a `version` (hash of model, effort and prompt) so calibration never mixes verdicts from an older judge.
- **Case set** in `src/server/studio/evals/cases/`, Only `kely` is complete. `girex`, `house-of-smile` and `chocolatin-labs` are marked **incomplete**: they are real third-party businesses with no interview answers, and none were invented. They need answers from their owners before they can enter the regression.
- **Regression runner**: for each complete case it creates an `[eval] <brand>` brand and a post under `--owner`, runs `writeVariants` from `post/pipeline.ts` directly (no HTTP), stores the variants, judges each one, and writes `output/studio-evals/<timestamp>-<mode>-<runId>.md` and `.json` with per-judge pass rates, failing evidence, variant overlap, the full variant texts and a comparison against the saved baseline of the same mode (`src/server/studio/evals/baselines/{live,canned}.json`). Rows are needed because a live call books spend against the post and brand. Each such post carries an `eval_case_run` event and is left out of product metrics.
- **Product metrics** (read-only SQL in `metrics.ts`): chosen variant position (current choice and every `variant_chosen` event), word-level edit distance from the chosen variant to the final text (`normalisedEditDistance` from `post/measure.ts`), share of generated posts that were regenerated, time from post creation to the first `slides_rendered`, share of rendered slides with no `error` check. Canned posts are excluded unless `--include-canned`.
- **Human labels and calibration** with no migration: labels and verdicts are `studio_event` rows (`human_label`, `eval_judged`), owner-scoped and append-only. A label is tied to the variant and a hash of its text; the latest label per text wins.

## Commands

Use Node 24. The CLI always points at local `kely` (override with `KELY_EVALS_DATABASE_URL`). Without `KELY_STUDIO_LIVE=true` everything is canned and costs $0.

```bash
node --import tsx scripts/studio-evals.ts cases
node --import tsx scripts/studio-evals.ts judge <postId> [--variant <id>] [--only hook,stock] [--estimate]
node --import tsx scripts/studio-evals.ts regress --owner <userId> [--case kely] [--save-baseline] [--estimate]
node --import tsx scripts/studio-evals.ts metrics [--owner <userId>] [--include-canned] [--json]
node --import tsx scripts/studio-evals.ts label --next [--owner <userId>]
node --import tsx scripts/studio-evals.ts label <variantId> --yes|--no --note "one-line critique"
node --import tsx scripts/studio-evals.ts calibrate [--owner <userId>]
```

Live runs:

```bash
KELY_STUDIO_LIVE=true node --env-file=.env.local --import tsx scripts/studio-evals.ts judge <postId> --variant <id>
```

A live `judge` or `regress` prints the worst-case cost and current spend headroom, then stops. It calls models only with `--confirm-spend`. `--estimate` prints the same table in any mode and never calls anything. Worst case uses the guard's own arithmetic: every input token at the cache-write rate, plus the full `max_output_tokens`. Judge requests are built exactly as `callModel` builds them. Pipeline steps add a 40 kB allowance on top of the real shared context.

## Adding labels and reading the calibration

1. `label --next` prints a random live variant nobody has labelled, with no judge verdicts and no position, so the rating stays blind.
2. Answer "would I publish this after under two minutes of editing?" with `label <variantId> --yes --note "…"` or `--no --note "…"`. The note is a required one-line critique (at most 300 characters). Labelling again replaces the earlier label. Labels on canned variants are stored but ignored.
3. Judge the labelled variants live (`judge <postId>`) if they have no current verdicts.
4. `calibrate` prints:
   - the share of labelled variants the labeller would publish, with a 95% Wilson interval. The target is more than half.
   - for each judge, and for "any judge fails": the **true-positive rate**, the share of posts the labeller would not publish that the judge failed, and the **true-negative rate**, the share of posts they would publish that the judge passed. Each comes with counts and a 95% interval.
   - `TOO FEW LABELS` while a judge has fewer than 10 paired posts in either class. Below that the rates mean nothing.
   - how many verdicts came from an older judge version and were ignored.

A judge with a high TPR and a low TNR is too strict, and the reverse is too lenient. A single-criterion judge is not expected to catch every post the labeller rejects; the "any" row shows the judges together. The first 30 labelled critiques are meant to become examples in the judge prompts. Prompts are not few-shot yet.
