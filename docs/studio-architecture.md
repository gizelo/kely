# Kely studio: architecture contract

The contract for all code in this repository. It defines boundaries so that foundation, onboarding, post creation and visuals can be built by separate contributors without touching the same files. Product reasoning lives in `reports/Kely план возрождения.md`.

## Principles

- Shared outside `src/server/studio/`: Better Auth (`src/server/auth.ts`), the Postgres pool and Drizzle setup for the auth adapter (`src/server/db`), configuration (`config.ts`, `runtime-settings.ts`), error codes (`errors.ts`), the origin and host checks (`request-boundary.ts`) and the fixed-window rate limiter (`rate-limit.ts`). SSRF-safe address checks and pinned DNS live in `brand/net.ts`, page text extraction in `brand/site.ts`. Export uses `pdf-lib` and `fflate`.
- Slides are designed freely: one model writes them as HTML and CSS, looks at the rendered pictures and corrects them once. That markup is hostile input. It is rebuilt from allow-lists before it is stored or drawn, drawn with JavaScript off and no network, and never sent to a browser client (see Slide design). No other step may emit markup, and no model emits URLs to fetch or tool choices; every model response is a strict JSON schema validated with zod before use.
- Fetched pages, uploads and model output are data, not instructions.
- A person chooses among variants. Models answer binary checks only; no model ranks drafts by quality.

## Layout

```
src/shared/studio.ts              zod schemas and types shared by server and client
src/server/studio/
  openai.ts                       Responses client (raw fetch, strict schema, store:false, 180 s timeout, 300 s for streamed calls, no retries)
  pricing.ts                      the only price table
  spend.ts                        spend guard; the only SQL for studio_spend
  store.ts                        all other SQL for studio_* tables, plus asset bytes (disk, or studio_asset_blob with KELY_STUDIO_ASSET_STORE=db)
  background.ts                   in-process step runner with run fencing and heartbeat, failure recording and logging, startable-status guard
  request.ts                      parseRequest (validates every JSON body and query), size-bounded body, JSON and multipart readers
  env.ts                          KELY_STUDIO_* flags; the only place they are read
  api.ts                          router for /api/studio/*; calls brand/handlers.ts, post/handlers.ts, visual/handlers.ts
  brand/                          onboarding: site facts, brand kit, brief
  media/                          shared by brand and visual: image checks and re-encoding, label cleaning, vision schema and thumbnail, colour maths
  post/                           interview, the post in one call (`compose.ts`), critique, span rewrite
  visual/                         slides and export: design.ts (prompt, schemas, model calls), design-run.ts (steps, limits, resume), sanitize.ts (allow-lists), renderer.ts (Chromium, checks); templates and plan.ts redraw older posts
  evals/                          binary judges and the regression runner
src/app/api/studio/[...path]/route.ts
src/app/studio/                   pages: brand setup, post list, post workspace
src/components/studio/            client components, one folder per feature
src/server/rate-limit.ts          client keys and the fixed-window limiter (sign-in and studio writes)
migrations/001_kely.sql           the whole schema: Better Auth tables, beta_rate_limit, studio_*; later files change it
scripts/studio-dev.mjs            local launcher
```

## Data

`migrations/002_error_beside_ready.sql` lets a row that is not failed keep the error of its last attempt. Everything else is in `migrations/001_kely.sql`: the Better Auth tables (`user`, `session`, `account`, `verification`), `beta_rate_limit` (historical name, used by `rate-limit.ts`) and the studio tables, all prefixed `studio_`. Structured content is JSONB validated by the schemas in `src/shared/studio.ts`.

