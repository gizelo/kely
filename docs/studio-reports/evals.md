# Studio measurement: judges, regression set, metrics, labels

> Dated report. Since 2026-12-07 the repository holds only studio (`docs/studio-reports/clean-project.md`): the September app is gone, migrations 001–029 are one `migrations/001_kely.sql`, the local database is `kely` (not `kely_revival` or `kely_fixture`), and the work is on `main`.

Report of 2026-11-19. Code: `src/server/studio/evals/`, CLI `scripts/studio-evals.ts`, tests `tests/studio-evals.test.ts`.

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
- **Case set** in `src/server/studio/evals/cases/`, seeded from `scripts/spike/cases/`. Only `kely` is complete. Its question purposes and brief are the ones the post area stored for the same case in `kely_revival`. `girex`, `house-of-smile` and `chocolatin-labs` are marked **incomplete**: they are real third-party businesses with no interview answers, and none were invented. They need answers from their owners (or Robert's answers for a business he runs) before they can enter the regression.
- **Regression runner**: for each complete case it creates an `[eval] <brand>` brand and a post under `--owner`, runs `writeVariants` from `post/pipeline.ts` directly (no HTTP), stores the variants, judges each one, and writes `output/studio-evals/<timestamp>-<mode>-<runId>.md` and `.json` with per-judge pass rates, failing evidence, variant overlap, the full variant texts and a comparison against the saved baseline of the same mode (`src/server/studio/evals/baselines/{live,canned}.json`). Rows are needed because a live call books spend against the post and brand. Each such post carries an `eval_case_run` event and is left out of product metrics.
- **Product metrics** (read-only SQL in `metrics.ts`): chosen variant position (current choice and every `variant_chosen` event), word-level edit distance from the chosen variant to the final text (`normalisedEditDistance` from `post/measure.ts`), share of generated posts that were regenerated, time from post creation to the first `slides_rendered`, share of rendered slides with no `error` check. Canned posts are excluded unless `--include-canned`.
- **Human labels and calibration** with no migration: labels and verdicts are `studio_event` rows (`human_label`, `eval_judged`), owner-scoped and append-only. A label is tied to the variant and a hash of its text; the latest label per text wins.

## Commands

Use Node 24 (`export PATH="$HOME/.nvm/versions/node/v24.13.1/bin:$PATH"`). The CLI always points at local `kely_revival` (override with `KELY_EVALS_DATABASE_URL`). Without `KELY_STUDIO_LIVE=true` everything is canned and costs $0.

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

## What ran and what it cost

All subcommands ran in canned mode against `kely_revival`: `cases`, `judge`, `regress` (three runs, the first with `--save-baseline`), `metrics` with and without `--include-canned`, `label --next`, `label <id> --no`, the `--note` validation, and `calibrate`.

Live smoke run: the five applicable judges (`voice` skipped, no example posts) on the three current live variants of post `b9e0d4de-ee8f-44c0-94b9-9b3903d070d9` (Kely, `update`). Per variant the estimate was $0.178 worst case.

| Run | Calls | Actual cost (`studio_spend`, settled) |
|---|---|---|
| Variant #1 `73e3013d…` | 5 | $0.0138 |
| Variant #2 `7027ee76…` | 5 | $0.0135 |
| Variant #3 `73120fef…` | 5 | $0.0137 |
| **Total** | 15 | **$0.0410** |

Tokens per call: 600–2,100 input, 60–90 output, 0 reasoning. `grounded` is the most expensive because it carries all facts and answers.

All 15 verdicts passed and every quote was found in its post. That shows the plumbing works; it says nothing yet about judge accuracy. Two verdicts look lenient: `stock` passed variant #3's closing "testing the approach, not claiming it works yet" after weighing it as a "not X but Y" construction, and `hook` called "I found the same problem in posts for three very different businesses" concrete. Calibration exists to settle cases like these.

Not run, estimates only:

- **Live regression on the one complete case:** worst case $2.03. Typical is about $0.11: about $0.07 for the pipeline (the earlier live generation of this case cost $0.070) plus 3 × $0.014 for the judges. It needs `--owner` set to the account that should hold the `[eval] Kely` rows.
- **Judging a calibration set of 60–100 variants:** about $0.82–1.37 typical, $10.7–17.8 worst case. The guard reserves only about $0.18 at a time, because judges run five at once and variants one after another. Generating those variants (20–34 posts) adds about $1.4–2.4 typical. Together this is over half the remaining prepaid balance, so it is Robert's decision.

## Adding labels and reading the calibration

1. `label --next` prints a random live variant nobody has labelled, with no judge verdicts and no position, so the rating stays blind.
2. Answer "would I publish this after under two minutes of editing?" with `label <variantId> --yes --note "…"` or `--no --note "…"`. The note is a required one-line critique (at most 300 characters). Labelling again replaces the earlier label. Labels on canned variants are stored but ignored.
3. Judge the labelled variants live (`judge <postId>`) if they have no current verdicts.
4. `calibrate` prints:
   - the share of labelled variants Robert would publish, with a 95% Wilson interval. This is also the plan's gate: more than half.
   - for each judge, and for "any judge fails": the **true-positive rate**, the share of posts Robert would not publish that the judge failed, and the **true-negative rate**, the share of posts he would publish that the judge passed. Each comes with counts and a 95% interval.
   - `TOO FEW LABELS` while a judge has fewer than 10 paired posts in either class. Below that the rates mean nothing.
   - how many verdicts came from an older judge version and were ignored.

A judge with a high TPR and a low TNR is too strict, and the reverse is too lenient. A single-criterion judge is not expected to catch every post Robert rejects; the "any" row shows the judges together. Per the plan, the first 30 labelled critiques are meant to become examples in the judge prompts. Prompts are not few-shot yet.

## Data left in `kely_revival` by this work

- Under the test user `studio-post-agent-test`: three canned regression runs, each with an `[eval] Kely` brand, a post carrying `eval_case_run` and three canned variants; canned `eval_judged` events; one `human_label` on a canned variant, written while testing the command and ignored by calibration.
- On post `b9e0d4de…`: 15 live `eval_judged` events from the smoke run and 6 canned ones from the first canned `judge` test.
- `studio_spend`: 15 settled `eval *` rows, $0.0410.
- `src/server/studio/evals/baselines/canned.json`. It only exercises the comparison path; there is no live baseline yet.

## What I could not do

- No live regression and no calibration: both are over the $0.50 smoke limit (see the estimates above), and no human labels exist yet.
- Three of the four cases cannot run until real interview answers exist.
- The `voice` judge has never run live: no brand in the case set or in the live posts has example posts.
- Time to ready is measured to the first `slides_rendered` event, because posts carry no status-change timestamps.

## Changes needed from other areas

1. **post/**: return the generation's summed `costUsd` from `writeVariants`. The regression now reports the owner's spend delta (`spendSummary` before and after), which is wrong if the same owner spends elsewhere during the run. This keeps `spend.ts` the only SQL on `studio_spend`.
2. **Foundation / UI**: `[eval]` brands and posts show up in the owner's studio lists. Either Robert gives the regression its own owner account (account creation is his call), or the post list hides posts with an `eval_case_run` event.
3. **post/** (optional): export the post-job meanings from `material.ts` if the judge's job requirements should share one source. The two are worded differently on purpose today: the writer gets a purpose, the judge gets a checklist.
4. **Foundation** (optional): a `post_ready` event, or status timestamps, would make time to ready exact across re-renders.
