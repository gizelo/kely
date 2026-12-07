# Studio in the cloud: what it takes

Analysis of 2026-11-19. Nothing was deployed, migrated or changed in the cloud. Web facts carry their source and the date they were read (all on 2026-11-19); anything not confirmed is marked **unverified**. Raw research notes: `side-session-notes/…/studio-deploy-web-research.md` (outside the repo).

## Status on 2026-12-07

Measured and partly built since this analysis; details in `docs/studio-reports/deploy-shell.md`. Where that report and this file disagree, the report is newer.

- **Render Free can carry studio in a "lite" configuration.** Next.js plus a 6-slide render peaked at 298–308 MiB of 512 at 0.1 CPU. Cold renders take 72–84 s, so `render.yaml` raises the render deadline to 180 s and keeps the renderer warm for 10 minutes (about 45–50 MiB). Idle use is 62–64 MiB.
- **Site reading in a browser does not fit 512 MB** (OOM-killed at 0.5 CPU, 777 MiB on 2 GB). In the cloud it is static fetch only (`KELY_STUDIO_SITE_RENDER=false`).
- **The Chromium sandbox does not start under Docker's default seccomp profile**, so section 1 item 4 does not hold as written. Site reading stays sandbox-only. Only the slide renderer may run unsandboxed, behind `KELY_STUDIO_RENDER_NO_SANDBOX=true`.
- **Asset bytes go to Postgres** (`KELY_STUDIO_ASSET_STORE=db`, migrations 028 and 029), with a 600 MB total and a per-owner byte ceiling, instead of Supabase Storage. A measured post averages 0.70 MB, not 10–20 MB: exports are built on request and never stored.
- **Migrations run at startup** with `KELY_MIGRATE_ON_START=true`, so Free needs no manual `migrate.ts` (checklist step 14).
- Done in code: checklist steps 1, 2 (except the Playwright upgrade), 4 and 7. Step 3 is done with Postgres instead of Supabase.

## Summary (2026-11-19)

**Can the current free setup carry studio as it is? No.** Four blockers:

1. **Memory.** Render Free gives 512 MB RAM and 0.1 CPU. Studio runs headless Chromium twice: once to read the brand's real website with JavaScript on (`brand/site.ts`, 1440×900 viewport, scrolling), and once to render slides (`visual/renderer.ts`). Next.js alone takes roughly 150–250 MB. A real-site Chromium page commonly peaks at 400–700 MB. That will OOM-kill the instance.
2. **No browser in the image.** The Dockerfile has no Chromium binary and none of its system libraries.
3. **Migrations do not run on Free.** `preDeployCommand` is a paid-only feature. On Free, 019/020 would never be applied, and `cloud-start.ts` refuses to start ("Database migration is missing").
4. **Asset bytes go to an ephemeral disk.** On Free, every restart, deploy or spin-down wipes them.

Blockers 2–4 are free to fix. Only memory costs money.

**Cheapest arrangement I expect to work reliably: about USD 25/month.** That is Render web service `1c-2g` (1 CPU, 2 GB, the former "Standard", $25) on the Hobby workspace plan ($0), plus Neon Free and the existing Supabase storage project (free tier, **unverified**). It needs these code changes:
- Chromium installed in the image.
- Asset bytes moved to Supabase Storage.
- The September worker switched off.
- Live model calls limited to an allowlist of accounts.

**Cheaper options exist, but each needs a measurement first:**
- **$7/month:** `0.5c-512mb` Starter. Same 512 MB as Free, but with more CPU, pre-deploy and no spin-down. It needs website reading switched to static-only in the cloud.
- **$0/month:** Free, with both Chromium uses moved to a hosted browser (Browserless free tier). This needs a new third-party account and sends site HTML and slide content to that vendor.

Before paying for anything, run the local measurement in checklist step 1. It decides between $0, $7 and $25 at no cost.

## 1. Slide rendering (and site reading): Chromium in production

### What the code does today

- `visual/renderer.ts` launches one shared Chromium. It renders slides one page at a time through a queue, closes the browser after 60 s idle, and routes every request to in-memory resources.
- `brand/site.ts` launches a **separate** Chromium for each brand analysis, with JavaScript enabled on the brand's real site. Every request goes through `SafeFetcher`, with a 110 s reading budget and up to 5 pages.
- If a slide render and a brand analysis overlap, there are two browsers in memory at once.
- Both files load Playwright from `@playwright/test` at run time, which is a devDependency.
- The Dockerfile's build stage installs dev dependencies (no `NODE_ENV` is set there), and the runtime stage copies the whole `/app`. So the npm package is already in the image, but no browser binary and no system libraries are.