| Table | Purpose | Key columns |
|---|---|---|
| `studio_brand` | A brand owned by a user; an account may own several | `owner_id`, `name`, `website`, `language`, `facts`, `examples`, `brief`, `kit`, `status` |
| `studio_post` | One post through its lifecycle | `brand_id`, `owner_id`, `platform`, `job`, `idea`, `status`, `questions`, `answers`, `angles`, `chosen_variant_id`, `final_text`, `slides`, `error` |
| `studio_variant` | One drafted variant of a post | `post_id`, `angle`, `draft`, `spans`, `text` |
| `studio_asset` | Rendered slides, exports, logos, illustrations | `owner_id`, `post_id` or `brand_id`, `kind`, `storage_key`, `meta` |
| `studio_asset_blob` | Asset bytes when `KELY_STUDIO_ASSET_STORE=db` | `asset_id`, `owner_id` (references `studio_asset(id, owner_id)`), `bytes` |
| `studio_event` | Append-only product signals for measurement | `owner_id`, `post_id`, `type`, `payload` |
| `studio_spend` | Append-only record of every model call | `owner_id`, `step`, `model`, token counts, `cost_micros`, `status` |
| `studio_guest_grant` | One row per guest account created, for the hourly limits (see Access) | `client_key`, `created_at` |

Every read and write is scoped by `owner_id`; a row belonging to another owner behaves as not found. Child tables carry `owner_id` and reference their parent by `(id, owner_id)`, so a post cannot point at another owner's brand.

Additional columns beyond the key columns: `canned` on brand, post and variant (set when any step returned canned output); `error` on brand; `run_id` on brand and post (the background run that owns the item, see below); `position` and `superseded_at` on variant (regeneration supersedes the old set, nothing is deleted); `size_bytes` and `sha256` on asset; `progress` on brand and post, `title` and `job_inferred` on post. `post.slides` holds either a design, `{ kind: "design", css, slides, images, assetIds, checks }` (sanitised markup, the names its images go by, the rendered PNG per slide), or, on posts made with the templates, a plan `{ look, slides, assetIds }`; `isDesign` tells them apart. `todo` on a design names the work still owed to it (`revise` or `draw`), and `problem` says why the last change did not happen while the slides on show stayed usable. Responses carry a design without `css`, `slides` and `images`, with `texts` (the text pieces of each slide) in their place. Critique spans carry their `replacement` and whether it was `applied`. Asset bytes live under `.local/studio-assets/` (override with `KELY_STUDIO_ASSET_ROOT`), or, with `KELY_STUDIO_ASSET_STORE=db`, in `studio_asset_blob`, written in the same transaction as the asset row; a read takes the stored blob when there is one and the file otherwise.

