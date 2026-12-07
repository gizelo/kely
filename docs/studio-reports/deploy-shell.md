# Studio in a cloud container: build report

2026-12-07. The image was built and measured locally in Docker Desktop on Apple Silicon (linux/arm64, kernel 7.0 linuxkit, default seccomp profile, cgroup v2). Nothing was changed on Render, Neon, Supabase or GitHub. The image runs against a throwaway database `kely_deploy_test` on the local Postgres, in cloud runtime (`KELY_RUNTIME=cloud`), in canned mode. No model calls were made: spend $0.

Goal as of 2026-12-07 (Robert): studio runs as an ordinary online service on Render Free (512 MB, 0.1 CPU). Features that need paid capacity are switched off.

## Short answer

- **Render Free can carry studio in the "lite" configuration below.**
  - Peak memory is 308 MiB of 512 with a 6-slide render plus a site read.
  - Startup takes 53–57 s.
  - A 6-slide render takes 43–84 s (cold 72–84 s), too close to the 90 s render deadline. See "Open".
- **Reading a site in a real browser does not fit any 512 MB plan.** It peaked at 777 MiB on 2 GB and was OOM-killed at 512 MB.
  - It also cannot run sandboxed in a plain Docker container: see "Chromium sandbox".
  - In the cloud, site reading is static fetch only (`KELY_STUDIO_SITE_RENDER=false`).
- **Asset bytes now survive restarts.** They are stored in Postgres (`KELY_STUDIO_ASSET_STORE=db`), with per-owner and total byte ceilings.
- **Migrations can run at startup** (`KELY_MIGRATE_ON_START=true`), because Free has no pre-deploy command.

## What is limited on the free tier

For a non-technical reader:

1. **Kely reads the brand's website as plain text, not in a browser.**
   - On sites that draw themselves with JavaScript, Kely may miss the logo, the real brand colours and the fonts.
   - On such sites Kely then uses its default palette and type. The owner can upload a logo and change colours in the brand check.
   - If the site has almost no text without JavaScript, Kely says it "found too little" and asks for a few facts.
2. **Drawing the slides is slow.**
   - About 45 seconds to 1.5 minutes for a 6-slide post, against a few seconds on a paid plan.
   - Sometimes it runs out of time and asks to try again (see "Open", render deadline).
3. **The first visit after 15 quiet minutes takes about a minute.** The free server sleeps and has to wake up.
4. **Generated illustrations are off.** "With pictures" uses photos from the website and uploads. When there are none, the slides use Kely's drawn graphics.
   - Caveat: with live text on and images off, a planner may still ask for a new picture. That shows a labelled placeholder (see "Open").
5. **Each account has 40 MB for images and slides, and the beta as a whole has 600 MB.** When either is full, Kely says so plainly and stores nothing more.

## What changed

| File | Change |
|---|---|
| `Dockerfile` | The runtime stage installs `chromium-headless-shell` with its system libraries at the Playwright version in the lockfile (`playwright install --with-deps --only-shell chromium`, `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`). It adds `tini` as PID 1 and still runs as `USER node`. `node_modules` is copied before the browser layer, so the browser layer stays cached until the lockfile changes. `.next/cache` is dropped. With `KELY_WORKER_ENABLED=false` the start command runs only the startup checks and then `exec`s Next.js, so no launcher process stays in memory. |
| `.dockerignore` | Also excludes `output/`, `outputs/`, `work/`, `reports/`, `research_notes/`, `.pnpm-store` (558 MB) and `.claude` (742 MB). |
| `package.json`, `pnpm-lock.yaml` | `@playwright/test` and `tsx` moved to `dependencies`, at the same versions. Both are used at run time: the renderer, site reading and the `node --import tsx` launcher. |
| `scripts/cloud-start.ts` | Adds `KELY_WORKER_ENABLED=false`, which skips the September pg-boss worker, and `KELY_MIGRATE_ON_START=true`, which runs `scripts/migrate.ts` as a child before the schema check. `--checks-only` runs the checks and exits. Both flags accept only `true` or `false`. |
| `render.yaml` | Studio variables added; see "What Robert sets". `plan: free` and `autoDeploy: false` are unchanged. |
| `src/server/studio/env.ts` | Adds `studioAssetStore`, `studioOwnerBytesCap`, `studioTotalBytesCap`, `studioSiteRender`, `studioRenderNoSandbox` and `chromiumEnv`. |
| `src/server/studio/store.ts` | Bytes go to `studio_asset_blob` when `KELY_STUDIO_ASSET_STORE=db`, in the same transaction as the asset row. A read takes the blob when there is one and the file otherwise. Every asset write checks the two byte ceilings under one advisory lock. |
| `src/server/studio/brand/site.ts` | `KELY_STUDIO_SITE_RENDER=false` makes reading static fetch only. Chromium starts with `chromiumEnv()`. The sandbox stays mandatory. |
| `src/server/studio/visual/renderer.ts` | `KELY_STUDIO_RENDER_NO_SANDBOX=true` (off by default) starts the slide renderer without the sandbox and without the zygote and GPU processes. Chromium starts with `chromiumEnv()` in both modes. |
| `migrations/028_studio_asset_blob.sql`, `029_studio_asset_blob_owner.sql` | The blob table, then its `owner_id` and the composite foreign key to `studio_asset(id, owner_id)`. 029 exists because 028 had already been applied to `kely_revival` when the reviewer asked for the owner key. Both are applied to `kely_revival`. |
| `tests/integration/studio-foundation.test.ts` | Three tests: the db store with disk fallback and owner scoping, the per-owner ceiling, and the total ceiling. |
| `docs/studio-architecture.md` | Contract updated for the blob table, the flags and the sandbox rule. |
| `docs/studio-deploy.md` | Measured numbers replace the estimates. Steps done are marked. |

