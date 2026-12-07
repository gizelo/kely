# Studio code and architecture review

> Dated report. Since 2026-12-07 the repository holds only studio (`docs/studio-reports/clean-project.md`): the September app is gone, migrations 001–029 are one `migrations/001_kely.sql`, the local database is `kely` (not `kely_revival` or `kely_fixture`), and the work is on `main`.

Review of 2026-11-21 of the studio path on branch `revival/studio` (commit `9e0e097` plus uncommitted work of other sessions). Read-only: nothing under `src/`, `tests/`, `migrations/` or `scripts/` was changed.

## Кратко (по-русски)

**Вердикт.** Ядро studio спроектировано хорошо: каждый запрос к базе ограничен владельцем, переходы состояний атомарны, страж расходов корректен под конкуренцией, модель отдаёт только JSON по строгой схеме, а рендер слайдов изолирован от сети. Слабые места сосредоточены в двух местах: фоновые шаги не имеют «номера запуска», поэтому поздний или прерванный запуск может перезаписать новый, и Chromium для чтения сайтов работает без песочницы, без общего лимита и без жёсткого дедлайна. Код местами дублируется между областями (последствие параллельной сборки), но это работа на день-два, а не переписывание.

**Пять первых шагов:**

1. Включить песочницу Chromium (`chromiumSandbox: true`) в обоих запусках и закрыть утечки сети мимо `page.route` (мёртвый прокси + `--host-resolver-rules`) — S1, S2.
2. Чтение сайтов: одна очередь на процесс, общий дедлайн с `browser.close()`, лимит байтов на анализ — S3.
3. Добавить `run_id` в `studio_post` и `studio_brand`, ограничить им все записи фонового шага, обновлять `updated_at` после каждого вызова модели, снизить таймаут вызова до ~180 с, при старте процесса помечать незавершённые шаги как `interrupted` — A1, A2, A3.
4. Отдельный лаунчер `studio-start.ts` и allowlist маршрутов (`/studio`, `/api/studio`, `/api/auth`, `/api/health`), чтобы сентябрьский API и воркер не уехали в облако вместе со studio — A5.
5. Перестать прятать ошибки: `ZodError` из серверного кода — это 500, а не 400 пользователю; в логах фоновых шагов нужны id, шаг и сообщение — Q1.

**Обязательно до деплоя:** S1, S2, S3, A1–A3, A5, Q1, D1 (Chromium в образе, `playwright` в dependencies, файлы не на эфемерном диске — уже расписано в `docs/studio-deploy.md`), а также S4 (лимит расходов на владельца), если аккаунт будет у кого-то кроме Роберта.

**Статус, второй раунд (2026-11-21):** шаги 5 и 6 выполнены (A6, P2, P3, P4, Q3, A8, S5, S6 и серверные части Q2, Q5, Q7, Q8); подробности в разделе «Fix round 2, steps 5–6». Клиентские части ждут переделки интерфейса.

**Статус на 2026-11-21, вечер:** шаги 1–3 плана выполнены (S1, S2, S3, P6, A1–A4, Q1, Q4 — помечены «Fixed» ниже; подробности в разделе «Fix round 2026-11-21»). Песочница Chromium проверена только на macOS; на Linux/Render её запуск не проверен, и до деплоя это надо проверить в образе.

## Scope, method, checks

- Scope: `src/server/studio/**` (about 5,900 lines), `src/app/api/studio/**`, `src/shared/studio.ts`, migrations 019–021, the studio tests; `src/components/studio/**` and `src/app/studio/**` (about 1,860 lines) for structure and data flow only, since the interface is about to be rebuilt.
- Four parallel reviews (architecture, code quality, security, performance with tests and delivery). Every finding below marked **confirmed** was opened and checked in the file by the author of this report; **plausible** means the code is as described but the failure was not reproduced.
- `./node_modules/.bin/tsc --noEmit`: **passes** (0 errors).
- `node --import tsx --test tests/*.test.ts`: **234 tests, 234 pass, 0 fail**, 9.8 s. Only 28 of them are studio tests (`tests/studio-*.test.ts`); the rest cover the September code. The integration suite (`tests/integration/studio-foundation.test.ts`, 4 tests on owner scoping and the spend guard) was not run here.
- Framework facts checked in official docs, 2026-11-21:
  - Playwright 1.63 (installed): `chromiumSandbox` "Defaults to `false`" (`playwright-core/types/types.d.ts`), and `coreBundle.js:43346` adds `--no-sandbox` unless it is `true`.
  - Playwright `BrowserContext.route` does not see requests handled by a service worker and recommends `serviceWorkers: 'block'` — https://playwright.dev/docs/api/class-browsercontext#browser-context-route. Both studio contexts already block service workers.
  - Next.js `after()` is supported on a self-hosted Node server and in Docker, and runs within the route's max duration — https://nextjs.org/docs/app/api-reference/functions/after. Neither `after()` nor the current detached promise survives a process restart, so durability has to come from the database (see A3).
  - Better Auth rate limiting is on in production only, in memory by default (100 requests per 10 s, sign-in 3 per 10 s), and does not apply to server-side `auth.api` calls — https://www.better-auth.com/docs/concepts/rate-limit. Studio's own write limit therefore matters.

## Findings

Format: **ID. Title** — where. What is wrong → what it causes → fix. *Effort · priority · confirmed/plausible.*
Priorities: **must** (before deploy), **should** (before showing the code to engineers), **later**.

### 1. Architecture