### What must change in the image and dependencies

1. **Move the dependency.** Put `playwright` (or `playwright-core`) in `dependencies` and import it instead of `@playwright/test`.
   - Playwright docs say the `playwright` package is enough for library use, and that it does not download browsers on install ([playwright.dev/docs/library](https://playwright.dev/docs/library), read 2026-11-19).
   - `@playwright/test` can stay for tests.
2. **Install the browser and its libraries in the runtime stage,** as root, before `USER node`, at the version pinned in the lockfile:
   ```dockerfile
   ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
   RUN node_modules/.bin/playwright install --with-deps --only-shell chromium \
     && rm -rf /var/lib/apt/lists/*
   ```
   - `--only-shell` installs only `chromium-headless-shell`. Both call sites launch with `headless: true`, which uses that shell by default ([playwright.dev/docs/browsers](https://playwright.dev/docs/browsers), read 2026-11-19).
   - The official images are Ubuntu-only. Playwright documents the `FROM node:…-bookworm` + `playwright install --with-deps` pattern for Debian and asks you to pin the browser to the package version ([playwright.dev/docs/docker](https://playwright.dev/docs/docker), read 2026-11-19).
3. **Add an init process** (`tini` or `dumb-init`).
   - Render does not let you pass `docker run --init` or `--ipc=host`. Chromium child processes are reparented to PID 1 (`node scripts/cloud-start.ts`), which does not reap zombies.
   - Playwright already passes `--disable-dev-shm-usage`, so the small `/dev/shm` is handled ([chromiumSwitches.ts](https://raw.githubusercontent.com/microsoft/playwright/main/packages/playwright-core/src/server/chromium/chromiumSwitches.ts), read 2026-11-19).
4. **Keep running as `node` (non-root)** so the Chromium sandbox stays on. *(2026-12-07: under plain Docker the sandbox fails even as `node`, because the default seccomp profile blocks user namespaces. See the status above.)*
   - Playwright says running as root disables the sandbox, and that untrusted content should run under a non-root user ([playwright.dev/docs/docker](https://playwright.dev/docs/docker), read 2026-11-19).
   - **Unverified:** whether Render's container runtime allows the user namespaces the sandbox needs. If launch fails with "No usable sandbox", do **not** silently add `--no-sandbox` for site reading. See section 8.
5. **Upgrade Playwright before exposure.**
   - The lockfile pins 1.63.0. The latest is 1.65.1 (released 13 Nov, Chromium 159) ([GitHub releases](https://github.com/microsoft/playwright/releases), [npm](https://registry.npmjs.org/playwright/latest), read 2026-11-19).
   - Site reading runs untrusted JavaScript, so the browser should be current.
6. **The templates stay in place.** `renderer.ts` reads templates and fonts from `src/server/studio/visual/` through `process.cwd()`, and the runtime image contains `src/`, so this keeps working. `fontconfig` is already installed.

### Cost in image size and memory

| Item | Figure | Source |
|---|---|---|
| Chromium headless shell download | about 278 MB (versus about 597 MB with full Chromium) | [issue, 2026-11-04](https://github.com/SantaClaas/week-budget-planner/issues/25), read 2026-11-19 |
| Chromium on disk | about 281 MB | [playwright.dev/docs/browsers](https://playwright.dev/docs/browsers), read 2026-11-19 |
| Full Chromium plus headless shell plus apt deps | +1.42 GB uncompressed | [PR, 2026-09-25](https://github.com/shamubernetes/containers/pull/2472), read 2026-11-19 |
| Shell only plus deps (estimate) | roughly +0.5–0.8 GB | **unverified**, extrapolated from the two rows above |
| Chromium peak on real sites (driver plus browser) | about 706 MB | [datawookie, 2025-06-06](https://datawookie.dev/blog/2025/06/playwright-browser-footprint/), read 2026-11-19 |
| Screenshot service on Render 512 MB | OOM-killed about once a minute. Chromium peak went from 422 to 229 MB after disabling site isolation, capping the JS heap and other fixes. Node alone used about 190 MB. | [PR merged 2026-10-26](https://github.com/angelcreative/mockup/pull/10), read 2026-11-19 |

Render does not publish an image size limit (**unverified**: none found).

### Can Render Free carry it?

- **Limits:** 512 MB, 0.1 CPU, spins down after 15 minutes without inbound traffic, about one minute to spin up, 750 instance-hours a month, ephemeral filesystem, may be restarted at any time ([render.com/docs/free](https://render.com/docs/free), [compute plans](https://render.com/docs/compute-plans.md), read 2026-11-19).
- **Over 512 MB:** the service is killed and restarted ([Render community](https://community.render.com/t/out-of-memory-error/1985), search snippet only, **unverified** in full).
- **Slide rendering alone** uses one page, local fonts and no third-party JavaScript. It *might* fit next to Next.js in 512 MB. On 0.1 CPU, a 6-slide render takes two screenshots per slide plus a sharp contrast pass, so it will be slow; I estimate tens of seconds (**unverified**).
- **Site reading** loads arbitrary real websites with JavaScript and is the part that will not fit.

**Verdict:** not on Free as built.

### Alternatives

| Option | Monthly | What changes | Trade-offs |
|---|---|---|---|
| **A. Render `1c-2g` (2 GB, 1 CPU)** (recommended) | $25 | Image changes above only | Zero architectural change. It is always on, so it stops the Free spin-down and no longer burns the 750 free hours. The first paid plan with more than 512 MB ([pricing](https://render.com/pricing.md), [plan rename 2026-08-26](https://render.com/docs/compute-plans-update.md), read 2026-11-19). |
| **B. Render `0.5c-512mb` (Starter)** | $7 | Image changes, plus a cloud flag that reads sites with static fetch only (`analyzeSite` already supports `render: false`), plus Chromium tuning (no site isolation, JS heap cap, browser closed after each render) | Same RAM as Free. Brand analysis loses computed styles and logo detection from the rendered page, so brand kits get weaker. Still at risk of OOM. You get 0.5 CPU, pre-deploy and no spin-down. |
| **C. Free plus hosted browser (Browserless)** | $0 | `chromium.connectOverCDP(KELY_BROWSER_WS)` behind an env var in both launch sites. Request interception (`route`) still runs in our process, so `SafeFetcher` stays the only network path (**unverified** for Browserless specifically). | Free tier: 1,000 units a month (1 unit = 30 s), 2 concurrent browsers, 2-minute session cap, paused when exhausted ([pricing](https://www.browserless.io/pricing), [units](https://docs.browserless.io/overview/unit-consumption), read 2026-11-19). That is roughly 100–200 brand analyses plus renders a month (estimate). It needs a new vendor account. The vendor sees brand site HTML, slide text and logos. Site reading (110 s budget) is close to the 2-minute cap. Migrations still need a manual run (section 4). |
| D. Cloudflare Browser Rendering | $0 (10 browser-minutes a day) or $5+ | REST `/screenshot` with raw `html` would fit slide rendering only. Site reading would need a rewrite onto Workers. | Rate limit of 1 REST request per 10 s on Free. It cannot route through `SafeFetcher` ([pricing](https://developers.cloudflare.com/browser-rendering/platform/pricing/), [limits](https://developers.cloudflare.com/browser-rendering/platform/limits/), read 2026-11-19). Too much rework. |
| E. `@sparticuz/chromium` | — | A smaller binary (about 131 MiB uncompressed) | Mainly shrinks the image, not RAM. Its README asks for at least 512 MB and recommends 1,600 MB or more ([repo](https://github.com/Sparticuz/chromium), read 2026-11-19). It does not solve the problem. |
| F. satori + resvg (no browser) | — | Rewrite of templates and measurement | No `@font-face`; layout is "not guaranteed" to match a browser ([satori](https://github.com/vercel/satori), read 2026-11-19). The slide checks (overflow, contrast against real pixels) depend on browser layout. A rewrite, not a deploy task. |

**Recommendation: A.** Run the local measurement first (checklist step 1). If peak RSS with slide rendering *and* site reading stays under about 450 MB at 0.1 CPU, Free or B are worth trying. I expect it will not.

## 2. Asset storage

Studio writes slides, uploads, site logos and exports to `.local/studio-assets/` (`store.ts`, `createAsset`/`readAssetBytes`). On Render that directory is wiped on every deploy, restart and spin-down ([render.com/docs/free](https://render.com/docs/free), read 2026-11-19).

The rows in `studio_asset` would survive, but the bytes would not, so `readAssetBytes` would throw and exports would break.

| Option | Cost | Code change | Trade-offs |
|---|---|---|---|
| **Supabase Storage via `KELY_STORAGE_*`** (recommended) | $0 on its free tier (limit **unverified**, check the dashboard) | **Medium.** `store.ts` gets a byte backend: disk locally, object storage in the cloud. Reuse `SupabaseObjectTransport` and change three things: (1) the `Content-Type` is no longer hardcoded to `image/png`; (2) studio keys get their own validation, for example `studio/<uuid>.<ext>` with the existing `STORAGE_KEY` regex, because `storageName()` only accepts `.png`; (3) a separate studio byte ceiling instead of the September `cloud_storage_quota`, which is 200 MB **shared** with the old app. | Works on every plan, including Free. It is already provisioned, and cloud config **requires** these variables anyway (`runtime-settings.ts`). Bytes go out of Render to Supabase, which adds latency per slide. Write order: put the object, then insert the row. A crash between the two leaves an orphan object, which is harmless and can be cleaned later. **Unverified:** Supabase may pause free projects after a period of inactivity; check the project state. |
| Render persistent disk | $0.25/GB a month, paid instance only ([disks](https://render.com/docs/disks), [pricing](https://render.com/pricing.md), read 2026-11-19) | **None.** Set `KELY_STUDIO_ASSET_ROOT=/var/data/studio-assets` and mount a disk. | Not available on Free. It disables zero-downtime deploys, multiple instances and a custom shutdown grace period. Backups are tied to Render (snapshot policy **unverified**). It is the simplest stopgap if you choose A. |
| Postgres `bytea` | $0, inside Neon's 1 GB | Medium (a `studio_blob` table) | Neon Free has 1 GB of storage per project and 5 GB of egress a month ([neon.com/docs/introduction/plans](https://neon.com/docs/introduction/plans), read 2026-11-19). |

Rough sizing for the Postgres row (my estimate, not measured): a 1080×1350 PNG is about 0.5–1.5 MB, and a post with 6 slides, a re-render and PDF/ZIP exports is about 10–20 MB. So 1 GB holds about 50–100 posts, and it competes with the September data. Every asset read also costs compute time. Not recommended.

**Recommendation:** Supabase Storage with its own `studio/` prefix and ceiling. If you choose A and want to ship before that code exists, a 1 GB Render disk costs $0.25 a month and needs no code. Keep the disk-backed path for local development either way.

## 3. Long steps (analyze, generate, render)

Today these steps run as an in-process promise after the response is sent (`background.ts`), and the client polls `GET posts/:id`.

### What happens on Render

- **Spin-down (Free):** only *inbound* traffic resets the 15-minute idle timer; outbound calls to OpenAI or the database do not ([render.com/docs/free](https://render.com/docs/free), read 2026-11-19).
  - While the studio tab is open, its polling is inbound traffic, so the instance stays up.
  - If Robert closes the tab, a step has 15 minutes from the last request before spin-down. That is enough for the current steps.
- **Restarts:** Render "might restart a Free web service at any time" (same page). An OOM kill (section 1) is the likeliest cause. The promise dies.
- **Deploys:** zero-downtime. The new instance starts, and the old one gets SIGTERM 60 s later, then SIGKILL after 30 s by default, configurable up to 300 s with `maxShutdownDelaySeconds` ([render.com/docs/deploys](https://render.com/docs/deploys), read 2026-11-19).
  - `cloud-start.ts` stops only pg-boss on SIGTERM. A studio step running in Next.js is cut off.
  - **Unverified:** whether spin-down sends SIGTERM with the same grace period.

### What the existing handling does

- A brand or post left `analyzing`, `generating` or `rendering` for more than 10 minutes is marked `failed`/`interrupted` the next time it is read. The user can start the step again. Nothing retries on its own.
- A model call in flight stays `pending` in `studio_spend` and keeps its worst case against the cap forever. That is conservative and correct: an unknown outcome may have been billed.
- So every interruption reduces the remaining cap by that call's worst case.

### Is it enough for an MVP? Yes, for Robert testing alone, with two cheap fixes

1. **Heartbeat (free).** The 10-minute rule looks only at `updated_at`, and nothing touches it between sub-steps.
   - Generation is a chain: angles → filter → 3 drafts → critique → rewrite. The OpenAI timeout is 600 s per call (`openai.ts`).
   - A slow but healthy run can pass 10 minutes. The next poll then marks it `interrupted`, and the final `updatePost(..., ["generating"])` is refused. The work is lost, but the money was spent.
   - Fix: touch `updated_at` after each sub-step, or raise the threshold above the step's real worst case.
2. **Make interruptions visible (free).** The UI already explains `interrupted`. Also show how much cap is held by `pending` or `unknown` calls (`GET spend` already returns `pendingUsd`).

A durable job queue (pg-boss, which the September app already runs) is the right long-term answer, but it is not needed for a private MVP.

## 4. Database

### Cloud state, read-only, 2026-11-19

- **Neon project:** `kely-beta` (`twilight-band-72198345`), AWS eu-central-1, Postgres 17, plan `free_v3`, 1 GB branch size limit, compute fixed at 0.25 CU.
- **Activity:** compute was last active on **2026-09-22**, with zero compute in November. So no running service has touched this database for about two months.
- **Not checked:** I did not run SQL, so I could not confirm which migrations are applied. `CLAUDE.md` says 011–018 reached "the cloud database". That this means `kely-beta` is **unverified**.
- **Render:** not inspected. The Render tool needs a workspace to be chosen, and I did not pick one.

### How 019 and 020 reach Neon

- `render.yaml` declares `preDeployCommand: node --import tsx scripts/migrate.ts`. Render documents pre-deploy commands only for **paid** web services, private services and workers ([render.com/docs/deploys](https://render.com/docs/deploys), read 2026-11-19).
  - On Free it does not run, which matches the September runbook's manual "apply and verify the schema" step.
  - On a paid plan it runs on a separate instance before each deploy, with a 30-minute timeout.
- `migrate.ts` applies every pending file in **one transaction** under an advisory lock and records a sha256 for each file. `cloud-start.ts` then refuses to start if any file is missing or its hash differs.
- **Free path:** Robert runs `migrate.ts` himself from his machine, with `KELY_DATABASE_URL` pointed at Neon, before the deploy.
- **Paid path:** the pre-deploy command does it.

### Risk to September data: low

- 019 and 020 only create `studio_*` tables, indexes and triggers on those tables. Their foreign keys point to `"user"(id)`. They alter no September table.
- The real risks:
  1. **Hash freeze.** 019 and 020 are uncommitted and other agents are still editing them. After they are applied to Neon, any edit makes startup refuse ("checksum differs") until it is fixed by hand. Freeze them before the first cloud apply; every later change goes into `021_…`.
  2. **Unknown base state.** If the cloud database is missing an earlier file or has a different hash for one, the transaction rolls back cleanly and nothing is half-applied. Check first: `SELECT name, sha256 FROM kely_schema_migration`. That is read-only, but it is Robert's call; I ran no SQL.
  3. **Rehearse on a branch.** Neon Free allows 10 branches and has a 6-hour restore window ([plans](https://neon.com/docs/introduction/plans), read 2026-11-19). Create a branch from `main`, apply 019/020 there, start the image against it, then apply to `main`.

### Neon quota trap

- Neon Free gives 100 CU-hours per project per month and suspends compute when they run out. It scales to zero after 5 idle minutes ([plans](https://neon.com/docs/introduction/plans), [scale to zero](https://neon.com/docs/introduction/scale-to-zero), read 2026-11-19).
- The September worker polls pg-boss every second and runs a repair query every 15 s (`worker.ts`), so it never lets Neon idle.
- On Free Render this is masked because the instance sleeps.
- On an always-on paid instance, 0.25 CU × about 730 h is about 182 CU-hours, so Neon is suspended around day 16 of the month (inference from the figures above).
- **A studio deploy on a paid plan must not start the September worker.** See section 7.

## 5. Configuration and secrets

| Variable | Value in the cloud | Notes |
|---|---|---|
| `KELY_RUNTIME` | `cloud` | Already set. It turns on secure cookies, single-origin checks and studio's own `config.cloud` paths. |
| `KELY_BASE_URL` | The exact HTTPS origin, for example `https://kely-beta.onrender.com` | `runtime-settings.ts` accepts exactly one origin. `allowedLocalHost` checks the `Host` header and `allowedRequestOrigin` checks `Origin` against it. A custom domain later **replaces** it: only one origin works at a time. |
| `KELY_DATABASE_URL` | Neon URL (secret) | Already declared. Studio's spend guard uses transaction-scoped advisory locks, which work through Neon's transaction pooler; session locks would not ([pooling](https://neon.com/docs/connect/connection-pooling), read 2026-11-19). |
| `KELY_AUTH_SECRET` | Generated, at least 32 characters | Already declared. |
| `KELY_STORAGE_URL`, `KELY_STORAGE_SERVICE_KEY`, `KELY_STORAGE_BUCKET` | Existing Supabase project | Already **required** by `runtimeSettings` even if studio does not use them. With the section 2 change they hold studio bytes too. The service key is a full-access secret. |
| `KELY_PROVIDER_MODE` | `fixture` (keep) | Controls the September pipeline only. Studio never reads it. With `fixture`, `cloud-start.ts` skips the September budget-ledger checks, so they cannot block a studio deploy. |
| `KELY_LIVE_ENABLED` | `false` (keep) | Same. `true` without `openai` mode makes `config.ts` throw at import, which takes down studio too. |
| `KELY_BUDGET_DESTINATION` | Unchanged | Used only in `openai` mode. Harmless. |
| `OPENAI_API_KEY` | Robert's key (secret, `sync: false`) | New. Read at call time by `studio/openai.ts`. The September code sees it too, but in fixture mode it makes no calls. |
| `KELY_STUDIO_LIVE` | `false` for the first deploy, `true` after the smoke test | Without it every step returns labelled canned output at $0. |
| `KELY_STUDIO_SPEND_CAP_USD` | Set explicitly; see the note below | The guard sums **this database's** `studio_spend`. |
| `KELY_STUDIO_SIGNUP` | Do not set | Ignored in the cloud: `studioSignupEnabled()` returns false whenever `KELY_RUNTIME=cloud`, and the auth route then answers 403. |
| `KELY_STUDIO_ASSET_ROOT` | Only with the Render-disk option | The disk mount path. |
| `PLAYWRIGHT_BROWSERS_PATH` | `/ms-playwright` | Image-level `ENV`, not a dashboard secret. |
| New (section 6) | `KELY_STUDIO_LIVE_EMAILS`, `KELY_STUDIO_OWNER_CAP_USD` | Proposed. |
| `KELY_WORKER_ENABLED` | `false` | Done 2026-12-07. The image then runs only the startup checks and starts Next.js directly. |
| `KELY_MIGRATE_ON_START` | `true` on Free | Done 2026-12-07. Applies pending migrations under the migration lock before the schema check. |
| `KELY_STUDIO_ASSET_STORE` | `db` | Done 2026-12-07. `disk` (default) keeps `KELY_STUDIO_ASSET_ROOT`. |
| `KELY_STUDIO_TOTAL_MAX_MB`, `KELY_STUDIO_OWNER_MAX_MB` | `600`, unset | Done 2026-12-07. Byte ceilings over all asset kinds; the owner ceiling defaults to 40 MB in guest mode. Nothing is pruned. |
| `KELY_STUDIO_RENDER_NO_SANDBOX` | `true` | Done 2026-12-07. Slide renderer only; off by default. |
| `KELY_STUDIO_SITE_RENDER` | `false` | Done 2026-12-07. Static fetch only. |

**Spend cap note:** local `kely_revival` and the cloud database each keep their own ledger, and each defaults to $7. Together they could commit $14 against a prepaid balance of about $8.
- Until Robert tops up, split the cap explicitly. For example, cloud `KELY_STUDIO_SPEND_CAP_USD=4` and local `3`, or set the local cap to `0` while the cloud is live.
- The cap must also leave room for worst-case holds from interrupted calls (section 3).

## 6. Access and spend safety

### Current state

- **Sign-up in the cloud is already closed in code.** `studioSignupEnabled()` returns false whenever `KELY_RUNTIME=cloud`, `auth.ts` sets `disableSignUp`, and the auth route returns 403 for `/api/auth/sign-up/email`.
- **So the "open sign-up" risk is not live.** It would become live only if someone weakened that check.
- **The remaining risk:**
  - Any existing account in the cloud database could sign in at `/studio`. That includes September testers and accounts created through invite links or `operator:access`.
  - With `KELY_STUDIO_LIVE=true`, such an account spends from the one global cap.
  - Any user with a session can also make the server open arbitrary public websites (site reading).

### Smallest safe arrangement for a private MVP

1. **Keep sign-up closed in the cloud.** Create accounts with the existing `operator:access create` script.
   - It requires cloud config and writes to the cloud database, so Robert runs it from his own machine with the cloud environment loaded.
   - Render Free has no shell ([render.com/docs/free](https://render.com/docs/free), read 2026-11-19).
2. **Allowlist for live calls (code, about 20 lines plus one test).** `KELY_STUDIO_LIVE_EMAILS=robert@…,tester@…`.
   - In `openai.ts`, before `reserveSpend`, look up the owner's email. If it is not listed, return the canned output, or refuse with a clear message.
   - Better: gate the whole `/api/studio` router and the `/studio` pages on the same list, so other accounts cannot trigger site reading or rendering either.
   - Calls without an owner (`ownerId: null`, evals) stay local-only.
3. **Per-owner cap (code, about 10 lines plus one test).** `KELY_STUDIO_OWNER_CAP_USD`, for example `2`.
   - Inside the same advisory-locked transaction in `reserveSpend`, also sum `studio_spend` for `owner_id` and refuse above the owner cap.
   - The global cap stays as the hard ceiling.
4. **A hard ceiling at OpenAI as well (manual, free).** In the OpenAI dashboard, create a project key used only by the cloud and set that project's monthly budget or limit.
   - The prepaid balance is already the absolute ceiling.
   - **Unverified:** current OpenAI project-budget behaviour; check the dashboard.

Invite links (`beta-access.ts`) are not needed for one or two testers.

## 7. Coexistence with the September app

- **Routing:** no conflict. Studio is under `/studio` and `/api/studio/*`, and the September app stays at `/`. Both share Better Auth, so one account works in both.
  - Optional: redirect `/` to `/studio` for the MVP, so testers do not land in the fixture-mode September UI.
- **`cloud-start.ts` order:** schema check → private storage reconciliation → budget checks (only in `openai` mode) → `startWorker()` → `next start`.
  - **Schema check:** blocks until 019/020 are applied (section 4).
  - **Storage reconciliation:** touches Supabase only if September `private_object` rows are pending or unlinked. A paused or broken Supabase project blocks startup only in that case.
  - **Budget checks:** skipped while `KELY_PROVIDER_MODE=fixture`, so the September ledger and transfer gates do not block studio.
  - **`startWorker()`:** runs pg-boss with one-second polling. It does not block, but it keeps Neon awake (section 4) and costs memory.
    - **Proposed:** `KELY_WORKER_ENABLED=false` makes `cloud-start.ts` skip it. A small code change; the September UI then cannot run its fixture jobs, which is acceptable for a studio MVP.
- **Build:** `next build --webpack` compiles studio together with everything else. A type or build error in any in-progress studio file breaks the whole image.
  - Deploy only a committed revision that passes `tsc --noEmit` and the tests.
  - `autoDeploy: false` is already set; keep it.
- **`render.yaml` itself:**
  - `plan: free` must change if you choose A or B.
  - Add `OPENAI_API_KEY` and the studio variables with `sync: false`.
  - `preDeployCommand` only takes effect on a paid plan.
- **Source:** the Render service deploys from `github.com/gizelo/kely`. Most of studio is still uncommitted, so nothing reaches the cloud until Robert commits and pushes.

## 8. Security items to review before exposure

1. **Fetching user-supplied site URLs** (`brand/net.ts`, `brand/site.ts`).
   - Already in place: HTTPS only on port 443, no credentials in the URL, blocked internal TLDs, DNS resolved once and pinned for the connection, private, link-local, CGNAT and IPv4-mapped IPv6 ranges refused (`isPublicAddress`), every redirect re-checked, size limits, timeouts. In the browser, every request is intercepted and refetched through `SafeFetcher`, and WebSockets and non-proxied WebRTC UDP are blocked.
   - Before exposure:
     - Re-test from **inside the Render container** against `169.254.169.254`, `[::ffff:127.0.0.1]`, IPv6 ULA (`fd00::/8`) and Render private-network hostnames (`<service>:10000`, `*.internal`).
     - Confirm Chromium does no DNS prefetch or preconnect of its own while routes are intercepted.
     - Upgrade Playwright/Chromium (section 1).
     - Confirm the Chromium sandbox actually runs on Render. If it cannot, turn off rendered site reading in the cloud and use static fetch only, rather than running untrusted JavaScript in an unsandboxed browser.
     - Limit site reading to allowlisted accounts (section 6) so the server cannot be used as a crawler.
2. **Uploads** (`brand/images.ts`).
   - Already in place: 10 MB cap, sharp `limitInputPixels` of 40 MP, an element and attribute allowlist for SVG.
   - Before exposure:
     - Re-check the SVG sanitiser against `<use href>`/`xlink:href`, `<style>` with `url()`, `<foreignObject>`, `<image>` and entity tricks.
     - Lower the pixel limit on a 512 MB plan: 40 MP of raw RGBA is about 160 MB on top of Chromium.
3. **Serving assets** (`api.ts` `file()`).
   - Already in place: owner-scoped lookup, sha256 and size verified on read, `private, no-store`, `nosniff`, a sandbox CSP on SVG, `attachment` disposition on exports.
   - With Supabase, keep proxying through `/api/studio/assets/:id`. Never hand out object URLs or signed URLs, and never expose the service key to the client.
   - `GET posts/:id/export` writes an export asset, which is a side effect on GET. It is low risk, but it is exempt from the origin check on non-GET requests and from the write rate limit.
4. **Model output.**
   - Every response is strict JSON validated with zod.
   - Slide text reaches the page only through `textContent` (`templates/page.js`).
   - The renderer blocks every network request except in-memory resources, so injected text from a fetched site cannot load anything.
   - Final text is rendered by React, which escapes it.
   - Keep the rule that the model never emits URLs, HTML or CSS.
5. **Operational.**
   - Logs carry no bodies or keys (already true).
   - Rotate `KELY_AUTH_SECRET` if the September beta ever shared it.
   - The OpenAI key should be a dedicated, budget-limited project key (section 6).

## Checklist

Ordered. **Free** means no money; **paid** means a recurring charge. Code items need Robert's "да" before implementation and commits.

1. **Done 2026-12-07.** **[free, manual and local]** Measure before choosing a plan.
   - Build the image with the section 1 changes and run it locally with `docker run --memory=512m --cpus=0.1` against a local database.
   - Analyze a JavaScript-heavy brand site and render a 6-slide post. Record peak RSS and timings with `docker stats`.
   - Under about 450 MB means Free or B is viable; above it means A.
2. **Done 2026-12-07, except the 1.65 upgrade.** **[free, code]** Dockerfile: Playwright in `dependencies`, `playwright install --with-deps --only-shell chromium` in the runtime stage, `tini`, still `USER node`. Upgrade to 1.65.x.
3. **Done 2026-12-07 in Postgres instead.** **[free, code]** Asset bytes to Supabase Storage under a `studio/` prefix with their own ceiling. Disk stays for local use.
4. **Done 2026-12-07.** **[free, code]** `KELY_WORKER_ENABLED=false` support in `cloud-start.ts`.
5. **[free, code]** Live-call allowlist (`KELY_STUDIO_LIVE_EMAILS`) and per-owner cap (`KELY_STUDIO_OWNER_CAP_USD`); gate `/studio` and `/api/studio` on the allowlist.
6. **[free, code]** Heartbeat for long steps (touch `updated_at` per sub-step).
7. **Done 2026-12-07; needed on Free too.** **[free, code, only for option B]** `KELY_STUDIO_SITE_RENDER=false` that makes site reading static-only, plus Chromium memory flags.
8. **[free, code]** Lower the upload pixel limit in the cloud; review the SVG sanitiser; add SSRF tests for the cases in section 8.1.
9. **[free, manual]** Freeze 019/020: no further edits, new changes go to `021_…`. Commit studio after review, with tests and `tsc` green.
10. **[free, manual, Robert]** In the Neon console, confirm `kely-beta` is the cloud database and read `kely_schema_migration`. Create a branch, run `migrate.ts` against the branch, and boot the image locally against it.
11. **[free, manual, Robert]** Check the Supabase project: not paused, bucket `kely-private` exists, free-tier storage limit.
12. **[free, manual, Robert]** OpenAI: a dedicated project key with a monthly budget. Decide how the cloud and local caps split the balance.
13. **[paid: $25/month for A, $7/month for B; free for C]** Render: choose the plan in `render.yaml`. Add `OPENAI_API_KEY`, `KELY_STUDIO_SPEND_CAP_USD`, `KELY_STUDIO_LIVE=false`, the allowlist and `KELY_WORKER_ENABLED=false` (all `sync: false` where secret). Confirm `KELY_BASE_URL`.
14. **[free, manual, Robert]** On Free, run `migrate.ts` against Neon `main` yourself; on paid, the pre-deploy command does it. Then deploy manually (`autoDeploy` stays off).
15. **[free, manual, Robert]** Create the account(s) with `operator:access create`. Smoke-test the whole flow with canned output: brand, post, render, export. Restart the service and confirm the assets are still there.
16. **[OpenAI spend, within the cap]** Set `KELY_STUDIO_LIVE=true` and run one real post. Check `GET /api/studio/spend` and the OpenAI dashboard against each other.
17. **[free]** Rollback: set `KELY_STUDIO_LIVE=false` to stop spending immediately. Code rollback only to an image whose migration set matches the database.

## Open questions for Robert

1. Budget: $25/month (A, reliable), $7/month (B, weaker brand analysis, OOM risk) or $0 (C, needs a Browserless account and sends brand data to that vendor)? Or should I wait for the step 1 measurement?
2. Which Render workspace and service hold `kely-beta`, and is it still deployed? Neon shows no database activity since 2026-09-22. Is the Render service suspended or deleted?
3. Is Neon `kely-beta` the database that has migrations 011–018 (as `CLAUDE.md` says), and do any September accounts or data there matter?
4. Is the Supabase storage project still active, and may studio use it (separate prefix and ceiling)?
5. Who besides you should be able to use the cloud studio, and with what per-person cap?
6. How should the roughly $8 OpenAI balance split between local and cloud until you top up?
7. Should `/` redirect to `/studio` in the cloud, and may the September worker be switched off there?
8. Custom domain now or later? Only one origin works at a time, so a later domain switch means changing `KELY_BASE_URL` and re-signing in.