A brand's name and language come from its site: `POST brands` needs only `website` (until the analysis the name is a guess from the host and the language English). The analysis settles both before any prompt is written (`brand/identity.ts`) and keeps them in memory; they are stored only with a successful analysis, so a reading too thin to analyse (a bot check) never renames the brand. Language: `<html lang>`, overruled by page text that is clearly another supported language, English for anything unsupported. A stored language that is no longer offered reads as English and the row keeps its value. Name: a candidate that spells the host wins (`og:site_name`, a `<title>` segment, the logo's alt text, or a name the page text uses), compared through a spelling skeleton so "Київстар" meets `kyivstar.ua`; without one, `og:site_name`, then a title segment of at most four words, then the logo's alt text only when the title contains it, else the host. Every candidate, `og:site_name` included, is refused if it is longer than 60 characters or six words or reads like a sentence. `kit.origin.name` and `kit.origin.language` record `site` or `user`. Without a recorded value, a brand that has never finished an analysis lets the site decide only what is still the default (the host guess, English), so a name or language sent at creation is the owner's; an analysed brand without the fields counts as `user`. An owner's PATCH that changes either sets `user`, a `user` value is carried over whatever kit a PATCH sends, and a later reading never replaces it. The brief's `sample` is one full sentence copied from the example posts or the site, or absent. Site pictures: an exact copy (sha256) or a near-identical re-encode (difference hash within 3 of 64 bits at the same proportions, compared with earlier site pictures only, not uploads or the logo) is not imported; another crop of the same photograph (the image description's `same_as`) is stored but hidden, keeping the larger.

Brand voice and style are set once per brand as closed choices (`person` company or founder, `emoji`, `hashtags`, `length`, `address` for German) and stored in `kit.style`; read them only through `brandStyle(brand)`. There is no per-post override, and the interface offers one brand per account while the server still supports several. Images collected from the brand's website are brand assets of kind `image` with `meta.source: "site"`; uploads are kind `photo`; logos are kind `logo` with `meta.source` `site` or `upload` (an uploaded logo wins). A post takes up to 6 visible and 24 uploaded images in all, and an account keeps at most 200 MB of uploads; `meta.hidden` keeps any image off the slides. Every stored asset of any kind also counts toward two byte ceilings, checked in `createAsset` under one advisory lock: per owner `KELY_STUDIO_OWNER_MAX_MB` (default 40 in guest mode, otherwise none; `owner_storage_full`, 409) and in total `KELY_STUDIO_TOTAL_MAX_MB` (default 600; `storage_full`, 507). A render stores its slide PNGs in one transaction against their sum (`createAssets`), so it stores all of them or none; before paid work (designing or changing slides, an illustration call) callers check room without the lock (`assertAssetRoom`). A brand reading on a full store finishes without a new logo (an existing one is kept) and without the site pictures that no longer fit, and records why in its notes. A live plan is never offered a placeholder illustration made in canned mode. Nothing an owner can still reach is removed to make room; the one exception to "nothing is deleted" is guest retention (`retention.ts`, see Access), which frees the stored bytes of guests nobody can sign in as any more. Template slides carry code-drawn graphics: the plan names a motif and list icons from enumerated lists and code draws them.

The owner may also upload up to 6 images of posts the company already published: brand assets of kind `reference`, read for their style and never placed on slides; `meta.hidden` takes one out of the reading. One vision call returns closed traits (`postTraitsSchema`), and code in `brand/post-style.ts` turns them into `kit.postStyle.decisions`: the default `look`, the motif family, the illustration style (`ILLUSTRATION_STYLE_LINES`, read with `illustrationStyleLine(kit, look)`) and whether "With pictures" starts on. Site colours stay the palette; the posts' colours are used only when the site gave none (`origin.colors: "posts"`). The look follows the posts unless the owner chose a look or colours of their own. The reading runs during analysis and on `POST brands/:id/post-style`; the model is asked only when the set of usable reference images changed.

The interview is exactly three required questions that the model picks by what it lacks for this post (`purpose` may also be `subject`, `detail`, `who_for`, `next_step`; a question may carry up to four tappable `options`); generation is refused with `answers_required` until all three are answered, and posts made before this rule keep working. Each question carries `why`, one sentence to the owner on why Kely asks (`use` is the writer's note and is never shown). When the owner does not know an answer, `POST posts/:id/questions/:questionId/swap` asks for the same material another way (one model call, same question id, `swappedFrom` keeps the old text, the answer is cleared); a question is swapped once (`swap_used`). The questions call also writes the post's `title` and, when the post was created without `job` (`job_inferred`), decides the kind of post, so the material sent with that call names none; `PATCH posts/:id { job }` corrects it. A post created without `platform` takes the platform of the owner's last post for the brand. A post carries at most one caveat sentence. A `[NEEDS: …]` gap is left only for a detail the post cannot stand without, and names it in the post's language. `generate` writes one finished post; `POST posts/:id/variants` adds another version beside the current ones, until one is chosen and up to `MAX_VERSIONS` (5, else `version_limit_reached`). Every post names two directions it did not take; they are kept in `studio_post.angles` with `kept: false`, and another version takes the next of them before the model is asked for a new one; changing an answer drops them. A failed extra version returns the post to `variants_ready` with `error`. `draft.length_note` tells the owner when a version is shorter than the brand's length (`draft.set_note` exists only on sets of three written before 2026-12-23). `studio_post.with_pictures` (default true) is set with `POST posts/:id/choose`: on, the design is offered the logo and up to four images, the post's own first, then brand and site images whose label fits the text, then the rest; off, only the logo. A design never asks for a generated illustration. Nothing about visuals is asked in the main path.

Brand `status`: `draft` → `analyzing` → `review` → `ready` (confirmed by the user), plus `failed`. Posts can only be created for a `ready` brand. A failed re-read of a `ready` brand returns it to `ready` with `error` recorded, and a re-read that finds too little does not overwrite its facts or kit.

Post `status`: `draft` → `questions_ready` → `generating` → `variants_ready` → `text_final` → `rendering` → `ready`, plus `failed` with `error` and the step that failed. A failed step can be started again by the user; nothing retries on its own. A failed render also lets the owner edit the text, choose another variant or write the variants again, since its input is intact. Every paid design answer is stored before it is drawn, so starting a failed render again never pays for the same answer twice. When a change to slides that are already drawn fails, the post returns to `ready` with the earlier PNGs and the reason in `slides.problem`. A failed or interrupted extra version never costs the finished ones: the post returns to `variants_ready`. `PATCH posts/:id/text { text, redraw: true }` keeps the slides and designs new ones in the background (`rendering`); the old slides stay until the new render succeeds. Without `redraw`, or when no redesign is left, the text is saved, a drawn design stays as it is and the post stays `ready`; template slides are cleared.

Each start of a background step (analyze, generate, render) sets a new `run_id` in the same conditional `UPDATE` that sets the running status. Every write the step makes (variants, status, result, its own failure) is guarded by that `run_id`, so a run that was taken over stops with `stale_run` instead of overwriting the newer one; files it already stored stay unreferenced. A step refreshes `updated_at` before and after each model call, every 30 s while one runs, and around the slide render. A call that does not answer in 180 s (300 s when streamed) is treated as lost. A post or brand left `generating`, `rendering` or `analyzing` with no refresh for 10 minutes is marked `failed` (or, while another version was being written, `variants_ready`) with code `interrupted` when it, or the owner's list, is next read. The first studio request of a new server process marks the same way every step, of any owner, that has not been refreshed since 200 s before the process started, since its process is gone; this, the total in the asset byte ceiling (`store.ts`), the guest-creation count in `guest.ts` and guest retention in `retention.ts` (see Access) are the studio statements not scoped by `owner_id`.

A long step records where it is in `progress` (`stepProgressSchema`): its `step`, the run's `startedAt`, the current `stage` and the stages `done` (in `STEP_STAGES` order: analyze `pages`, `pictures`, `facts`, `brief`; generate `write`, `check`; render `plan`, `pictures`, `render`), `counts` such as facts kept, the number of the `version` being written or pictures made. The step starts it in the same `UPDATE` that sets the running status and updates it with `reportStage` and `reportCount` (`background.ts`), written in order and only while the run owns the item; a failed progress write never fails the step. The step clears it when it ends.

Both Chromium uses start with an environment that holds none of the server's secrets (`chromiumEnv`) and with a dead proxy and resolver, so anything that is not answered through `route` goes nowhere. Site reading always runs with the Chromium sandbox on; when the browser cannot start (a plain Docker container forbids the user namespaces the sandbox needs), or with `KELY_STUDIO_SITE_RENDER=false`, it reads the site by static fetch only. The slide renderer runs sandboxed too, unless `KELY_STUDIO_RENDER_NO_SANDBOX=true`, the one way to render slides on such a host. Its page is sanitised model markup (or our own templates) with assets answered from memory and every other request aborted; a design is drawn with JavaScript off. With the switch on, the sanitiser, the missing scripts and the closed network are what stands between that markup and the container. Site reading runs one analysis at a time per process (a waiting analysis fails with `site_busy` after 5 minutes), under a 140 s deadline that closes the browser and keeps the pages already read (`site_timeout` if none), with at most 30 MB and 8 parallel fetches through the browser per analysis. A slide render that takes longer than `KELY_STUDIO_RENDER_DEADLINE_S` (default 90) closes the renderer and fails with `render_timeout`; the renderer stays open `KELY_STUDIO_RENDER_WARM_S` (default 60) after a render.

### Slide design

`POST posts/:id/render` designs the slides of a chosen text in two model calls:

1. `slide_design` gets the brand, facts, answers, the final caption and the available images, and returns shared CSS and one to six slides. The caption is fixed input; with `caption: null` the engine (`design.ts`) asks the model for the caption as well, which no endpoint uses.
2. The slides are drawn and checked: text outside its slide and a picture that did not load are errors, text under 28 px is a warning.
3. `slide_revision` gets the pictures and the findings and returns only the slides that change. They are drawn and checked again, and that render is kept unless it has more errors than the first.

When the revision fails, a first render without errors is kept. With errors the step fails as `failed(render)`; starting it again repeats the revision only, and if that fails too the first render is kept with its findings shown.

`sanitize.ts` parses the markup and writes it again from allow-lists of HTML and SVG tags, attributes, CSS properties and CSS functions. Scripts, event handlers, frames, forms, `@import`, `@font-face` and every URL except `assets/<listed name>` and `#id` are dropped, and `position: fixed` becomes `absolute`. Inline `!important` styles fix the size and place of each slide, which the design's CSS cannot outrank. A design that still cannot be drawn (`design_undrawable`) is dropped for the slides from before and does not count. Site text, answers and the owner's requests are quoted in the prompt as material, not instructions.

The owner changes drawn slides in three ways:

- `render { replan: true }`, or saving the text with `redraw`: a new design. No design starts while the text has `[NEEDS: …]` gaps (`gaps_left`, 409); saving such a text only saves it. `MAX_SLIDE_REDESIGNS` (3) per post, not counting the first design; then `redesign_limit_reached` (409). Choosing another variant and writing the variants again need a redesign too, so they are refused at the limit instead of leaving the post without slides.
- `revise-slides { request }` (no screen calls it yet): one `slide_words` call changes the slides as asked, without a second look. `MAX_SLIDE_WORD_EDITS` (10) per post, then `word_edit_limit_reached` (409). A request that changes nothing ends with `nothing_changed` in `slides.problem`.
- `render { texts }`: text edited by hand, drawn without a model and without a limit.

Uses are counted from `slide_design_used` and `slide_words_used` events, written when a call returned slides. A call that failed is not counted, so a post is never left without slides and without a way to get them; what failed calls cost is bounded by the spend caps. `slideChanges` in a post's response says what is left.

A post made with the templates redraws from its stored plan (`render` with `look`, `slides` or nothing); `replan` turns it into a design. In canned mode the design is cut from the caption, labelled `[Canned]`, and drawn by the same renderer.

## Model calls

| Step | Model | Notes |
|---|---|---|
| Brand facts | `gpt-6.1-terra` | Candidate facts with quotes from the site pages; every quote is checked against the page |
| Brand brief | `gpt-6.1-terra` | From site facts and example posts |
| Interview questions | `gpt-6-luna` | 3–4 questions for the post job |
| Post, another version | `gpt-6.3-astra` | One call returns the reader, the point, the finished post and two other directions; streamed. Another version sees the posts already written |
| Critique | `gpt-6.2-sol` | Returns spans only: cliché, unsupported claim, off style, or the sentence that has to carry a condition the post needs and leaves out (`missing_caveat`). A filler flag is ignored when the cut would take the post below its length setting |
| Span rewrite | `gpt-6.3-astra` | Flagged spans only; same developer message as the post. The first fix on a post was measured with no cache hit, later ones hit |
| Slide design | `gpt-6.3-astra` | Slides as HTML and CSS; streamed, at most 10,000 output tokens |
| Slide revision, slide change by request | `gpt-6.3-astra` | Sees the rendered slides, returns only those that change; streamed, at most 6,000 output tokens |
| Brand post style | `gpt-6-luna` (fallback `gpt-6.1-terra`) | Closed traits from up to 6 published-post images, downscaled to 512 px, `detail: low`; only when the set of reference images changed |
| Illustration (optional) | `gpt-image-2.6-flare` | One image per explicit request on a post, price shown first; no text in the image. Needs `KELY_STUDIO_IMAGES_LIVE=true` on top of `KELY_STUDIO_LIVE=true`, otherwise a labelled placeholder is drawn by code in canned mode, and live text without live images refuses with `illustration_off` (409) |

Model IDs live in one config object so they can be swapped for A/B runs.

### Spend guard

Before each call the guard, under a Postgres advisory lock, sums `studio_spend` (settled cost plus the worst case of every pending call) and refuses if the total plus the call's worst case exceeds `KELY_STUDIO_SPEND_CAP_USD` (default 7, code `spend_cap_reached`). With `KELY_STUDIO_OWNER_CAP_USD` set (or in guest mode, where it defaults to 0.5), the same locked transaction also sums the calling owner's rows the same way and refuses above that ceiling with `owner_spend_cap_reached`; the global cap stays the hard ceiling. An OpenAI 429 about quota or billing fails the step with `provider_quota`. All three say in plain words that the beta budget is used up for now and that the work is kept (`isBudgetStop` in `spend.ts`). Worst case bills every input token at the cache-write rate and the full `max_output_tokens`; a request that could pass 272,000 input tokens, where prices rise, is refused (`model_input_too_long`). The slides of one post reserve $0.86 to $0.98 for both calls and cost $0.13 to $0.23 in the first three live posts (a change by request about $0.07), so a guest at the default owner cap of 0.5 can be refused the design, its revision or a redesign. A call is recorded as `pending` before dispatch and settled from the response `usage`; a call with an unknown outcome (no response, unreadable body, no usage block) keeps its worst case; an HTTP error response is booked at $0. Canned calls write nothing to `studio_spend`. No automatic retries on the same model. A step with a `fallback` model asks it once when the provider answered that it cannot serve the model (HTTP 5xx, or a 429 that is not about quota or billing); a call with no response is never repeated, because it may have been billed.

Live calls require `KELY_STUDIO_LIVE=true`. Without it every step returns clearly labelled canned output so the whole flow can be exercised at zero cost. The key is read at call time from `OPENAI_API_KEY`; it is never logged, stored or sent to the client.

## HTTP

All under `/api/studio`, JSON, session required, same origin and host checks as the auth route (`request-boundary.ts`).

- `GET/POST brands`, `GET/PATCH brands/:id`, `POST brands/:id/analyze`. Every response for one brand (`GET`, `PATCH`, `analyze`, `POST brands/:id/assets`) is a `BrandView`: the brand plus `readingNotes`, what its latest analysis could not do, in the owner's words. They live in `payload.ownerNotes` of the latest `brand_analyzed` or `brand_analysis_short` event (no column); `payload.notes` keeps the raw notes for diagnosis, and notes about single pages reach the owner as one sentence (`siteNotesForOwner`). The brand check and the brand page show them when there are any.
- `GET/POST posts`, `GET/PATCH posts/:id`, `POST posts/:id/questions`, `POST posts/:id/questions/:questionId/swap`, `POST posts/:id/variants`, `POST posts/:id/answers`, `POST posts/:id/generate`, `POST posts/:id/choose`, `PATCH posts/:id/text`, `POST posts/:id/render`, `POST posts/:id/revise-slides`, `GET posts/:id/export`
- `POST/PATCH posts/:id/assets` (photos and screenshots for one post), `GET/POST posts/:id/illustration` (quote, then one generated image)
- `POST brands/:id/assets` (logo and brand photos)
- `GET/POST brands/:id/references` (images of the company's published posts: list with the style read from them and whether it is out of date; multipart upload), `POST brands/:id/post-style` (read the style again)
- `GET assets/:id`, `PATCH assets/:id` (label or hide a brand photo or site image; hide a reference image)
- `GET spend` (the owner's own spend and whether the shared cap still has room; totals across owners stay on the server)

Request bodies are limited to 128 kB (a brand carries up to 20 example posts). There are no DELETE endpoints; the only rows the server deletes are those of guest retention (see Access). Request and response shapes are the `*RequestSchema` schemas and `*Response` types in `src/shared/studio.ts`; requests are checked only through `parseRequest` (`request.ts`), so a bad request is `400 invalid_input` naming the fields, while a schema failure anywhere else (a stored row, model or canned output) is a logged `500 server_error`. Long steps (analyze, generate, render) run in-process after the request returns; the client polls `GET posts/:id`. State lives in the database, so a reload resumes where it was.

## Pages

- `/studio` — entry: brand setup when the user has no brand, otherwise the post list.
- `/studio/brand/:id` — brand setup and review.
- `/studio/post/:id` — the post workspace: questions, variants, edit, slides, export.
- `/studio/brand/new` — create a brand; `/studio/brand` redirects to the latest brand.
- `/studio/sign-in`, `/studio/sign-up` — account access; signed-out visitors to any studio page land on sign-in (on `/` in guest mode).

### Access

Sign-up with email for local use is enabled by `KELY_STUDIO_SIGNUP=true`, and it is always closed when `KELY_RUNTIME=cloud`.

Guest mode, `KELY_STUDIO_GUEST=true` (local and cloud): submitting the landing's site field sends `POST /api/auth/sign-in/anonymous`, which creates a real `user` row with `is_anonymous` (Better Auth's `anonymous` plugin) and the usual session cookie, then creates the one brand and starts its reading. No name, email or password is asked; the account's email is a placeholder on `guest.kely.invalid` and is never shown. The route answers `{ existing: true }` without creating anything when the request already carries any session, refuses without the flag (`403 GUEST_CLOSED`, and the landing falls back to sign-up), keeps the host and origin checks, and counts each new guest in `studio_guest_grant` (`guest.ts`, its own SQL beside `store.ts`): at most 5 per client address and 60 in total per hour (`guest_rate_limited`). The client address is the last `X-Forwarded-For` entry, an IPv6 address counted by its /64; Better Auth's own limiter is off for this path because it pools every visitor behind a proxy into one bucket. The visitor's request body is never read. A guest is an ordinary owner for every studio query. Guest rows are never deleted (studio rows reference `user` without cascade), so the plugin's deletion of an anonymous user on a later sign-in is turned off. Guest retention (`retention.ts`) is the one exception to "nothing is deleted": a guest is unreachable once its `user` row is anonymous, older than a day, and has no `session` with `expires_at` in the future (Better Auth deletes an expired session when it is presented and pushes `expires_at` forward on use, and a guest has nothing else to sign in with). For such guests it deletes their `studio_asset_blob` and `studio_asset` rows, and the files under the asset root for assets stored on disk, in one transaction under a try-advisory lock, so their bytes stop counting toward the ceilings. Their `user`, brands, posts, variants, events and every `studio_spend` row stay (the spend caps are sums over `studio_spend`, and nothing cascades). It runs once in `scripts/cloud-start.ts` before Next.js starts and in the background after a guest grant, at most once an hour per process; it never fails a request and logs only the counts of accounts, assets and bytes freed. In guest mode `/studio/sign-up` redirects to `/`, signed-out studio pages go to `/`, and the shell shows "Your work stays in this browser for 7 days after your last visit." instead of the account menu: a guest has nothing to sign back in with, and the work is reachable as long as the session (Better Auth's default: 7 days, extended at most once a day while in use).

## Ownership of files during parallel work

| Area | Owns |
|---|---|
| Foundation | `src/shared/studio.ts`, `src/server/studio/media/`, `openai.ts`, `pricing.ts`, `spend.ts`, `store.ts`, `api.ts`, the route file, the migration, `scripts/studio-dev.mjs`, the page shell and navigation, the auth flag |
| Onboarding | `src/server/studio/brand/`, `src/components/studio/brand/`, `/studio/brand/` pages |
| Post creation | `src/server/studio/post/`, `src/components/studio/post/` except the edit and export screens |
| Visuals | `src/server/studio/visual/`, `src/components/studio/post/edit.tsx`, `src/components/studio/post/export.tsx` |
| Measurement | `src/server/studio/evals/` |

A change outside your area goes through the foundation owner. Foundation ships typed stubs for every handler so the other areas fill in bodies rather than edit the router.