**[Fixed 2026-11-21]** **A1. A stale background run can overwrite a newer one; there is no run id.** `post/handlers.ts:66-71`, `visual/handlers.ts:66-95`, `background.ts:20-40`, `store.ts:202-217`.
The final write of a step is guarded only by `status IN ('generating')` (or `rendering`, `analyzing`); earlier writes are not guarded at all (`replaceVariants`, slide `createAsset`). Scenario: run 1 passes the 10-minute sweep and is marked `failed/interrupted`; the user retries, run 2 sets `generating`; run 1 finishes, its guard passes because the status is `generating` again, and it writes `variants_ready`; run 2 then supersedes those variants and fails its own guard silently. Result: angles of one run, variants of another, a chosen variant superseded, money spent twice. The failure handler is also too broad: `background.ts:26` guards with `["generating","rendering"]`, so a late generate failure can mark a running render failed, and `failPostStep` (`background.ts:62`) writes `failed` with no guard.
Fix: add `run_id uuid` to `studio_post` and `studio_brand`, set it in the conditional start `UPDATE`, and add `AND run_id = $run` to every write the step makes, including the failure write and `replaceVariants`.
*M · must · confirmed.*

**[Fixed 2026-11-21]** **A2. The stale sweep fights the call timeout.** `store.ts:174-188` (600 s since `updated_at`), `openai.ts:169` (600 s per call), `post/pipeline.ts:138-218`.
A post's generation runs 10–20 model calls, up to five in a row per variant (draft, critique, rewrite, expand, rewrite), and nothing touches `updated_at` between them. One hung call alone reaches the sweep threshold; a fallback after no response doubles it (A4). The user pays and sees "failed", and with A1 the late result corrupts the retry.
Fix: touch `updated_at` (guarded by run id) after each model call and cut the per-call timeout to about 180 s.
*S · must · confirmed.*

**[Fixed 2026-11-21]** **A3. Restart mid-step leaves rows and money held until someone opens the item.** `store.ts:174-188`, `store.ts:124-129`, `spend.ts:19-22`.
When the process dies the detached promise dies with it. The sweep runs only in `postView`/`brandView`, so the post list keeps showing "generating" until the post is opened. Pending spend rows keep their worst case against the cap forever, which is the correct conservative choice but has no reconciliation path. Slide PNGs and site images already written are orphaned.
Fix: on boot, mark every in-progress post and brand `interrupted` (safe once A1 exists) and run the sweep in `listPosts`; add a small operator script that marks old `pending` spend rows `unknown` after checking the OpenAI usage page.
*S · must (boot sweep) · confirmed.*

**[Fixed 2026-11-21]** **A4. The fallback can retry a call that may already be billed.** `openai.ts:171-173`, `openai.ts:126-133`.
A network error or timeout is booked `unknown` at worst case and then raised as `ModelUnavailable`, so `withFallback` runs the step again on the fallback model with a second reservation. The architecture doc promises "no automatic retries". HTTP 5xx and non-quota 429 are settled at $0 first, which is correct.
Fix: fall back only when an HTTP status was received, never on "no response".
*S · should before deploy · confirmed.*

**A5. Studio ships and boots through the September application.** `scripts/cloud-start.ts:30-47`, `src/server/config.ts:15-22`, `src/app/api/{kely,beta,waitlist}`, no `src/proxy.ts`.
The cloud launcher requires all 21 migrations, reconciles September private storage and budget, and starts the September pg-boss worker. `config.ts` calls `generationMode()` at import, so a September flag mismatch (`KELY_PROVIDER_MODE=openai` without `KELY_LIVE_ENABLED=true`) fails every studio request; studio has its own switch `KELY_STUDIO_LIVE`, so there are two live switches. The September `/api/kely`, `/api/beta` and `/api/waitlist` routes deploy live next to studio.
Fix: a `studio-start.ts` launcher (schema check for what studio needs, no September worker or budget reconcile), make `generationMode()` lazy, and a `src/proxy.ts` allowlist behind `KELY_STUDIO_ONLY=true` that returns 404 outside `/studio`, `/api/studio`, `/api/auth`, `/api/health`.
*M · must · confirmed.*

**[Fixed 2026-11-21, round 2]** **A6. A failed render is a dead end.** `post/handlers.ts:18,58,106,119`, `visual/plan.ts:244`.
`startableFrom` accepts `failed` only for the same step, and `chooseVariant` / `updateFinalText` do not list `failed`. The `slide_plan_invalid` error tells the user to "shorten the post text", and that action is then refused with `invalid_state`; only "render again" works. In canned mode the failure is deterministic.
Fix: treat `failed` with `error.step === "render"` like `text_final` in the guards for choose, text and generate.
*S · should · confirmed.*

**A7. One schema serves storage, the wire and the page.** `src/shared/studio.ts` (572 lines), `store.ts:24-30,104-111,192-196`.
The same zod schemas validate stored JSONB, request bodies and responses. `PostView` sends pipeline internals to the browser (angle checks, critique spans with replacements, fact quotes) — nothing secret, but it couples the coming UI to internals. Any new required field in `draftSchema` or `slideSpecSchema` makes every older row fail `parse`, which today surfaces as a misleading 400 (Q1).
Fix: during the UI rebuild, expose a narrower view type to the client and give stored schemas defaults for old rows. The file itself is a coherent contract, not a dumping ground; do not split it for size.
*M · should (with the UI rebuild) · confirmed.*

**[Fixed 2026-11-21, round 2]** **A8. Small boundary leaks.** `visual/uploads.ts:6-7` and `visual/illustration.ts` import image and vision helpers from `brand/`; `evals/records.ts:58-90` and `evals/metrics.ts:79-97` run SQL outside `store.ts`; `api.ts:60-69` (brand confirm) and `api.ts:96-102` (post creation) keep business rules in the router; `KELY_STUDIO_IMAGES_LIVE` and `KELY_STUDIO_ASSET_ROOT` are read outside `env.ts`.
Fix: move shared image helpers to `studio/media/`, move the two router rules into the handlers, read all flags in `env.ts`. Leave evals SQL; it is read-only tooling.
*S · later (router rules: should) · confirmed.*

**A9. pg-boss: not before the first deploy.** pg-boss is used only by the September `queue.ts`/`worker.ts`, started from `cloud-start.ts`. The real defects (A1–A3) are fencing and recovery, which a queue does not fix; automatic retry after a restart would also spend money against the "nothing retries on its own" rule. On one small instance, in-process steps with run ids, a heartbeat and a boot sweep are about a day of work and add no process. Reconsider pg-boss with a second instance or scheduled jobs.