`chromiumEnv()` passes only `PATH`, `HOME`, `TMPDIR`, `LANG`, `TZ` and fontconfig paths to Chromium. Before this change Chromium inherited `OPENAI_API_KEY`, the auth secret and the database URL. A browser exploit could read them, and when unsandboxed it could also send them out.

## Measurements

### How they were taken

- The container is limited with `--memory=X --memory-swap=X --cpus=Y` and published on port 3140.
- Memory is the cgroup's `memory.peak`: the kernel's own high-water mark for everything in the container, page cache included. The OOM killer acts on this number. `docker stats` showed the same within 5–20 MiB.
- Times are wall clock through the HTTP API, with the 1 s client polling included.
- The 6-slide post has a fixed plan: cover, number, list, quote, list and cta, in the editorial look with bundled fonts and no photos. Every render re-renders that plan.
- The site is `https://linear.app`, which is JavaScript-heavy. Reading takes 5 pages.
- Apple Silicon is faster per core than the CPUs Render uses (**unverified**: Render publishes no CPU model). Expect the 0.1 CPU times to be the same or worse on Render.

### First build: launcher stays, sandbox off for slides only

| | 512 MB, 0.1 CPU (Free) | 512 MB, 0.5 CPU (Starter, $7) | 2 GB, 1 CPU (Standard, $25) |
|---|---|---|---|
| Boot to `/api/health` | 55 s | 4.4 s | 1.9 s |
| Idle, 30 s after boot | 153 MiB | 154 MiB | 199 MiB |
| 6 slides, browser cold | 91 s, peak 377 MiB | 5.4 s, 397 MiB | 2.6 s, 445 MiB |
| 6 slides, browser warm | 58 s, peak 396 MiB | 3.5 s, 412 MiB | 1.0 s, 462 MiB |
| Site, static only (sandbox cannot start) | 26 s, 231 MiB | 5.4 s, 237 MiB | 4.1 s, 325 MiB |
| Site in the browser (only with `seccomp=unconfined`, which Render does not offer) | 80 s, 355 MiB, but 0 pages rendered: too slow, so it fell back to static | **OOM-killed** (507 MiB) | 13.8 s, **777 MiB**; logo, colours and fonts found |

- A first cold render at 0.1 CPU, with a per-process sampler running inside the container, took 104 s and failed with `render_timeout`.
- Sizes grow with the limit because Node and V8 collect garbage less eagerly when more memory is available.

### Lite build at 512 MB, 0.1 CPU: what Free will run

The lite build is `render.yaml` as committed:
- `KELY_WORKER_ENABLED=false`, so the launcher exits after its checks;
- `KELY_STUDIO_SITE_RENDER=false`;
- `KELY_STUDIO_RENDER_NO_SANDBOX=true`, without the zygote and GPU processes;
- `KELY_STUDIO_ASSET_STORE=db`;
- `KELY_MIGRATE_ON_START=true`.

