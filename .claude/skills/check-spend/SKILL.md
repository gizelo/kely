---
name: check-spend
description: Show studio OpenAI spend from studio_spend in the local database - total against the USD 7 guard, per day and model, last calls, optionally for one test account. Use before and after any live model run, and when asked how much budget is left.
---

# Check spend

```bash
.claude/skills/check-spend/scripts/spend.sh                          # whole database, cap 7
.claude/skills/check-spend/scripts/spend.sh --owner test@kely.test   # one account's rows
.claude/skills/check-spend/scripts/spend.sh --cap 3                  # if Robert set another cap
```

The totals match the guard in `src/server/studio/spend.ts`. Settled and unknown calls count at their booked cost, and pending calls at their worst case. The guard sums the whole local database, not one owner: other sessions' runs count too. The app shows the same numbers at `GET /api/studio/spend`.

The guard covers calls made against this database only. The real ceiling is Robert's prepaid OpenAI balance (about USD 8 on 2026-11-19), and the cloud database spends from the same balance under its own cap (`KELY_STUDIO_SPEND_CAP_USD=5` in `render.yaml`). Keep the local guard at USD 7 until Robert says he topped up.

Before a live run, state the estimated cost and wait for "да". After it, report the before and after `committed_usd`.