**A10. How much of the repository studio does not use.** Studio reaches about 1,100 lines of September code: `auth.ts`, `db`, `errors.ts`, `config.ts`, `request-boundary.ts`, `beta-access.ts` (rate limiter, table from migration 013), `source-discovery.ts`, and `source-acquisition.ts` (pulled in for three DNS/IP helpers, dragging `brand-materials` and `private-storage` with it). The rest is unreachable from studio: about 8,400 of 9,432 non-studio lines in `src/server` (76 of 90 files), about 7,900 lines of September components (`workspace.tsx` 1,721, `brand-workspace.tsx` 1,768, `kely-app.tsx` 927), and the September `globals.css` (5,734 lines) still loaded by the root layout on every studio page. Migrations 001–018 cannot be fenced (`"user"` comes from 001). Of 6,651 test lines, about 900 are studio.
Fence without deleting: (1) the proxy allowlist from A5; (2) a short test that walks imports from studio entry points and fails on anything outside an allowlist (there is no ESLint to carry a boundary rule); (3) after deploy, move September code into `src/legacy/` and `(legacy)` route groups. Copy the three DNS helpers into `studio/brand/net.ts` to cut the heaviest coupling.
*S–M · (1) must, (2) should, (3) later · confirmed (line counts by import trace, cross-checked with `wc`).*

### 2. Code quality

**[Fixed 2026-11-21]** **Q1. Errors are mapped and logged in a way that hides server bugs.** `api.ts:131-139`, `background.ts:7-14,60`.
Every `ZodError` becomes `400 invalid_input` "Check the required fields", including errors from `brandFromRow`/`postFromRow` on an old JSONB row, canned output parsing and `pipeline.ts:77`; `failPostStep` then marks the post failed as if the user did something wrong. The 500 path and `report()` log only the error name and SQL code — no message, stack, post id or step. The first bad row after deploy will be invisible in cloud logs.
Fix: parse request bodies through one helper that turns a `ZodError` into `AppError("invalid_input")` with the issue path; let every other `ZodError` reach the 500 path; log message, stack, step and entity id (none of these contain request bodies or keys).
*S · must · confirmed.*

**[Server part fixed 2026-11-21, round 2; client part deferred to step 7]** **Q2. Duplication between areas (about 230 removable lines).** All confirmed:
- Size-limited body readers: `api.ts:25-40`, `brand/handlers.ts:23-36`, `visual/uploads.ts:15-28` (the last two identical), plus duplicated multipart parsing (`brand/handlers.ts:46-49`, `uploads.ts:72-75`) → one `readBounded()`/`readForm()`.
- `callOnce` (`openai.ts:151-229`) and `callImageModel` (`openai.ts:246-295`) repeat fetch, body read, spend booking and JSON parse → one `postWithSpend()`.
- Colour maths in `brand/kit.ts:42-77` and `visual/color.ts:3-28` (`luminance`, `contrast`, hex parsing) → keep `visual/color.ts` or a `studio/color.ts`.
- Label cleaning regex five times (`brand/images.ts:165` exports `cleanLabel`; copies in `uploads.ts:30`, `brand/handlers.ts:76`, `illustration.ts:25`, `plan.ts:144`).
- Vision thumbnail and single-image prompt in `brand/vision.ts:17-36` and `uploads.ts:47-62`.
- Client: five fetch helpers besides `studioApi` (`post-images.tsx`, `illustration-offer.tsx`, `variants-panel.tsx:37`, `brand/upload.ts:13`), the same update-and-poll block in three components, and client re-implementations of `unansweredRequired` (`questions-panel.tsx:25-35`) and slot limits (`slides-panel.tsx:26-41`) that `shared/studio.ts` already has or should have.
*S each · should (client parts: fold into the UI rebuild).*

**[Fixed 2026-11-21, round 2]** **Q3. Font list mismatch — a visible bug.** `brand/kit.ts:4` lists "Unbounded" (the comment at `kit.ts:3` says every listed family ships); `visual/fonts.ts:3-11` and `visual/fonts/` have no Unbounded. The review screen offers it and slides silently render a substitute.
Fix: derive `STUDIO_FONTS` from `FONT_FACES` in shared code, or ship the font from `scripts/spike/visual/fonts/`.
*S · should · confirmed.*

**[Fixed 2026-11-21]** **Q4. Errors swallowed where a failure should be visible.** All confirmed:
- `visual/handlers.ts:121-124` drops an illustration slide on *any* error, including `spend_cap_reached` and programming errors, with no log.
- `visual/uploads.ts:60` swallows any vision failure with `.catch(() => null)`.
- `brand/handlers.ts:65` stores the logo asset, then `.catch(() => brand)` hides a failed kit update and reports success.
- `background.ts:26,37,62` swallow a failed "mark as failed" write.
Fix: log with step and code everywhere; drop an illustration only on model or spend errors.
*S · should.*

**[Server part fixed 2026-11-21, round 2; client part deferred to step 7]** **Q5. Inconsistent guards for the same job.** Three styles of "is the post busy": atomic `startableFrom` + `updatePost(from)`; read-then-check sets (`uploads.ts:13,71`, `illustration.ts:100`); a process-local `inFlight` set (`illustration.ts:91`). `POST_IN_PROGRESS` in shared duplicates the lists. Two routes parse their body inside the handler instead of the router (`api.ts:113,115`). Logo provenance lives in `meta.label` while images use `meta.source` (`brand/handlers.ts:54-59`).
Fix: make the atomic guard the only pattern; parse all bodies in the router; use `meta.source` for logos.
*S · should · confirmed.*

