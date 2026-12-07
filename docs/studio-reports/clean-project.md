# One clean project: the September app removed

2026-12-07. The repository now holds only the studio product, on `main`, uncommitted. Robert's words for the task: "Всё старое удали, все старые версии удали … Сделай, чтоб просто был вот новый чистый проект". Nothing was changed on Render, Neon, Supabase or GitHub. No model calls were made: spend $0.

## Counts

| | Before (HEAD `ad32490`) | After |
|---|---|---|
| Project files | 493 | 248 (243 kept, 5 new) |
| Lines, all files | 163,847 | 103,617 |
| Lines without `pnpm-lock.yaml` and `scripts/spike/` | 117,508 | 57,712 |
| `src/` | 246 files, 72,620 lines | 125 files, 48,686 lines |
| `tests/` | 71 files, 7,531 lines | 15 files, 1,479 lines |
| `scripts/` (with `spike/`: 46 files, 44,356 lines, unchanged) | 69 files, 45,474 lines | 51 files, 44,679 lines |
| `migrations/` | 28 files, 782 lines | 1 file, 230 lines |
| `docs/` (tracked) | 29 files, 5,242 lines | 19 files, 4,420 lines |
| `pnpm-lock.yaml` | 1,983 lines | 1,533 lines |
| Unit tests | 250 in 47 files | 51 in 9 files |
| Integration tests (studio) | 26 | 26 |