| Step | Time | cgroup peak | After the step |
|---|---|---|---|
| Boot (run 1 also applied migrations 028 and 029 on start) | 53 s / 57 s | — | — |
| Idle | — | 149 MiB (during boot) | **62–64 MiB** (153 before) |
| 6 slides, browser cold | **84 s / 72 s** | 301 / 292 MiB | 211 / 202 MiB |
| 6 slides, browser warm | **62 s / 43 s** | 308 / 298 MiB | 216 / 207 MiB |
| 70 s later (the renderer closes after 60 s idle) | — | — | 165 / 164 MiB |
| Site read, static, 5 pages | 20 s / 16 s | no new peak | 185 MiB |
| OOM kills | 0 | | |

Two runs, `run 1 / run 2`, each on a fresh container. Times are client-side including polling; the first run's cold render took 77 s inside the step itself.

Where the memory went during a cold render, as RSS per process from the first build (shared pages are counted twice, so these do not add up to the cgroup figure):

| Process | RSS |
|---|---|
| Next.js | 219 MiB |
| Launcher (`cloud-start.ts` with tsx) | 119 MiB |
| esbuild (tsx) | 22 MiB |
| Chromium renderer | 145 MiB |
| Chromium GPU process | 104 MiB |
| Chromium browser | 94 MiB |
| Chromium zygotes | 74 MiB |
| Chromium utility | 60 MiB |

The lite build removes the launcher, esbuild, the zygotes and the GPU process.

### Answer to "does slide rendering fit 512 MB next to Next.js?"

- **Memory: yes, with about 200 MiB to spare.** The peak is 308 MiB.
- **Time: 43–84 s per 6-slide post at 0.1 CPU.**
  - That is inside the 90 s deadline, but a cold render leaves only 6–18 s on this machine, and the first build's cold render once took 91 s and once timed out at 104 s.
  - The deadline covers the render alone. A cold browser start costs about 20 s of it.

What I tried:
- Removing the zygote and GPU processes lowered the peak and did not slow rendering.
- Closing the browser after each render would save about 50 MiB between renders. It would also make every render cold (+20 s), which is the wrong trade at 0.1 CPU.
- A JS heap cap is pointless: the slide page's heap is a few MB.
- `--single-process` was not tried: it is unsupported.

**Proposal, not implemented: a cloud render deadline of 180 s.** Make it an env value, `KELY_STUDIO_RENDER_DEADLINE_S`, with 90 s kept as the default. Also keep the renderer warm for 10 minutes instead of 60 s on hosts with spare memory. That costs about 50 MiB and saves the 20 s cold start for a user making several edits.

## Chromium sandbox

