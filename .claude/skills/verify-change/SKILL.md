---
name: verify-change
description: Verify a Kely code change before reporting it done - type check, unit tests, optional integration tests, a walkthrough of the studio flow, and spend. Use after editing src/, tests/, migrations/ or scripts/.
---

# Verify a change

1. Type check and unit tests on Node 24 (about 12 s):

   ```bash
   .claude/skills/verify-change/scripts/verify.sh                    # tsc + tests/*.test.ts
   .claude/skills/verify-change/scripts/verify.sh --integration      # + studio integration suites (~15 s, local Postgres)
   .claude/skills/verify-change/scripts/verify.sh --integration-all  # + September suites on kely_fixture_test (~3 min)
   ```

   The studio suites create and drop their own `kely_studio_test_*` database. `--integration` skips the September suites and says so. `--integration-all` first applies pending migrations to `kely_fixture_test`, the database those suites require. One September test fails on a healthy tree as of 2026-11-21: "cloud import preserves exposure…" in `cloud-foundation.test.ts` builds its schema from migrations 011 and 018 only, while `reconcilePrivateStorage` now also queries `brand_material`. That is a defect in the test, not a regression. Any other failure is real.

   One file: `node --import tsx --test tests/<name>.test.ts`.

2. If the change shows in the studio flow, walk through it in canned mode first (`run-studio` skill). No walkthrough script is in the repo yet. Sessions have used two patterns, both kept in their scratchpad:
   - **Browser:** headless Playwright against `http://127.0.0.1:3130` with a fresh `@kely.test` account. See the verification sections of `docs/studio-reports/brand.md` and `docs/studio-reports/visual.md`.
   - **Handlers:** a `.mts` script that sets `KELY_DATABASE_URL=postgresql://kely:kely_local_only@127.0.0.1:55432/kely_revival`, `KELY_RUNTIME=local`, `KELY_PROVIDER_MODE=fixture` and `KELY_LIVE_ENABLED=false` before importing anything from `src/`, then calls the real handlers (`analyzeBrand`, `prepareQuestions`, `saveAnswers`, `generateVariants`, `renderSlides`) and polls the post. Run it with `node --import tsx <script>`. See "Verification" in `docs/studio-reports/post.md`; `scripts/studio-evals.ts` sets its environment the same way.
   - Live only after Robert's "да": add `KELY_STUDIO_LIVE=true` and `node --env-file=.env.local` (node reads the key; you never open the file).

3. Text quality: `node --import tsx scripts/studio-evals.ts` (see `docs/studio-reports/evals.md`). Live judges print their worst case and stop without `--confirm-spend`.

4. Spend: if anything ran live, report the before and after from the `check-spend` skill.

5. Studio changes: ask the `studio-reviewer` agent to check the diff against the contract.

Report the commands you ran with their result lines, and say plainly what you did not verify.
