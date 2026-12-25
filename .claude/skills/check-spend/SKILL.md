---
name: check-spend
description: Show studio OpenAI spend from studio_spend in the local database - total against the spend cap, per day and model, last calls, optionally for one test account. Use before and after any live model run, and when asked how much budget is left.
---

# Check spend

```bash
.claude/skills/check-spend/scripts/spend.sh                          # whole database, cap 7
.claude/skills/check-spend/scripts/spend.sh --owner test@kely.test   # one account's rows
.claude/skills/check-spend/scripts/spend.sh --cap 3                  # if the cap differs
```

The totals match the guard in `src/server/studio/spend.ts`. Settled and unknown calls count at their booked cost, and pending calls at their worst case. The guard sums the whole local database, not one owner: other sessions' runs count too. The app shows the same numbers at `GET /api/studio/spend`.

The guard covers calls made against this database only; the cloud database has its own ledger and cap (`KELY_STUDIO_SPEND_CAP_USD` in `render.yaml`).

Before a live run, state the estimated cost and get approval. After it, report the before and after `committed_usd`.
