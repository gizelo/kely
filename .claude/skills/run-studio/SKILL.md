---
name: run-studio
description: Start, check or reuse the local Kely studio dev server (canned or live mode) at http://localhost:3130/studio and get a test account. Use before any walkthrough, screenshot or manual check of the studio flow, and before starting a live run.
---

# Run studio locally

1. Check what is already running:

   ```bash
   .claude/skills/run-studio/scripts/status.sh
   ```

   It reports who holds port 3130 and in which mode (canned or LIVE), whether Postgres is up, and pending migrations for the local `kely` database.

2. Port 3130 busy: only one server fits. Reuse it if its mode suits the task. Never stop it: it may be Robert's or another session's. If you need the other mode, ask.

3. Port free:
   - `docker compose up -d postgres` if Postgres is down; apply pending migrations with the `local-db` skill.
   - In the desktop app: `preview_start` with name `studio` (canned). `studio-live` only after Robert's "да" for live calls in this task.
   - Elsewhere: `node scripts/studio-dev.mjs` (or `--live`) as a background command.

| Mode | How | Cost |
|---|---|---|
| Canned | default | $0; every step returns output labelled canned |
| Live text | `--live` (sets `KELY_STUDIO_LIVE=true`) | Through the spend guard, cap `KELY_STUDIO_SPEND_CAP_USD` (default 7). Brand analysis ≈ $0.016, one set of three variants ≈ $0.05 |
| Live images | `--live --images` (launch config `studio-live-images`) | Measured $0.035 per image, reserve $0.077; at most two per carousel. Without `--images` a labelled placeholder is drawn |

Live mode reads `OPENAI_API_KEY` from `.env.local` inside Next. Never open that file. Before any live run, name the estimate and wait for "да"; read spend before and after with the `check-spend` skill.

Guest mode, as in the cloud: `--guest` (no launch config; run `node scripts/studio-dev.mjs --guest` in the background). The landing's site field then creates a guest account. Locally every guest shares one client key, so the 6th guest within an hour is refused (`guest_rate_limited`).

## Test account

Sign up at `/studio/sign-up` with a fresh `<purpose>-<yyyymmdd>@kely.test` address, or use guest mode. Use your own headless Playwright context (`@playwright/test` is installed) or a new browser tab: the shared browser pane is often signed in as Robert or another session. Never use or change Robert's account or brands. Keep test passwords in your scratchpad, not in the repo or chat.
