# Kely

AI assistant that writes and designs social posts (LinkedIn/Instagram, single image or carousel up to 6 slides) for founders and small businesses. Next.js 16, React 19, TypeScript, Tailwind 4, Better Auth, Postgres + Drizzle + pg-boss, sharp. Generation runs on OpenAI.

Talk to Robert in Russian. Code, comments and docs stay in English.

## Current phase: revival (started 2026-11-18)

Goal: prove generation can be genuinely good (specific, on-brand, publishable), then bring the app to that level with a working onboarding → generation flow Robert tests himself as a new user.

Four stages, stop and wait for Robert's "да" between them:
1. Repo audit — done.
2. Deep research — done 2026-11-18. Report: `reports/Kely ресерч качества генерации.md`; per-track notes in `research_notes/`. Read the report before proposing pipeline, model or niche decisions.
3. Verdict and plan — accepted 2026-11-19: `reports/Kely план возрождения.md`.
4. Implementation — in progress. Both spikes are done (`scripts/spike/`, results in `output/spike/`) and Robert chose to go straight to the application. The new path is "studio"; its contract and file ownership are in `docs/studio-architecture.md` — read it before touching `src/`. Work happens on branch `revival/studio`, local database `kely_revival`. As of 2026-11-19 the whole flow (sign-up → brand → interview → three variants → edit → slides → export) runs live end to end; next are Robert's own walkthrough, his fixes, then commit, push and deploy.

## Hard rules

- Never read or print `.env.local`. No account creation, no spending. API keys and paid actions go through Robert.
- Before any costly model run (bulk generation, evals on a large set) state the estimated cost and wait for "да".
- No deleting existing code or data and no commits without Robert's "да". Migrations may be applied to local databases without asking; any cloud database still needs his "да".
- `AGENTS.md` dates from the September 2026 multi-agent build. Its safety boundaries still apply (secrets, untrusted fetched content and model output, never presenting fixtures as real AI output). Its coordination process (`docs/delivery.md` assignments, completion reports to a coordinator) is not used in the revival. Robert lifted its USD 10 ceiling and fixtures-only rule on 2026-11-19 for the revival: the new pipeline may call OpenAI directly, outside the old budget ledger, through its own spend guard. The real ceiling is his prepaid OpenAI balance (about USD 8 on 2026-11-19); keep the guard at USD 7 until he says he topped up.

## Commands

The default shell Node is 22 and `pnpm` then fails on an auto-install. Use Node 24 and call binaries directly:

```bash
export PATH="$HOME/.nvm/versions/node/v24.13.1/bin:$PATH"
./node_modules/.bin/tsc --noEmit
node --import tsx --test tests/*.test.ts
```

Integration tests (`tests/integration/`) need the local Postgres from `compose.yaml`.

Run studio locally (http://localhost:3130/studio, database `kely_revival`, sign-up open):

```bash
docker compose up -d postgres
node scripts/studio-dev.mjs          # canned output, no model calls
node scripts/studio-dev.mjs --live   # real OpenAI calls, key from .env.local, capped by KELY_STUDIO_SPEND_CAP_USD
```

Only one dev server fits on port 3130. Quality harness: `node --import tsx scripts/studio-evals.ts` (see `docs/studio-reports/evals.md`). Per-area build reports are in `docs/studio-reports/`; the cloud plan is `docs/studio-deploy.md`.

## Local state that will surprise you

- Local database `kely_fixture` is missing migrations 011–018; they were applied only to the cloud database.
- The local budget ledger is in status `unavailable` by design, so live OpenAI calls are blocked locally.
- Signup is disabled (`disableSignUp: true`); accounts are created with the `operator:access` script.

## Where things are

- Prompts and model calls: `src/server/providers/generation.ts`, `src/server/providers/research-stages.ts`, `src/server/creation-design.ts`, `src/server/creation-runner.ts`.
- Slide rendering (SVG → PNG, 1080×1350): `src/server/renderer.ts`, `src/server/creative-renderer.ts`.
- Real exported posts from the old pipeline, useful as a "before" baseline: `output/playwright/`.
- Most of `src/server` is credits, quotas, two spend ledgers and 16 schema versions kept for backward compatibility. Do not extend that machinery for the first revived version; route around it.
- `docs/` describes the September product; where it conflicts with this file, this file wins.