New files: `README.md` (replaces Robert's untracked September README), `migrations/001_kely.sql`, `src/server/rate-limit.ts`, `tests/access.test.ts`, `tests/studio-site-safety.test.ts`.

Top level now:

```
.claude/  docs/  migrations/  public/landing/  reports/  research_notes/  scripts/  src/  tests/
AGENTS.md  CLAUDE.md  README.md  Dockerfile  .dockerignore  compose.yaml  render.yaml
next.config.ts  next-env.d.ts  package.json  pnpm-lock.yaml  pnpm-workspace.yaml  tsconfig.json
```

## Removed, by area (250 tracked files)

- **Pages and components** (29 files): `src/app/api/kely`, `api/beta`, `api/waitlist`, `beta-info`, `invite`, `login`, `recover`, `globals.css`, `bright-studio.css`; every component outside `src/components/landing/` and `src/components/studio/` (`kely-app`, `creation-workspace`, `brand-workspace`, `creative-review`, `marketing` and the rest).
- **Server** (83 files): the September API (`src/server/api.ts`), `providers/` (OpenAI, fixture, search), `budget/` and the credit, quota and ledger code, `creation*`, `creative-*`, `research-*`, `brand-intelligence*`, `art-*`, the September renderers and fonts, `publications`, `preferences`, `rejection-recovery`, `semantic-direction`, beta access and invites, the waitlist, operator access, the pg-boss queue and worker, private (Supabase) storage, `database-url.ts`, `source-acquisition.ts`, `source-discovery.ts`.
- **Shared schemas** (10 files): every file in `src/shared/` except `studio.ts`.
- **Tests** (58 files): 40 unit files, 14 September integration suites, `beta-access.integration.ts`, two budget helpers and a brand-intelligence eval case file.
- **Migrations** 001–029 (28 files), replaced by `001_kely.sql`.
- **Scripts** (18 files): the September launcher (`dev.mjs`, `local-start.sh`), worker start, budget activation and transfer, beta link, operator access, quota recovery, previews, the live benchmark, the font worker.
- **Docs** (10 files) and `BETA.md`: the September product, experience, economics, beta runbooks, brand-intelligence architecture and three September reports.
- **Assets**: `assets/fonts/` (the September renderer's fonts; studio ships its own under `src/server/studio/visual/`), `certs/` (the Supabase CA), `postcss.config.mjs`, `public/brand/`, `public/examples/`.
- **Dependencies**: `pg-boss`, `lucide-react`, `tailwindcss`, `@tailwindcss/postcss`. The lockfile was regenerated (`pnpm install --lockfile-only`) and installed with `--frozen-lockfile`.
- **Configuration**: `render.yaml` lost `preDeployCommand` (paid only) and the September variables (`KELY_PROVIDER_MODE`, `KELY_LIVE_ENABLED`, `KELY_STORAGE_*`, `KELY_BUDGET_DESTINATION`, `KELY_WORKER_ENABLED`). `config.ts` lost the provider mode, fixture assertions, the secure-database-URL rewrite and the September asset root. `runtime-settings.ts` lost the storage requirements.

## Kept, and why

| Kept | Why |
|---|---|
| `src/server/auth.ts`, `db/`, `errors.ts`, `request-boundary.ts` | Studio's sign-in, guests, the auth adapter, error codes, origin and host checks. Unchanged. |
| `config.ts`, `runtime-settings.ts` | Reduced to what studio reads: database URL (default `kely` on 55432), base URL, cloud flag, origins, the local auth secret; in the cloud one HTTPS origin, a database URL and a secret of at least 32 characters. |
| `src/server/rate-limit.ts` (new) | `accessRateKey`, `clientRateKey` and `enforceRateLimit`, moved unchanged from `beta-access.ts`. The auth route and the studio API use them. They still write to `beta_rate_limit`, so the table keeps its name. |
| `brand/net.ts` | Gained `isPublicAddress`, `assertPublicResolution` and the pinned DNS lookup from `source-acquisition.ts`, the only parts studio used. |
| `brand/site.ts` | Gained `pageText(html)` (title and text, 12k cap, script, style, template, noscript, svg and comments dropped) in place of `source-discovery.ts`'s extractor. |
| `scripts/cloud-start.ts` | Rewritten: optional migrate on start, the schema check, the port check, then Next.js starts. No worker, storage or budget checks. |
| `scripts/migrate.ts`, `lib/schema-ready.ts` | The migration runner with its lock and sha256 check, and the startup schema check. |
| `scripts/studio-dev.mjs`, `studio-evals.ts` | The local launcher and the evals CLI, now on the `kely` database. |
| `scripts/spike/`, `output/` | Reference implementation and Robert's outputs, as the brief says; the uncommitted `scripts/spike/cases/kely.json` change is untouched. |
| `public/landing/kely-cover.png` | The landing uses it. |
| `tests/runtime-settings.test.ts` | Rewritten without storage (1 test). |

## Tests: 250 → 51 unit, 26 → 26 integration

- The 44 studio unit tests are unchanged.
- `runtime-settings`: 1 test before and after, rewritten without the storage variables.
- 205 tests in 40 files tested removed code only (providers, budget, credits, creation, research, brand intelligence, September renderers, storage, beta access) and went with it.
- Six tests that protected behaviour studio keeps were carried over:
  - `tests/access.test.ts` (3): sign-up closed in the cloud (403), and the client key taken from the address the proxy appended (both from `access-contract.test.ts`); the host check reading the raw `Host` header (from `accounting.test.ts`).
  - `tests/studio-site-safety.test.ts` (3): public-address rules and the pinned lookup (from `source-acquisition.test.ts`); hostile page text staying inert in `pageText` (adapted from `source-discovery.test.ts`).
- The 14 September integration suites (`creation`, `brand`, `cloud-foundation` and others) needed `kely_fixture_test` and tested removed code. The five studio integration suites now build their throwaway database from `001_kely.sql` alone: 26/26.

## Schema: `migrations/001_kely.sql`

| Table | Used by | Notes |
|---|---|---|
| `user` | Better Auth | Includes `is_anonymous` for guests |
| `session`, `account`, `verification` | Better Auth | `session_user_idx` |
| `beta_rate_limit` | `rate-limit.ts` (sign-in and studio write limits) | Historical name, kept |
| `studio_brand` | `store.ts` | Owner index; status, kit, facts, brief JSONB with CHECKs |
| `studio_post` | `store.ts` | References brand by `(id, owner_id)`; `chosen_variant_id` FK added after `studio_variant` |
| `studio_variant` | `store.ts` | Live-set index where `superseded_at IS NULL` |
| `studio_asset` | `store.ts` | Unique `(id, owner_id)`, post and brand indexes |
| `studio_asset_blob` | `store.ts` with `KELY_STUDIO_ASSET_STORE=db` | Composite FK to `studio_asset(id, owner_id)`, `bytes` stored EXTERNAL |
| `studio_event` | `store.ts`, evals | Append-only trigger |
| `studio_spend` | `spend.ts` | Append-only, settle-once trigger |
| `studio_guest_grant` | `guest.ts` | Client and time indexes |

Built in a throwaway database and compared with the schema 001–029 produced (`pg_dump --schema-only` of both): identical tables, columns, defaults, CHECKs, indexes, triggers and functions, with two differences, neither referenced by code: the single-column FK `studio_asset_blob(asset_id) → studio_asset(id)` is gone because the composite FK covers it, and the unique constraint on `studio_asset(id, owner_id)` is named `studio_asset_id_owner_id_key` instead of `studio_asset_id_owner`. The local database `kely` was created from it and is the default in `config.ts`, `compose.yaml`, the scripts and the skills. `kely_revival` and `kely_fixture` were not touched.

## Verification

1. **Code** (`verify.sh --integration`): tsc clean; unit 51/51; integration 26/26. A grep of all tracked and new files (outside dated reports, `reports/`, `research_notes/` and `scripts/spike/`) finds no path of a removed module or doc and no September variable. The one hit for September terms is `.claude/skills/verify-change/SKILL.md` (see below).
2. **Cloud image.** `docker build` succeeded (1.79 GB). The container ran with `KELY_RUNTIME=cloud`, guests on, canned, `KELY_MIGRATE_ON_START=true`, the lite values from `render.yaml`, `--memory=512m --cpus=0.5`, against a new empty database `kely_docker_test`:
   - The log shows "Kely schema is ready." and "Kely cloud startup checks are complete.", then Next.js ready; `/api/health` answered `{"status":"ok"}` 2 s after start. `kely_schema_migration` holds `001_kely.sql` only.
   - Cloud runtime needs an HTTPS `KELY_BASE_URL`, so the test used `https://kely.test` behind a local TLS front that appends `X-Forwarded-For`, with Chromium resolving `kely.test` to it. The landing served 200 (39 KB).
   - Headless guest walkthrough (`basecamp.com`): landing site field → brand page → brand check confirmed → idea → three questions → "Use the story" → first render → edit (gap filled, "Save and redraw the slides") → "Ready for LinkedIn." → downloads PNG 99,676 B, PDF 78,683 B, caption 338 B, all 200.
   - Memory: 55 MiB idle after start, 219 MiB after the walkthrough, 98 MiB after the restart.
   - After `docker restart` the same post page loaded and all three exports downloaded again with the same sizes (bytes come from `studio_asset_blob`).
   - The container, the image and the database were removed afterwards.
3. **Local dev server** (`studio-dev.mjs --guest`, canned, database `kely`): the same walkthrough passed (PNG 96,050 B, PDF 81,805 B, caption 338 B), and after a server restart the exports downloaded again. Five local guests were used, so the local hourly guest limit is reached until about an hour after the run.
4. **Review**: see "Reviewer" below.

Not verified: a real Render deploy, Neon, the Render proxy's `X-Forwarded-For`, live model calls, timings at 0.1 CPU (this run used 0.5; `deploy-shell.md` has the 0.1 CPU numbers).

## Reviewer

The `studio-reviewer` agent compared HEAD with the working tree on eight points and found no regression; it re-ran `verify.sh --integration` with the same results.

1. **Auth**: the auth route changed only in its import; sign-up gate, guest flag, existing-session check, host and origin checks, cloud path allowlist and body cap are identical. Every `/api/studio` route still answers 401 without a session.
2. **Boundary and runtime settings**: `request-boundary.ts` unchanged; `runtime-settings.ts` lost only the storage block. The two removals from `config.ts` never protected studio: the database-URL rewrite touched only Supabase pooler URLs, and the import-time provider-mode check gated September's provider.
3. **Rate limits**: `rate-limit.ts` is identical to HEAD's `beta-access.ts`, and the same limits apply in the same places (sign-in per email, per client and global; studio writes per user in the cloud).
4. **Spend guard**: `spend.ts` and `openai.ts` unchanged; `openai.ts` is still the only path to a model.
5. **Owner scoping**: `store.ts` and `guest.ts` unchanged.
6. **Interrupted-step sweep**: runs on the first studio request from `api.ts`, unchanged. HEAD's cloud start never called it; it ran September reconcilers only.
7. **Schema check**: `schema-ready.ts` unchanged and still called on start; a failure stops Next.js from starting. Catalogs of `kely` (from `001_kely.sql`) and `kely_revival` (001–029) match for all 14 tables, triggers and function bodies, except the two intended differences above.
8. **Site fetching**: the address checks and pinned lookup in `brand/net.ts` match HEAD's `source-acquisition.ts` line for line; redirect rechecks and limits are untouched. `pageText` keeps the old title and text caps. One cosmetic difference: it uses `site.ts`'s entity decoder, so `&amp;nbsp;` becomes a space rather than the literal `&nbsp;`.

Residual note: a database that already holds the old 001–029 chain cannot be reused. The schema check refuses it, and a migrate on start would try to create the tables again. The Neon database `kely` is empty, so this does not affect the deploy. Locally, use `kely`, not `kely_revival`.

## Left in place

- **`beta_rate_limit`**: the table's name is historical; renaming was out of scope (the brief forbids table renames).
- **`.gitignore`** still lists old paths (`docs/reports/`, `docs/delivery.md`, `docs/design/`, `design-qa.md` and others). They keep Robert's untracked notes out of `git status`; removing them would surface those files.
- **Untracked files** in `docs/` (about twenty September notes), `output/` and `.claude/worktrees/studio-design-cb3251` (an old worktree) are Robert's and were not touched.
- **Dated reports** in `docs/studio-reports/` and `docs/design-research/notes/current_interface.md` keep their history (`kely_revival`, `revival/studio`, migration numbers); each now opens with a one-line note pointing here. `reports/` and `research_notes/` are research and were left as written.
- **Docker container `kely-beta-runtime-qa`** on this machine is from an earlier session; not mine, left running.
- **Cloud accounts**: email sign-up is always closed in the cloud and operator access was part of the removed code, so every cloud account, Robert's included, is a guest.

## `.claude/` changes

The brief asked for the agent setup to be rewritten. Eleven files were changed through the shell before a PreToolUse hook refused the next edit ("this session only shares the folder, so it can't edit them"): `agents/studio-reviewer.md`, `rules/docs.md`, `rules/studio.md`, `skills/check-spend/SKILL.md` and `scripts/spend.sh`, `skills/local-db/SKILL.md`, `scripts/sql.sh` and `scripts/migrate-local.sh`, `skills/run-studio/SKILL.md`, `skills/session-brief/SKILL.md`, `skills/verify-change/scripts/verify.sh`. Each now points at the `kely` database and no longer mentions September, `kely_fixture`, `kely_revival` or `revival/studio`; `verify.sh` lost `--integration-all`. After the refusal no further `.claude` file was touched.

Still September: `.claude/skills/verify-change/SKILL.md`. The proposed replacement, the walkthrough script and the TLS front used above are in the shared notes folder under `clean-project-proposed/` (`verify-change-SKILL.md`, `walkthrough.mjs`, `tls-front.mjs`). They need someone allowed to edit `.claude/`.

## Environment the cloud service needs

Set by Robert (`sync: false`): `KELY_BASE_URL` (the service's exact HTTPS origin), `KELY_DATABASE_URL` (Neon database `kely`), `OPENAI_API_KEY`.

Generated by Render: `KELY_AUTH_SECRET`. Set by Render: `PORT`.

In `render.yaml`: `KELY_RUNTIME=cloud`, `KELY_MIGRATE_ON_START=true`, `KELY_STUDIO_GUEST=true`, `KELY_STUDIO_LIVE=false`, `KELY_STUDIO_SPEND_CAP_USD=5`, `KELY_STUDIO_OWNER_CAP_USD=0.5`, `KELY_STUDIO_ASSET_STORE=db`, `KELY_STUDIO_TOTAL_MAX_MB=600`, `KELY_STUDIO_SITE_RENDER=false`, `KELY_STUDIO_RENDER_NO_SANDBOX=true`, `KELY_STUDIO_RENDER_DEADLINE_S=180`, `KELY_STUDIO_RENDER_WARM_S=600`.

Nothing else is needed: no storage, worker, budget or provider variables. The deploy steps are in `docs/studio-deploy.md`.