**Finding: the sandbox cannot start in this image under plain `docker run`.** This holds for the `node` user, the default seccomp profile, no `--cap-add` and no `--ipc=host`.
- Chromium aborts with "Chromium sandboxing failed!".
- `unshare -U true` fails with EPERM in the same container and succeeds with `--security-opt seccomp=unconfined`. Docker's default seccomp profile forbids creating user namespaces without `CAP_SYS_ADMIN`, and that is the namespace layer of Chromium's sandbox.
- `--disable-namespace-sandbox` does not help: Chromium then has no usable sandbox at all.
- With the sandbox, the renderer process gets its own seccomp-BPF filter (`Seccomp_filters: 1` beyond Docker's). With `--no-sandbox` it has only Docker's filter.

Render offers no seccomp or capability settings. **Unverified:** whether Render's runtime is stricter or looser than Docker's default.

Options, and what was chosen:

| Option | Risk | Decision |
|---|---|---|
| Fail every Chromium step (the state before this change) | No exploit risk, but slides cannot be drawn | Rejected |
| `--no-sandbox` for both uses | Site reading runs any website's JavaScript. A renderer exploit would run as the Node user, next to the database URL, the auth secret and the OpenAI key. | Rejected |
| **Slides unsandboxed behind `KELY_STUDIO_RENDER_NO_SANDBOX=true`; site reading stays sandbox-only and falls back to static fetch** | The slide page is our own markup, text set only through `textContent`, and images re-encoded by sharp or SVG rebuilt from an allowlist. Every request outside the in-memory resources is aborted, behind a dead proxy and resolver. What remains is a Chromium image-decoder or SVG bug triggered by sharp's output. `chromiumEnv()` keeps the secrets out of the process. | **Implemented, off by default, on in `render.yaml`** |
| Site reading in a separate process or service that holds no secrets, or a hosted browser | Lowest risk with rendered reading. Needs a second service or a vendor | Later |

**To check on Render after deploy:** analyse one brand with `KELY_STUDIO_SITE_RENDER` unset, then read the `brand_analyzed` event.
- `rendered > 0` means the sandbox works there.
- A note "Rendering / failed." means it does not.
- Do this only on a plan with 2 GB. On 512 MB the browser read is OOM-killed even if the sandbox works.

## What a restart loses

- **Before this change:** every asset byte lived under `.local/studio-assets` inside the container. A spin-down, restart or deploy kept the `studio_asset` rows but lost the files, so exports and re-renders failed with ENOENT.
- **Now, with `KELY_STUDIO_ASSET_STORE=db`:** nothing is lost. A step running at the moment of a restart is still lost. The 10-minute stale rule marks it `interrupted`, and the user starts it again.
- **Directory option:** `KELY_STUDIO_ASSET_ROOT` remains for a paid plan with a Render disk. Set `KELY_STUDIO_ASSET_STORE=disk` and point `KELY_STUDIO_ASSET_ROOT` at the mount.

### Storage size

Measured on local `kely_revival`, 2026-12-07 (35 posts, 31 brands, all assets kept):

| Item | Average |
|---|---|
| Slide PNG (1080×1350) | 124 KB; a 6-slide render is 0.5–0.75 MB |
| Post, all renders kept | 0.70 MB (median 0.30, max 8.5) |
| Brand: logo, site pictures, references | 1.15 MB (max 3.5). Site pictures stored as PNG average 741 KB each and are the largest single item. |
| Export (PDF or ZIP) | 0: exports are built on each request and never stored |
| Postgres overhead for blobs | about 9% (13 blobs: 1.46 MB of bytes, 1.59 MB on disk) |

- **Neon branch limit:** 1 GB, shared with the September data. **Unverified:** its current size; Robert can read it in the Neon console.
- **Total ceiling, 600 MB:** at about 1.2 MB per brand plus 0.7 MB per post, that holds roughly 600 brands with one post each, or 120 accounts with one brand and five posts each.
- **Per-owner ceiling, 40 MB** (default in guest mode): about 25 brand reads, or 50 re-renders of a 6-slide post.

### Ceilings

| Variable | Default | When reached |
|---|---|---|
| `KELY_STUDIO_TOTAL_MAX_MB` | 600 | `storage_full` (507): "The Kely beta has no room for new images or slides right now. Your brands, posts and slides so far are kept." |
| `KELY_STUDIO_OWNER_MAX_MB` | 40 in guest mode (`KELY_STUDIO_GUEST=true`), otherwise none | `owner_storage_full` (409): "This account has used all 40 MB it has for images and slides, so Kely cannot store new ones. Everything made so far is kept." |

- Both count every asset kind.
- The existing 200 MB upload limit per account stays.
- An upload is refused at once. A render or analysis that hits a ceiling fails that step with the same message.

**Nothing is pruned.** The project rules forbid deleting data without Robert's "да", and the contract says nothing is deleted. Proposed pruning order if he agrees:
1. Slide PNGs of superseded renders (not in the post's current `slides.assetIds`). They can be rendered again.
2. Hidden site pictures.
3. Canned placeholder illustrations.

Never uploads, logos or the current render. Exports need nothing: they are not stored.

## Sleep and wake on Render Free

- **What happens:** the service spins down after 15 minutes without inbound requests, and spin-up takes about a minute ([render.com/docs/free](https://render.com/docs/free), read 2026-11-19). Measured here, the container needs 53–60 s at 0.1 CPU from start to `/api/health`, and that is part of the minute.
- **What a visitor sees:** Render holds the request while the service starts. **Unverified:** whether Render shows its own "waking up" page or a slow blank load. A studio tab that is open keeps the service awake, because the client polls during steps.
- **A GitHub Actions ping from the public repository** is a workable way to keep it awake.
  - Setup: a `schedule` workflow that runs `curl https://<service>/api/health` every 10 minutes. It needs no new account, and Actions minutes are free for public repositories.
  - Caveats:
    - Scheduled runs can be delayed by many minutes under GitHub load, so a 14-minute schedule will miss the window. Use 5–10 minutes.
    - GitHub disables scheduled workflows in a public repository after 60 days without repository activity.
    - One always-on free service uses 720–744 of the 750 free instance hours a month. That works only if no other free service in the workspace runs.
    - `/api/health` does not touch the database, so Neon still scales to zero and its 100 CU-hours are not spent by the ping.
    - **Unverified:** whether Render's terms object to keep-alive pings on Free.
  - A gentler variant pings only during the hours testers use it, for example `*/10 7-22 * * *`.
- Not added, as asked.

## Illustrations

- Generated images need `KELY_STUDIO_LIVE=true` **and** `KELY_STUDIO_IMAGES_LIVE=true`. `render.yaml` sets neither, so the cloud draws none.
- "With pictures" places site pictures and uploads. Without either, the planner uses type and code-drawn graphics.
- **Gap, open:** in live text mode with images off, the planner is still told it may ask for a new picture (`plan.ts:145`), and `fillIllustrations` then stores the labelled "[Canned] illustration placeholder". A live post would show it. See "Open".

## What Robert sets

### On Render

Service settings and environment. `render.yaml` declares them, but the existing service keeps its dashboard values until changed.

| Variable | Value |
|---|---|
| `KELY_RUNTIME` | `cloud` (already set) |
| `KELY_BASE_URL` | The service's exact HTTPS origin, e.g. `https://kely-beta-gizelo.onrender.com` |
| `KELY_DATABASE_URL` | Neon connection string (secret) |
| `KELY_AUTH_SECRET` | Keep the existing one (at least 32 characters) |
| `KELY_STORAGE_URL`, `KELY_STORAGE_SERVICE_KEY`, `KELY_STORAGE_BUCKET` | Unchanged. Still required at startup even though studio does not use them. |
| `KELY_PROVIDER_MODE` / `KELY_LIVE_ENABLED` | `fixture` / `false` (unchanged) |
| `KELY_WORKER_ENABLED` | `false` |
| `KELY_MIGRATE_ON_START` | `true` |
| `KELY_STUDIO_ASSET_STORE` | `db` |
| `KELY_STUDIO_SITE_RENDER` | `false` |
| `KELY_STUDIO_RENDER_NO_SANDBOX` | `true` |
| `KELY_STUDIO_TOTAL_MAX_MB` | `600`. Leave `KELY_STUDIO_OWNER_MAX_MB` unset: guest mode then gives each guest 40 MB, and signed-in accounts keep only the 200 MB upload limit. |
| `KELY_STUDIO_LIVE` | `false` for the first deploy and smoke test, then `true` |
| `OPENAI_API_KEY` | A dedicated project key with a monthly budget (secret) |
| `KELY_STUDIO_SPEND_CAP_USD` | His decision. The cloud and the local database each keep their own ledger, so the two caps together must stay under the prepaid balance. |
| `KELY_STUDIO_GUEST`, `KELY_STUDIO_OWNER_CAP_USD` | From the `guest-access` work: `true` and a small per-owner cap if guests are wanted |

Do not set `KELY_STUDIO_IMAGES_LIVE`.

- **Service name:** `render.yaml` says `name: kely-beta`, but the live service is `kely-beta-gizelo`. If the Blueprint is ever synced, rename one of them first, or Render may create a second service. **Unverified.**
- **`preDeployCommand`:** stays in `render.yaml`. It does nothing on Free. On a paid plan it runs too, and the start-time migration then finds nothing to do.

### On Neon

- Nothing has to be set; `KELY_MIGRATE_ON_START` applies 019–029 on the first boot, in one transaction.
- Before that:
  1. Confirm the project is the one `KELY_DATABASE_URL` points at, and read `SELECT name FROM kely_schema_migration`.
  2. Rehearse on a Neon branch: start the image locally against the branch with the cloud variables above.
  3. Freeze 019–029, including `027_studio_guest.sql` from `guest-access`. After the first cloud apply, any edit makes startup refuse with "checksum differs".

## Verification

- `docker build`: succeeds. The image is 1.89 GB uncompressed on arm64: node_modules 532 MB, browser and system libraries 594 MB.
- Container in cloud runtime against `kely_deploy_test`:
  - serves `/api/health` (200);
  - serves `/studio`, which redirects to `/studio/sign-in` (200);
  - sign-in works with an `operator:access` account created inside the container;
  - renders 6 slides, which were checked visually;
  - reads linear.app;
  - applies pending migrations on start (028 and 029 on `kely_deploy_test`).
- `verify.sh --integration` in a clean worktree (HEAD plus only this change): `tsc` clean, unit tests 250/250, studio integration tests 25/25, including the db store and both ceiling tests.
- The main checkout's `tsc` fails while `guest-access` is mid-edit (`isBudgetStop` undefined). That is not from this change.
- `studio-reviewer` reviewed the renderer switch and then the store and flags. Applied from its findings:
  - flags read through `env.ts`;
  - `chromiumEnv`;
  - comment wording;
  - the owner-keyed blob (029);
  - Free values in `render.yaml`;
  - contract rows.
  - Then the byte ceilings: the plainer messages above; the total-ceiling test no longer depends on earlier tests (checked by running it alone); `KELY_STUDIO_OWNER_MAX_MB` removed from `render.yaml`, which had given signed-in accounts 40 MB against the contract's 200 MB of uploads; the contract now describes both ceilings. Its three caller findings are open item 3.
  - Left as is: the TOAST comment in 028 omits SVG and text. 028 is applied, and a migration for a comment is not worth it.
- **Not verified:**
  - a linux/amd64 build (Render builds amd64);
  - anything on Render itself;
  - a live model run;
  - the `--checks-only` start path with the worker on, which keeps the old launcher.

## Open

1. **Render deadline at 0.1 CPU.** Cold renders took 72–91 s against 90 s, and one timed out. Proposal: `KELY_STUDIO_RENDER_DEADLINE_S` (cloud 180) and a longer warm window. Not implemented. It needs Robert's choice, and the UI's progress copy should say it may take a minute or two.
2. **Illustration placeholder in live mode.** When images are not live, the planner must not offer "NEW" (`visual/plan.ts`, `visual/handlers.ts`). This is not in this session's files.
3. **What a ceiling hit costs, by caller** (from `studio-reviewer`; the fixes are in files this session does not own):
   - **Paid illustration thrown away** (`visual/illustration.ts:77-82`, `visual/handlers.ts:132`). The image model is paid and settled before `createAsset` checks room. An owner at the ceiling loses about $0.035 per picture, and the render fails. Fix: check room before calling the model. **Must fix before images go live.**
   - **Half-stored slides** (`visual/handlers.ts:101-104`). Each PNG is stored separately. At the ceiling, slides 1–3 of 6 stay stored, unreferenced and counted. Each retry adds more, and a replan is paid again. Fix: check room for all PNGs at once before storing any.
   - **The logo stops the analysis** (`brand/analyze.ts:54,228`). `chooseLogo` has no fallback, so once the beta is full a new guest's reading fails at "pictures" before any model call. Site images already fall back with a note. Decide fail or degrade on purpose.
   A read-only room check exported from `store.ts` would serve all three; it is not added here, because nothing in this change would call it.
4. **Pruning** (order above) needs Robert's "да".
5. **Playwright 1.63 → 1.65.** Not done here (dependency moves only). Site reading in the cloud is static-only now, which lowers the urgency.
6. **Sandbox on Render, image size limits and keep-alive policy:** unverified until a first deploy.
7. **`KELY_STUDIO_GUEST` and `KELY_STUDIO_OWNER_CAP_USD`** in `render.yaml` depend on the `guest-access` change landing in the same commit.

## Files for the commit

`Dockerfile`, `.dockerignore`, `render.yaml`, `package.json`, `pnpm-lock.yaml`, `scripts/cloud-start.ts`, `migrations/028_studio_asset_blob.sql`, `migrations/029_studio_asset_blob_owner.sql`, `src/server/studio/store.ts`, `src/server/studio/brand/site.ts`, `src/server/studio/visual/renderer.ts`, `tests/integration/studio-foundation.test.ts`, `docs/studio-deploy.md`, `docs/studio-reports/deploy-shell.md`.

Shared with `guest-access`:
- `src/server/studio/env.ts`: the asset-store, byte-ceiling, site-render, no-sandbox and `chromiumEnv` functions are this change; the guest and owner-cap functions are theirs.
- `docs/studio-architecture.md`: the data table row, the store line and the Chromium paragraph are this change; the Access section is theirs.