**Q6. Dead code.** Confirmed with `rg` across `src/`, `tests/`, `scripts/`: `src/components/studio/brand-workspace.tsx` (whole file, replaced by `brand-flow.tsx`; the September `src/components/brand-workspace.tsx` is a different file); `src/components/studio/visual/illustration-offer.tsx` (never mounted, so the `GET/POST posts/:id/illustration` endpoints are reachable only by hand — decide to wire or remove); `brand/analyze.ts:30` `userFact`; `studioApi.listBrands/listPosts/choose/spend`; unused shared types (`IllustrationRequest`, `PostImageUpdateRequest`, `ExportFormat`, `SpendStatus`) and never-produced enum values (`stepError.step "export"`, `assetKind "export"`). About 40 exports are used only in their own file; harmless.
*S · should (the two components go with the UI rebuild).*

**[Server part fixed 2026-11-21, round 2; client part deferred to step 7]** **Q7. Type safety is good, with a few holes.** About 20 server-side `as` casts, 0 `any`, about 12 `!`. Every model response and every JSONB read goes through zod. Worth fixing:
- `brand-review-panel.tsx:5` (a client component) imports `STUDIO_FONTS` from `src/server/studio/brand/kit.ts`; it works only because `kit.ts` imports types alone. Move the list to shared.
- `store.ts:253-258` `assetFromRow` casts `kind` and `contentType` unchecked, unlike every other row mapper.
- `visual/plan.ts:229,240` cast to a hand-written `PlanOutput` beside a dynamic schema.
*S · should (first two), later (rest) · confirmed.*

**[Server part fixed 2026-11-21, round 2; client part deferred to step 7]** **Q8. Comments and tests against the global rules.** Comments are mostly the good kind (why the lock, why the stagger, quota 429 vs outage). Cut or rephrase: `kit.ts:3` (false, and points at a spike path); `api.ts:21` (comparison with the September API — state the constraint); `brand/handlers.ts:58` (caller reference, gone once logos use `meta.source`); "from before X" phrasing in `post/handlers.ts:12`, `shared/studio.ts:149,329`, `brand/vision.ts:46`, `questions-panel.tsx:31` → "optional: older rows lack it". Studio tests test owned behaviour; none test zod, the framework or a mock. Nothing needs cutting; the seven `studio-evals` tests protect tooling, not the product, so they are first to trim if suite time matters.
*S · should · confirmed.*

### 3. Security and safety

**[Fixed 2026-11-21]** **S1. Both Chromium instances run without the sandbox; one executes any site's JavaScript.** `brand/site.ts:213-214` (`javaScriptEnabled: true`), `visual/renderer.ts:27`.
Neither launch passes `chromiumSandbox: true`; Playwright 1.63 then adds `--no-sandbox`. `docs/studio-deploy.md` ("keep running as `node` so the Chromium sandbox stays on") is therefore wrong: non-root alone does not enable it. A renderer exploit served by a site the user enters would run as the Node user, which holds `OPENAI_API_KEY`, the auth secret and the database URL.
Fix: pass `chromiumSandbox: true` to both launches and let a failed launch fail the step — never fall back to `--no-sandbox`. Correct `studio-deploy.md`. Longer term, read sites in a process that holds no secrets.
*S (flag) / M (isolation) · must · confirmed (installed Playwright source and types).*

**[Fixed 2026-11-21]** **S2. Network traffic that never becomes a request bypasses `page.route`.** `brand/site.ts:213-216`.
`<link rel=preconnect>`, `dns-prefetch` and QUIC are opened by Chromium's network service and are not seen by route interception, so they skip `SafeFetcher`'s private-address checks. Impact: blind TCP/TLS connects to internal addresses (port probing by timing) and DNS exfiltration; no response data returns. WebSockets and WebRTC are already handled.
Fix: launch with `--proxy-server=http://127.0.0.1:9` and `--host-resolver-rules="MAP * ~NOTFOUND"`; fulfilled routes never reach either, so anything that escapes interception goes nowhere. Verify with one test page that uses preconnect.
*S · must · plausible (Chromium behaviour, not reproduced here).*

**[Fixed 2026-11-21]** **S3. Site reading has no concurrency limit, no hard deadline and no total byte cap.** `brand/handlers.ts:12-17`, `brand/site.ts:213,228-242,261-268,300-355`.
Each analysis launches its own Chromium; brands per owner are unlimited; the cloud limit is 30 writes a minute. `page.evaluate` (scroll, probe, `innerText`) and `page.title()` have no timeout and the 110 s budget is checked only between pages, so a page that loops in script after `DOMContentLoaded` keeps a browser at full CPU and `finally` never runs. Each routed subresource may buffer 6 MB in Node with no per-analysis total. On a 2 GB instance a few parallel analyses or one hostile site exhaust memory for everyone.
Fix: one site read at a time per process (reuse the renderer's `exclusive` queue, or answer "busy"), one overall deadline around `readSite` that calls `browser.close()`, a per-analysis byte cap (about 30 MB) and at most about 8 parallel route fetches, and a cap on brands per owner.
*S–M · must · confirmed in code; memory exhaustion plausible.*

**S4. The spend cap is global only.** `spend.ts:25-38`, `api.ts:77`.
Any account (and eval runs, `evals/judges.ts`) draws from the same USD 7. Looping generate, render with `replan`, uploads (each a vision call) or illustrations stops live generation for everyone. Sign-up cannot be enabled in the cloud (`studio/env.ts:7-9`, `auth.ts:15`), which keeps this medium.
Fix: a per-owner daily cap in the same locked check, plus a per-user limit on generate, analyze and illustration in local mode too.
*S · must if anyone besides Robert gets an account, otherwise should · confirmed.*

**[Fixed 2026-11-21, round 2]** **S5. Upload and object counts can grow without bound.** `visual/uploads.ts:82` counts only images that are not hidden, so upload → hide → upload repeats (each with a vision call); brands, posts and assets per owner are unlimited (`store.ts:34,115`).
Fix: count every upload and add per-owner limits on assets and bytes.
*S · should · confirmed.*

**[Fixed 2026-11-21, round 2]** **S6. Minor disclosures.** `spend.ts:55-70` returns global committed and remaining spend to every user, and `spend.ts:32` puts the same figures in the `spend_cap_reached` message; `openai.ts:183,269` store up to 1,500 characters of the raw OpenAI error body in `studio_spend.note` (a 401 body carries a masked key fragment). Fix: return the user's own totals and a boolean `capReached`; store only `error.type` and `error.code`. *S · later · confirmed.*

**S7. No CSP or HSTS on studio pages.** `next.config.ts` sets `nosniff`, `X-Frame-Options`, `Referrer-Policy` but no CSP or HSTS. There is no `dangerouslySetInnerHTML` in studio, so nothing is exploitable today. *S–M · later · confirmed.*

Security areas checked and fine (confirmed): session required before routing (`api.ts:76`) and every route scoped by `owner_id` in SQL with composite `(id, owner_id)` foreign keys; non-GET requests require an allowed `Origin` and host; JSON and multipart bodies are size-limited while streaming (Next.js route handlers have no built-in limit, so this is the right approach); asset reads check a server-generated storage key against a regex and verify size and SHA-256, with `nosniff`, `no-store` and a sandbox CSP for SVG; site fetching resolves once, rejects every private, loopback, link-local, CGNAT and mapped address, pins the connection, re-checks every redirect and caps time and size; the slide page is served only from in-memory resources with everything else aborted and the render failed on any blocked request, text set through `textContent`, colours restricted to `#RRGGBB` and fonts to bundled families; uploads are sniffed by signature, pixel-limited, re-encoded, and SVG is rebuilt from an allowlist; site text is fenced as untrusted and model output must match strict schemas, so prompt injection can at worst produce wrong text for the attacker's own brand; the OpenAI key is read per call and never logged or returned.

### 4. Performance and cost

**P1. Polling stops for good after one failed poll.** `components/studio/post-workspace.tsx:31-35`, `brand/brand-flow.tsx:42-46`.
`.catch(() => undefined)` leaves state unchanged, the effect depends on `[post]`, so no new timer is set. One 5xx or a deploy restart leaves the spinner up until reload; `components/studio/types.ts:5` claims polling resumes.
Fix: one `usePolling` hook that reschedules on error with backoff to about 5 s. Build it into the new UI.
*S · must for the rebuilt UI · confirmed.*

**[Fixed 2026-11-21, round 2]** **P2. A failed render re-plans and may pay for illustrations again.** `visual/handlers.ts:74-95`. The plan and generated illustrations are saved only after a successful render, so a Chromium crash or `image_missing` on a first render means the retry plans again.
Fix: save the plan with empty `assetIds` right after planning; a retry then only re-renders.
*S · should · confirmed.*

**[Fixed 2026-11-21, round 2]** **P3. One failed variant discards the other two.** `post/pipeline.ts:206-211`. `Promise.allSettled` is used, but the first rejection is rethrown, so two paid, finished variants are dropped.
Fix: keep the variants that succeeded when at least one did, and use the existing `set_note` to say fewer were written.
*S · should · confirmed.*

**[Fixed 2026-11-21, round 2]** **P4. Output limits are far above real use.** `openai.ts:11-21`. `maxOutputTokens` is 4k–16k; the largest outputs observed locally are 433–1,744 tokens, so reservations are 10–27× the real cost (critique holds about $0.14 against about $0.005 spent), and an interrupted generation keeps about $0.41 of the $7 cap held.
Fix: set limits to about 2–4k, at least twice the largest observed output.
*S · should · plausible (measured by the performance review from 267 settled local calls; not re-queried here).*

**P5. Storage and poll payload grow with every render.** `visual/handlers.ts:88-94`, `store.ts:280-284`. Any look change or one-slot edit re-renders and stores every slide (about 116 KB each); nothing is deleted, and each poll lists every asset ever made for the post.
Fix: re-render only changed slides later; return only the assets in `post.slides.assetIds` plus photos.
*S · later · confirmed.*

**[Fixed 2026-11-21]** **P6. A hung render blocks all renders.** `visual/renderer.ts:52-56`: the serial queue has no per-job timeout. Fix: race each job against a deadline that closes the browser. *S · later · confirmed.*

Fine as it is: one shared renderer browser with a serial queue, closed contexts and a 60 s idle close; fonts and images served from memory through route interception, no `networkidle`; about 0.7 s per local render of 3–4 slides. sharp has pixel, side and byte limits. Indexes in 019–021 cover every studio query; the spend sum scans the whole table under the lock, which is negligible at hundreds of rows. Prompt caching works: shared material first, one cache key per post, drafts staggered so the first writes the cache. Measured cost is about $0.055 per post and $0.012 per brand analysis.

### 5. Tests and delivery

**T1. The important state and money paths have no tests.** The 28 studio unit tests and 4 integration tests protect owner scoping, the spend guard's cap and concurrency, fallback policy, angle spread, span cleanup, render isolation (HTML in text stays text, no network), slide-plan limits, upload validation and basic SSRF. Missing, in order of weight:
1. a canned-mode integration test for generate: sweep → retry → old run finishes late (would have caught A1, A2);
2. guards for leaving `failed` (would have caught A6);
3. `callOnce` settlement with a stubbed `fetch`: 4xx books $0, 200 without usage keeps worst case, no response is `unknown` and does not fall back (A4);
4. router error mapping and host/origin/session checks (Q1);
5. a redirect to a private address through `SafeFetcher`.
*M · should · confirmed.*

**T2. No CI and no linter.** No `.github/workflows`, no ESLint, Prettier or Biome config. `package.json` has `typecheck`, `test`, `test:integration`, `build`. The unit suite needs Chromium (`studio-visual` renders).
Fix: one workflow running `tsc`, unit tests after `playwright install chromium`, integration tests with a Postgres service, and `next build`. A linter is optional; the import-boundary test from A10 matters more.
*M · should · confirmed.*

**D1. Deploy gaps.** Already analysed in `docs/studio-deploy.md`, still open: no Chromium or its libraries and no init process in the `Dockerfile`; Playwright loaded from the devDependency `@playwright/test`, by two different loaders (`renderer.ts:26` dynamic import, `site.ts:200` `createRequire`); asset bytes on the ephemeral `.local/studio-assets` (`store.ts:249`); no live-call allowlist. `docker build` has never been run with studio, so the webpack-ignored import and the `process.cwd()` template paths are unproven in an image. Flags are validated only on first use (`env.ts:15`, missing key at first call); validate them at start. Two corrections to `studio-deploy.md`: the sandbox claim (S1), and §8.3 says export writes an asset while `exportPost` only appends an event.
*M · must · confirmed.*

## Fix round 2026-11-21 (steps 1–3)

Robert approved steps 1–3 of the plan. Nothing is committed.

What changed, by finding:

- **S1** Both launches pass `chromiumSandbox: true` and never fall back to `--no-sandbox` (`brand/site.ts`, `visual/renderer.ts`). Verified on macOS (Chromium 153): with the flag no Chromium process carries `--no-sandbox` and renderer processes run under the seatbelt sandbox. **Not verified on Linux or Render.** Playwright's Docker guide says the sandbox is unavailable as root and, for untrusted sites, recommends a non-root user plus its `seccomp_profile.json` (https://playwright.dev/docs/docker, read 2026-11-21); Render likely accepts neither a custom seccomp profile nor `--ipc=host`. With this change, analyze and render fail rather than run unsandboxed, so the image must be tried on Render before deploy. `docs/studio-deploy.md` still says running as `node` keeps the sandbox on; that is wrong and belongs to step 4.
- **S2** Both browsers start with a dead proxy, `--proxy-bypass-list=<-loopback>` and `--host-resolver-rules=MAP * ~NOTFOUND` (`OFFLINE_CHROMIUM_ARGS` in `brand/net.ts`). Routed requests still work (live girex.io analysis below). The leak itself could not be reproduced offline: headless Chromium made no preconnect to a local listener even without the flags.
- **S3** One site read at a time per process (a waiter gives up after 5 minutes with `site_busy`, which now fails the analysis instead of being treated as an unreadable site); a 140 s deadline that closes the browser and keeps the pages already read; 30 MB and 8 parallel fetches through the browser per analysis. Checked offline with in-memory pages: a second read waited its turn, a page looping after load ended at 140 s with the home page, 8 of 12 4 MB images were fetched and the rest skipped with a note.
- **P6** Each render runs against a 90 s deadline that closes the renderer (`render_timeout`); an old browser's disconnect or idle timer can no longer clear a newer one.
- **A1** Migration `022_studio_run_id.sql` adds `run_id` to `studio_post` and `studio_brand` (applied to `kely_revival`). Each start of analyze, generate or render sets a new run id; every status, result and failure write of the step, and `replaceVariants`, is guarded by it, and a taken-over run stops with `StaleRun`. Brand logo and site-image writes check the run first.
- **A2** Model calls (text and image) refresh the item before and after each call through `heartbeat()` in `background.ts`, which also stops a taken-over run before it reserves spend; the render refreshes around the Chromium step. The per-call timeout is 180 s (the slowest call in the local spend log took 76 s). Image calls have no local timing data yet.
- **A3** The interrupted sweep also runs in `listPosts` and `listBrands`. The first studio request of a process fails every step not refreshed since 200 s before the process started (the margin lets an old process finish a call during an overlapping deploy).
- **A4** No response is booked `unknown` and is never repeated on the fallback model; only an HTTP 5xx or a non-quota 429 moves to the fallback.
- **Q1** `parseRequest` (`request.ts`) validates every JSON body and query; a request error is `400 invalid_input` naming up to five fields, and any other `ZodError` is a logged 500. `logFailure` logs step, post or brand id, run id, error name, code, message and, for non-`AppError`s, the top of the stack.
- **Q4** No silent catches left in the touched paths: illustration slides are dropped only on model, spend or cap errors and the drop is logged; the upload description, site-image collection and description failures are logged; the logo upload no longer hides a failed kit update except `invalid_state`; failure writes that fail are logged.

Checks run (2026-11-21):

- `./node_modules/.bin/tsc --noEmit`: clean.
- `node --import tsx --test tests/*.test.ts`: tests 235, pass 235, fail 0.
- `node --import tsx --test --test-concurrency=1 tests/integration/studio-*.test.ts`: tests 12, pass 12, fail 0 (4 existing plus 8 new in `tests/integration/studio-steps.test.ts`: a taken-over generation cannot write or fail the post; a taken-over run stops before a model call; the boot sweep; 4xx booked at $0 with no fallback; no response kept at worst case with no fallback; 200 without usage kept at worst case and 503 settled at $0 then answered by the fallback; router host, origin and session checks; 400 naming fields vs 500 for a stored row that no longer parses).
- The full integration suite: the 14 September files fail before running because they require `KELY_DATABASE_URL` to end in `/kely_fixture_test`; that precondition is unrelated to this change.
- Canned walkthrough through the real handlers (brand from owner facts → analyze → questions → answers → generate → choose → render → PDF export): review, `variants_ready` with 3 variants, `ready` with slides, PDF exported, $0.
- Live brand analysis of `https://girex.io/`, twice (the second after the reviewer's fixes): `review` in 36–37 s, 12 checked facts, logo, fonts and colours taken from the site, the home page rendered in the sandboxed browser. Spend went from $1.1484 to $1.1710 ($0.0226 for both).
- A `studio-reviewer` pass on the diff found no blockers. Its four should-fix items (busy queue treated as an unreadable site, boot sweep during overlapping deploys, a hanging `browser.close()` holding the read slot, site assets written by a taken-over run) and its comment and test notes were fixed before the final checks above.

Files for the commit: `migrations/022_studio_run_id.sql`, `src/server/studio/request.ts`, `src/server/studio/{api,background,openai,store}.ts`, `src/server/studio/brand/{analyze,handlers,net,site}.ts`, `src/server/studio/post/handlers.ts`, `src/server/studio/visual/{handlers,illustration,renderer,uploads}.ts`, `tests/integration/studio-steps.test.ts`, `tests/studio-site-reads.test.ts`, `docs/studio-architecture.md`, `docs/studio-reports/code-review.md`. Not part of it: `scripts/spike/cases/kely.json` (another session's change).

Not fixed in this round: everything in steps 4–8, including the `docs/studio-deploy.md` sandbox claim, a per-owner spend cap (S4) and the render dead end (A6). Error messages the user sees are unchanged except the new codes `site_busy`, `site_timeout`, `render_timeout` and the field names now appended to `invalid_input`.

## Fix round 2, steps 5–6 (2026-11-21)

Robert approved steps 5 and 6. Steps 1–3 are committed as `4984cd6`; this round is not committed.

Step 5:

- **A6** `startableFrom` takes the list of failed steps a step may recover from. Choose, edit text and generate now start from `failed` when the failure was the render, and clear the error. The server side is done; the current UI still hides those actions after a failed render (`text-panel.tsx:17`, `questions-panel.tsx:131`), which belongs to the rebuild.
- **P2** A post's first slide plan is stored (with no PNGs) as soon as it is made, so a failed first render is retried by re-rendering, with no new plan or illustrations. A new plan for a post that already has a render still replaces it only when its own render succeeds, so a failed "plan again" keeps the last good slides.
- **P3** If one of the three variants fails, the finished ones are kept and `draft.set_note` says how many were finished, naming the spending cap when that was the cause. A run that was taken over still aborts the whole step. Not covered by a test: it needs a live-mode stub of the whole pipeline.
- **P4** Output limits are now about 2.5 times the largest output of each step in the local spend log (questions 3,000; angles 4,500; filter, facts 4,000; draft 3,000; slides 2,500; brief, critique, rewrite 2,000; vision 1,000). The output part of the worst case reserved for one post (questions, angles, filter, three drafts, critiques and rewrites, slides) falls from about $0.79 to about $0.17, and for a brand analysis from about $0.10 to $0.03. Actual cost per call is unchanged; for comparison, a critique reserved up to $0.138 while costing about $0.005 on average. No live call was made.

Step 6 (behaviour kept, except where the finding is the behaviour):

- **Q2** One bounded reader for JSON and multipart bodies (`request.ts`: `readBounded`, `readJson`, `readForm`) replaces three copies; one `postReserved` in `openai.ts` sends text and image calls and books every failed ending; colour maths lives once in `media/color.ts`; one `oneLine` cleans the five label and subject variants; the vision schema and thumbnail live once in `media/vision.ts`. Messages, limits and codes are unchanged except two image-error wordings. Deferred to step 7: the client fetch helpers and client copies of server logic.
- **Q3** Unbounded is bundled (`visual/fonts/unbounded/`, OFL), and a unit test checks that every font the owner can pick is bundled.
- **Q5** The busy checks use the shared `POST_IN_PROGRESS`; request bodies are parsed in the router (done in round 1); logos record provenance in `meta.source` like other images. Kept as is: the process-local `inFlight` guard on the in-request illustration call.
- **Q7** Asset rows are parsed with `assetSchema`; `PlanOutput` is derived from the plan schema, so its casts are gone. Deferred to step 7: the client component that imports `STUDIO_FONTS` from server code.
- **A8** Image, vision and colour helpers shared by brand and visual moved to `src/server/studio/media/`; brand confirmation and post creation rules moved from the router into `brand/handlers.ts` (`updateBrandDetails`) and `post/handlers.ts` (`startPost`); every `KELY_STUDIO_*` flag is read in `env.ts`.
- **S5** A post takes at most 24 uploads in all, hidden ones included (6 visible as before), and an account at most 200 MB of uploaded images (a soft cap: parallel uploads may pass it by one file).
- **S6** `GET spend` returns the owner's own spend and `capReached` only (`OwnerSpend`); totals across owners stay in `spendSummary` for operator scripts. The `spend_cap_reached` message no longer shows totals; the numbers go to the server log. The spend note keeps only the `type` and `code` of a provider error body.
- **Q8** The comments named in Q8 are rephrased as constraints or removed. Deferred to step 7: `questions-panel.tsx:31`.
- Migrations: `023_studio_logo_source.sql` and `024_studio_photo_source.sql` move logo and older photo provenance from `meta.label` to `meta.source` (applied to `kely_revival`: 17 logos and 7 photos now on `source`, none left on `label`).

Nothing in this round needed the brand-voice session's files (`post/prompts.ts`, `post/material.ts`, `post/select.ts`). `post/pipeline.ts` holds both sessions' edits: this round changed only the variant fan-out at the end of `writeVariants`.

Checks run:

- `.claude/skills/verify-change/scripts/verify.sh --integration`: `tsc: clean`; unit tests 240, pass 240, fail 0; studio integration tests 13, pass 13, fail 0 (new: after a failed render the owner can edit the text or choose another variant, and after a failed generation cannot); September integration suites skipped by the script.
- Canned walkthrough through the real handlers (brand → analyze → questions → answers → generate → choose → render → PDF export): `review`, `variants_ready` with 3 variants, `ready`, PDF exported, $0.
- `studio-reviewer` on the diff: one high finding (the first questions limit sat below the largest real output), three medium (a failed "plan again" lost the last good render, the partial-variant note hid a spending-cap cause, older brand photos still carried provenance in `label`) and four low ones. All were fixed before the final checks above, except the soft upload cap noted under S5.

Files for the commit: `migrations/023_studio_logo_source.sql`, `migrations/024_studio_photo_source.sql`, `src/server/studio/media/{images,vision,color}.ts` (with `src/server/studio/brand/images.ts` removed, moved to `media/images.ts`), `src/server/studio/{api,background,env,openai,request,spend,store}.ts`, `src/server/studio/brand/{analyze,handlers,kit,vision}.ts`, `src/server/studio/post/handlers.ts`, the fan-out hunk of `src/server/studio/post/pipeline.ts`, `src/server/studio/visual/{color,fonts,handlers,illustration,plan,renderer,uploads}.ts`, `src/server/studio/visual/fonts/README.md`, `src/server/studio/visual/fonts/unbounded/`, `src/shared/studio.ts`, `tests/integration/studio-steps.test.ts`, `tests/studio-brand.test.ts`, `tests/studio-visual.test.ts` (one font test; the other new tests there belong to another session), `docs/studio-architecture.md`, `docs/studio-reports/code-review.md`. Not part of it: the brand-voice files and hunks, `post/canned.ts`, `pricing.ts`, `visual/canned.ts`, `scripts/studio-dev.mjs`, `scripts/spike/cases/kely.json`, `docs/studio-reports/{visual,voice}.md`, the `pictureProblems` hunks in `visual/plan.ts`.

## Flaky studio integration teardown (2026-11-23)

About one run in ten of the studio integration suites ended with "terminating connection due to administrator command" as an uncaught exception after every test had passed, and `tests/integration/studio-flow.test.ts` always took about 60 s for under 2 s of tests.

**Cause.** Every studio test file tore down with `pool.end()` and then `DROP DATABASE … WITH (FORCE)`. pg-pool resolves `end()` as soon as its clients are removed from its list and their `end()` is sent, not when the sockets close (`pg-pool` 3.14, `_remove` and `_pulseQueue`). When the forced drop reached Postgres before a closing session's Terminate, Postgres sent that session a FATAL error; the client's idle listener re-emits it as the pool's `error` event, and the app's pool has no `error` listener, so Node raised an uncaught exception. The test runner attributed it to the rewrite test because the client was created there. Background steps also outlived the test that started them (the trailing `appendEvent` and queued progress writes after the status flip), which widened the window. The 60 s were the slide renderer's 60 s idle timer: the redraw test launched Chromium and the process could not exit until the timer closed it. No product step was waiting.

**Fix.**

- `src/server/studio/background.ts`: background steps are tracked, `stepsIdle()` resolves when none is running, and a step's promise settles only after its queued progress writes.
- `tests/integration/studio-teardown.ts` (new), used by all four `tests/integration/studio-*.test.ts` files: waits for `stepsIdle()`, closes the renderer, ends the pool, waits until Postgres holds no session on the test database, then drops it.
- `tests/integration/studio-flow.test.ts`: `settled()` awaits `stepsIdle()` instead of polling the status, so no test leaves work running into the next.

**Checks.** `studio-flow.test.ts` alone: 62.2 s before, 1.7 s after. Twenty consecutive runs of `node --import tsx --test --test-concurrency=1 tests/integration/studio-*.test.ts`: 19 tests, 19 passed, no uncaught exception in any run, 3.1 s per run. `verify.sh --integration`: `tsc: clean`; unit tests 249/249; studio integration tests 19/19.

**Found on the way, not fixed (outside this task's paths).** The app's pool (`src/server/db/index.ts`) has no `error` listener. In production, any idle connection Postgres terminates (a restart, a failover, a managed database scaling to zero) would crash the Node process the same way. Add `pool.on("error", …)` that logs and lets the pool drop the client. Effort S, priority must before deploy.

## Refactoring plan

Each step can be done and verified alone; tests named are the ones to add with it.

1. **Chromium hardening** (S1, S2, S3, P6): sandbox flag, dead proxy and resolver rules, one site read at a time, overall deadline, byte cap. Verify: unit tests plus one live brand analysis locally. *Does not touch the UI.*
2. **Run fencing and recovery** (A1, A2, A3, A4): migration `022` with `run_id`, guarded writes, heartbeat, 180 s timeout, boot sweep, sweep in `listPosts`, fallback only on an HTTP status. Verify: T1 items 1 and 3. *Does not touch the UI.*
3. **Error visibility** (Q1, Q4): request-parsing helper, 500 for internal `ZodError`, richer logs, no silent catches. Verify: T1 item 4.
4. **Deploy shell** (A5, A10 step 1, D1, S4): `studio-start.ts`, lazy `generationMode()`, proxy allowlist, `playwright` in dependencies with one loader, Chromium in the image, asset storage off the local disk, per-owner cap, start-time flag validation, CI (T2). Verify: `docker build` and a container smoke test.
5. **State guard fix** (A6) and **cost fixes** (P2, P3, P4). Verify: T1 item 2.
6. **Server-side deduplication** (Q2 server parts, Q3, Q5, Q7 server parts, A8, Q8 comments, S5, S6). Pure refactors under the existing tests.
7. **With the UI rebuild, not before:** narrow client view types (A7), one `usePolling` hook (P1), one fetch client, client copies of server logic moved to shared (Q2 client parts), delete `brand-workspace.tsx` and decide on `illustration-offer.tsx` (Q6), move `STUDIO_FONTS` to shared (Q7). Doing these now would be thrown away by the rebuild.
8. **Later:** `src/legacy/` and route groups for September code, the import-boundary test, CSP and HSTS, slide-level re-render and asset cleanup, pg-boss if a second instance appears.

Leave as is: the single-router `api.ts` style (small, readable, one place for auth and origin checks); `shared/studio.ts` as one file; the evals SQL outside `store.ts`; the spend guard's global lock and full-table sum; in-process background steps instead of a queue for the first deploy; the 40 file-local exports.

## What is good and should be kept

- Owner scoping in every `store.ts` query, backed by composite `(id, owner_id)` foreign keys and an integration test with a second owner.
- Atomic step start: conditional `UPDATE … WHERE status = ANY(from)` with the running status never in `from`, so a double click or a second tab gets 409.
- The spend guard: worst-case reservation under a transaction-scoped advisory lock, settlement before output validation, unknown outcomes kept at worst case, nothing written in canned mode.
- The model boundary: strict JSON schema tightened in `openai.ts`, `store: false`, zod on every response, "the model supplies content, code owns layout", site text fenced as untrusted.
- The slide renderer's isolation (in-memory resources only, any blocked request fails the render) and its measured checks (overflow, safe margin, contrast against real pixels, fonts).
- The SSRF-safe fetcher with pinned resolution and per-hop redirect checks, and upload handling by signature with re-encoding.
- Canned mode end to end at zero cost, and prompt caching that measurably works.
- Lean tests of owned behaviour and comments that explain why rather than what.
