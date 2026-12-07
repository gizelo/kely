# Studio interface: C1 Saffron build (phase 1)

> Dated report. Since 2026-12-07 the repository holds only studio (`docs/studio-reports/clean-project.md`): the September app is gone, migrations 001–029 are one `migrations/001_kely.sql`, the local database is `kely` (not `kely_revival` or `kely_fixture`), and the work is on `main`.

21 November 2026. The C1 Saffron design (`docs/design-research/proposal.md`, `output/design-research/designs/system-C1/`, `screens-C1/`) is built into the app on the current API. Nothing under `src/server/`, `src/app/api/`, `src/shared/` or `migrations/` changed. Phase 2 (server support listed under "API needs") waits for the go-ahead.

## What is built

**Foundation**
- `src/app/kely.css` is the single source of styling: the C1 tokens as CSS custom properties, the type scale with its 390 twins under 760 px, the 20 components with their states (`k-*`), the screens layer (`s-*`) and the landing (`l-*`). Reduced motion zeroes every duration and stills the spinner. Focus: 2 px gap and a 2 px ink ring, saffron on dark surfaces.
- Fonts: Alegreya (variable, roman and italic) and Alegreya Sans 400/500/700/800 with italic, both `latin` + `cyrillic`, self-hosted by `next/font` in `src/app/layout.tsx`. Favicon is the dash pill (`src/app/icon.svg`).
- The root layout loads only Kely Saffron. The September `globals.css` (5,700 lines, Tailwind preflight) is no longer on studio pages; the four September routes keep it through their own `layout.tsx` (`login`, `invite`, `recover`, `beta-info`).

**Client infrastructure (code-review step 7)**
- One fetch client, `src/components/studio/client.ts`, for the studio API, uploads and the three auth calls. It replaces `studio/api.ts`, `brand/upload.ts` and the inline fetches in `variants-panel`, `post-images` and `illustration-offer`.
- One polling hook, `use-polling.ts` (no overlap, keeps the screen on a failed poll), used by the brand page, the post page and the posts list.
- Narrow client view types in `view.ts` (`PostVM`, `VariantVM`, `AssetVM`, `PostRowVM`, `BrandVM`, `BrandForPost`). Server pages map the store views into them before anything reaches the browser, so angle checks, critique reasons, rejected angles and example posts are no longer in the page payload. Fetch responses are mapped the same way on arrival.
- Client copies of server logic now live once in `view.ts` (answered questions, gaps, owner facts). Moving them into `src/shared/` is phase 2, because `shared/` was closed in this phase. The client no longer imports `STUDIO_FONTS` from `src/server/` (the font picker is gone: fonts are Kely's job).
- `tab-signal.ts`: tab title while a long step runs and when it ends, an opt-in browser notification, and elapsed time.

**Screens, in flow order** (all wired to the existing API)

| Screen | Route | Notes |
|---|---|---|
| Landing | `/` | Whole page from the design. The site field fetches nothing; it carries the address to sign-up. |
| Account | `/studio/sign-up?site=…`, `/studio/sign-in?site=…` | Shows truthfully that reading starts once the account exists. After sign-up the brand is created from the address and the analysis starts at once. Email-taken error offers "Sign in instead", which carries the site; after sign-in the site screen asks before reading. |
| Which site | `/studio/brand/new` | For an account without a brand; also takes pasted text when there is no site. |
| Reading | `/studio/brand/:id` while `analyzing` | Wait panel, tab title, optional browser notification, polls until done. |
| Reading failed / stopped | same, `failed` or `draft` | "I couldn't read…" with the server's message, "Kept so far", retry the address or paste text instead; "Finish reading" when it stopped with facts kept. |
| Brand check | same, `review` | One sentence, three guesses (name, audience, voice) with "That's right / Change it", facts folded with remove, colours, logo, pictures with Kely's kept-off ones flagged; action bar confirms. Name and language can be corrected here. |
| Posts, empty | `/studio` | "Your first post starts with one sentence." |
| New post + posts list | `/studio` | Kely bubble, idea field, optional screenshot or photo, "For LinkedIn · an update — change"; list with statuses that poll while a post is being written. |
| Questions | `/studio/post/:id` | One at a time, progress dashes, earlier answers as bubbles with "Change", tappable `options` as chips, Ctrl/⌘+Enter to go on; a draft answer is saved when the field loses focus. |
| Writing wait | same, `generating` | Wait panel, three skeleton pitches, tab title and notification. |
| Three pitches + open version | same, `variants_ready` | Radiogroup of three pitches (angle form label, idea, first line, source, words, gaps), the selected one open with its sources, `length_note` and `set_note` shown quietly, "Kely cut N stock phrases". Action bar: "With pictures from your site" (on by default), "Show me three more", "Use the story". Choosing starts the slides on its own. |
| Edit beside slides | same, `text_final` / `rendering` / `ready` / failed render | Text editor with gap fields ("Put it in" / "Leave it out"), word and character count, undo, "Back to Kely's version"; slides grid with drawing state and issues outlined; slide options (look, text of one slide, the post's own pictures, plan again). Download stays closed while a gap is open, the text is unsaved or the slides are not drawn. |
| Export | same, `ready`, after "Download for …" | One main download per platform (LinkedIn carousel: PDF; Instagram: PNGs in a ZIP; single image: PNG), "Copy caption" with a toast, other formats folded. |
| Brand page | `/studio/brand/:id`, `ready` | Voice controls saved as you go, language, the description Kely uses, facts with sources (remove, add), colours (pick, then save), logo replace, pictures on/off, add photos, read the site again. |

Error states built: account (email taken, short password, wrong password), site didn't open, reading stopped, idea too short, questions failed, writing stopped, slides failed (copy caption still works), a slide with a problem (dashed outline and the check's message), re-reading failed, add-a-fact empty, wrong photo file, every request failure as an inline error with the server's message.

## What is built but honestly limited until the server supports it

- Waiting screens list what Kely does, but no stage is marked done or current, and the elapsed time appears only in the browser that started the step. Nothing is invented.
- "I don't know" appears only on questions the server allows to skip (older posts). On the three required questions it is hidden.
- "Why I ask" under each question is not shown: the question's `use` field is written for the writer ("The writer will explain…"), not for the owner.
- "Write this one again", the voice button, inline fact highlights with footnote numbers, "found so far" during reading and the "Give it its own slide" fix are not shown.
- Saving edited text redraws all the slides through a new plan (one model call, about USD 0.01), behind an explicit "Save and redraw the slides" button, because the server clears the slides on every text change.
- The kind of post is not inferred: it starts as "an update" and can be changed with "change". The platform is remembered from the last post on the client.
- The brand starts with a working name from the address ("girex.io" → "Girex") and English; the brand check offers both for correction.

## Departures from the artboards and why

- The landing hero example says "Example", not "Real output", because the text is not a stored Kely run (Robert's decision 7 wants a real run there before launch). The Fieldnote sections say that Fieldnote is invented.
- Pricing ("Three posts free", `[PRICE]`), "Two free posts left", "Privacy · Terms · hello@kely.app" and "Write to us" are left out: there is no price, quota, policy page or inbox yet, and the page must not promise them.
- Variant labels come from the angle's `form` (The story, Step by step, The result first, Problem and fix, One detail up close, The opinion). The design's "The number" and "The mistake" are not forms the server produces.
- The top bar on the post page uses the wide column so the edit screen can sit text beside slides at 1312 px; the other post screens keep the 980 px column inside it.

## Removed files

The old interface, deleted on 23 November 2026 with Robert's "да" (nothing imported these files):

- `src/components/studio/`: `api.ts`, `types.ts`, `auth-form.tsx`, `new-post.tsx`, `sign-out.tsx`, `status.tsx`, `post-workspace.tsx`, `brand-workspace.tsx`
- `src/components/studio/brand/`: `brand-flow.tsx`, `brand-review-panel.tsx`, `brand-setup-panel.tsx`, `style-controls.tsx`, `upload.ts`, `brand-images.tsx`
- `src/components/studio/post/`: `questions-panel.tsx`, `variants-panel.tsx`, `text-panel.tsx`, `needs.tsx`, `post.module.css`
- `src/components/studio/visual/`: `slides-panel.tsx`, `export-panel.tsx`, `post-images.tsx`, `illustration-offer.tsx`, `visual.module.css`
- `src/app/studio/studio.css`, `src/app/studio/brand/brand.css`

`src/components/studio/shell.tsx` was rewritten in place. Outside the studio folders nothing was removed: `src/components/marketing.tsx` (the old landing) is still used by the September `kely-app.tsx`.

## API needs

Ordered by how much the flow suffers without them. Shapes are what the interface wants; field names follow `src/shared/studio.ts`.

1. **Real progress for long steps.** Add to `PostView` and `Brand`:
   ```ts
   progress: { step: "analyze" | "generate" | "render"; startedAt: string; stages: { id: string; label: string; state: "done" | "now" | "todo"; detail?: string }[] } | null
   ```
   Generate stages: `angles` ("Found 9 angles in your three answers"), `filter` ("Kept 3 that rest on different answers"), `drafts` ("1 of 3 done"), `critique`. Analyze: `pages` (with count), `facts`, `kit`, `brief`. Render: `plan`, `render`, `checks`. Written by the step runner under its `run_id`; `startedAt` is the run start, not the heartbeat. Without it the wait panel cannot say where Kely is or how long it has been running after a reload.

2. **Slides follow the text without a new plan.** `PATCH posts/:id/text` with `{ text, redraw?: true }`: keep the plan, re-slot only the slides whose source lines changed (no model call when slots can be cut from the new text; a plan call only when they cannot), set status `rendering`, and return `slides.stale: number[]` for the slides being redrawn. Today every save clears the slides and the client must call `render` with a fresh plan.

3. **"I don't know" on a required question.** `POST posts/:id/questions/:questionId/swap` `{}` → `PostResponse` with that question replaced in place (same id, new `question`, `use`, `options`, plus `swappedFrom: string`); 409 `swap_used` on a second try. One model call through the guard.

4. **Rewrite one version.** `POST posts/:id/variants/:variantId/rewrite` `{}` → status `generating` with `rewriting: variantId`; the new variant takes the old one's `position`, the old one is superseded, the other two stay. Powers "Write this one again".

5. **Brand name and language from the site.** `POST brands` with `{ website }` alone (`name` and `language` optional); the analysis sets `name` from `og:site_name` / title and `language` from `<html lang>` or the text, recorded in `kit.origin.name` and `kit.origin.language` as `"site" | "user"`. Today the client guesses the name from the host and sends English.

6. **Infer the kind of post.** `job` optional on `POST posts`; the questions step infers it from the idea and returns `job` with `jobInferred: true`, still changeable later (`PATCH posts/:id { job }`). Optionally default `platform` to the owner's last post on the server.

7. **Where each claim sits in the text.** `draft.refs: { ref: string; start: number; end: number }[]` (offsets into `variant.text`, recomputed after rewrites) so the open version can highlight facts and number the footnotes, as in the design.

8. **Keep a ready brand ready when re-reading fails.** A failed `analyze` on a brand that was `ready` should keep `status: "ready"` and the previous facts, brief and kit, and report the failure in `error`. Today it becomes `failed` and new posts are refused.

9. **Partial results.** Generation that stops after one variant keeps the variants written (`variants` with `position`, post `failed` with `error.step: "generate"`, a `POST posts/:id/generate { missingOnly: true }` to write the rest). Analysis writes facts as they are verified so "Found so far" can fill in.

10. **A short title per post.** `post.title` (at most 60 characters), written by the questions step. The client now cuts the idea at the first clause.

11. **The narrow view on the wire.** Return `toPostVM`-shaped posts and `toBrandVM`-shaped brands from the API (move the mappers next to the handlers or into `shared/`), and give stored schemas defaults for older rows (code review A7). Move the client helpers in `view.ts` that mirror server rules (`isAnswered`, gaps, `linesToFacts`) and the slot rules check in the slide text editor into `shared/`.

12. **Slide fixes as choices.** A slide check that Kely fixed by cutting text carries `fix: { applied: string; alternatives: ("own_slide" | "restore")[] }`, and `POST posts/:id/render { fix: { slide, choice } }` applies one. Powers "Keep it short / Give it its own slide".

13. **An owner-facing reason per question.** `question.why` (one short sentence to the owner, e.g. "A real number is the line people remember"), written with the questions. Powers "Why I ask".

Not server work, noted for completeness: voice answers (browser speech recognition), email when ready (decision 6 says no email in v1), pricing and quotas.

## Checks

Run 21 November 2026 on the shared live server at 3130 (real OpenAI text calls; images not live, so the illustration slide shows the server's labelled placeholder).

- `verify.sh --integration`: tsc clean; unit 240/240; studio integration 13/13; September suites skipped.
- Walkthrough as a new user (headless Playwright, account `ui-c1-20261121-…@kely.test`): landing → "Read my site" with girex.io → sign-up → reading (about 30 s) → brand check → confirm → empty posts → too-short idea error → new post → three questions → writing (about 40 s) → three pitches → second pitch opened → "Use the story" → slides drawing on their own → edit with a gap → gap filled → "Save and redraw the slides" → export → posts list. Screenshots at 1400 and 390 in `output/studio/ui/` (`01`–`17`).
- States (`20`–`26`): brand page, add-a-fact error, email already used, wrong password, landing address error, a site that cannot be read (`no-such-site-kely.invalid`, no model call), keyboard focus on the landing.
- No horizontal scroll on any screenshot at either width (`scrollWidth − innerWidth = 0` on every page).
- Keyboard: skip link on every page, focus ring 2 px solid ink with offset (measured), segmented controls move with arrow keys, the account menu closes on Escape and returns focus.
- Reduced motion: with `prefers-reduced-motion: reduce` the arrival animation computes to `none 0s`; the spinner stands still.
- Contrast: every text pair in the build measured at WCAG AA or better; the one failure found (gap tag on the selected saffron pitch, 3.77:1) now uses ink.
- Polling keeps the layout: wait panels and skeleton pitches hold the space of what replaces them; the slide grid keeps its frames while drawing.
- Spend for this build: USD 0.063 (18 calls: one brand reading, one set of questions, one set of three versions, two slide plans). Whole database before 1.3781, after 1.4406 (other sessions ran in between).

Found and fixed during the checks: a hydration mismatch from reading the step's start time during render; the answer to the last question could be lost when the page reloaded (other sessions' edits reload the shared dev server), so answers are now also saved when the field loses focus; internal fact ids ("(F1)") and "Inferred:" in brief text are no longer shown; two versions with the same form are told apart ("Another story"); the post page's top bar follows the wide edit layout.

Review by the `studio-reviewer` agent: no security or owner-scoping problems (no open redirect from `?site=`, no unsafe HTML, every read scoped to the owner). Fixed from its findings: "Write three new versions" after changing an answer now asks first, because it replaces the chosen version and the owner's edits (the confirms now say "replaced", which is what the server does); the save button warns that saving plans the slides again and replaces hand-edited slide text; signing in with `?site=` no longer starts a paid reading by itself (it opens the site screen, which asks); a failed picture upload on a new post is shown with "Go on without the picture"; new fact ids take free numbers in F1–F99 and too many facts are refused with a sentence instead of being dropped; the shell receives only the brand's id and name; the landing example's byline no longer reads like a real run.

Open question for Robert: choosing a version with "With pictures" on starts the slides, and the planner may ask for up to two generated illustrations with no price shown. The contract allows that in the `with_pictures` paragraph but says "price shown first" in the model-calls table. Today images are not live, so the placeholder is drawn at $0; once `KELY_STUDIO_IMAGES_LIVE=true`, decide which rule wins.

Not verified: the questions screen with tappable options (this run's questions came without `options`), the writing-stopped and slides-failed screens (they need a failed model or render step), Instagram export, Russian and German brands, real screen readers.

## Phase 2: server support for the new flow (21–22 November 2026)

The contract in `docs/studio-architecture.md` describes all of this; here is what the interface gets from it.

| API need (rank) | Built | Interface |
|---|---|---|
| 1. Real progress | `progress` on post and brand (migration 025), written by each step under its run id (`reportStage`, `reportCount`), cleared at the end and by the interrupted sweeps | Wait panels for reading, writing, rewriting and slides mark the real stage with counts ("Found 9 angles", "1 of 3 done", "Opened 6 pages") and the elapsed time since the run started, the same after a reload or in another browser; the posts list shows "Writing · 1:12" |
| 2. Slides follow the text | `PATCH posts/:id/text { redraw: true }` keeps the slides (marked `stale`) and plans new ones in the background; a failed redraw plans again on retry instead of drawing the old plan | One "Save and redraw the slides"; the old slides stay on screen, dimmed, until the new ones replace them. Redrawing only the touched slides is not built: every save is one plan call (about USD 0.01) |
| 3. "I don't know" | `POST posts/:id/questions/:questionId/swap`, once per question (`swap_used`) | The required question shows "I don't know"; the owner's "I don't know" and the question asked another way appear as bubbles; the button is then disabled with the reason |
| 4. Rewrite one version | `POST posts/:id/variants/:variantId/rewrite`, before a choice; a failed rewrite returns to the three with the error | "Write this one again" on the open version; the other two pitches stay on screen while it is written; the new one opens in the same place |
| 5. Name and language from the site | not built | The brand check still offers both for correction |
| 6. Kind of post and platform | `POST posts` without `job` (inferred with the questions) or `platform` (the last post's); `PATCH posts/:id { job }` while the questions can be asked again | The new-post form says Kely reads the kind from the idea; the questions screen says "Kely reads this as a launch for LinkedIn · change", which asks again for the chosen kind |
| 7. Claims in the text | not built | Sources stay in the side column |
| 8. Ready brand stays ready | a failed or interrupted re-read of a confirmed brand returns to `ready` and keeps its facts | The brand page shows "I couldn't read the site this time. Your facts, voice and pictures are as they were." |
| 9. Partial results | partly (a failed rewrite keeps the three) | — |
| 10. Title | `post.title` from the questions step | Headings and the posts list use it |
| 11. Narrow view, shared rules | `unansweredRequired`, `isAnswered`, `gapsIn`, `linesToFacts` live in `src/shared/studio.ts`; the wire still sends the full view | The client maps to its view types on arrival as before |
| 12. Slide fix choices | not built | Problems show as an outline and the check's message |
| 13. "Why I ask" | `question.why` from the questions and the swap | Shown under each question |

Also: the brand page's "Your published posts" section (server by the `brand-voice` session) as specified in `docs/studio-reports/voice.md`: hint, "Add posts" for up to six images, thumbnails with "Don't use" / "Use again", one read per batch ("Reading your posts…"), the plain line of what was read, the stale, not-posts, failure and limit states; the look section says which look slides use. Pages with the floating action bar have room under the last content (120 px, 220 px at 390), checked by scrolling to the end at both widths.

**Checks.** `verify.sh --integration`: tsc clean, unit 244/244, studio integration 17/17 (four in `tests/integration/studio-flow.test.ts`: inferred kind and remembered platform, the one-time swap, rewriting one version, a redraw that keeps the slides and marks them stale). Live walkthrough as a new user (`ui-p2-20261121-…@kely.test`, girex.io), screenshots `output/studio/ui/p2-*` at 1400 and 390, no horizontal scroll anywhere: reading with its live stage, brand check, three published posts read (Kely kept the Editorial look and chose soft 3D pictures), a question with its reason, "I don't know" and the question asked another way, writing with live stages, three pitches, "Write this one again" with the other two on screen, slides with pictures, a text save with the old slides dimmed while redrawn, export, posts list. This run's planner put the site's card photo on the picture slide, so no illustration was generated and the live-illustration path is not shown in these screenshots. Spend for phase 2: USD 0.089 (25 calls); whole database 1.4409 before, 1.5299 after.

**Review.** `studio-reviewer` on the phase-2 diff found no scoping, spend-guard or run-id gaps. Fixed from its findings: a failed redraw could have been retried into a ready post with the old slides; the kind of post could be changed after the questions without asking them again; the interrupted sweep ignored "keep ready" and left `progress` set; the swap prompt carried model-written questions in its instructions (now data in the user message); two parallel swaps could both apply; a failed single rewrite sent the owner to the questions.

**Not built, and why.** Selective slide redraw (needs a mapping from text lines to slide slots that the planner does not keep), claim positions in the text and slide fix choices (both need new planner and writer output), name and language from the site (the analysis would have to rename a brand the owner may already have named), the narrow view on the wire (pages already send only the narrow view; the JSON API still returns the full one).

## Landing: real output (22 November 2026)

The hero's "Real output" block now shows a real Kely run, unchanged: the full text of the chosen version, its source and the cover slide.

- Account `kely-landing-20261122-mwqujmnw@kely.test`, brand "Kely" (`5266c626-ec8a-4188-8d51-7cf2c2e83db0`) built from seven pasted facts, no site; voice company, medium, no emoji, no hashtags; colours `#2B1F17` / `#3A2B20` / `#FFF8EC` / `#F2C14E`, Source Serif 4 and Inter.
- Post `03126890-fdc6-40d2-a97b-25ec991eb00b`, LinkedIn, idea "Why Kely asks three questions before it writes anything", made 21 November 2026 at 20:16 UTC. Question 2 was asked another way once ("I don't know"); the three given answers went to the three questions. Version 1 of 3 chosen, with pictures; five slides, the second with a generated illustration.
- In the landing: `src/components/landing/example.ts` holds the six paragraphs (checked word for word against the stored final text), the source "Built on · Your answer 1" with the owner's answer, and `public/landing/kely-cover.png`, the rendered cover PNG as stored.
- Cost USD 0.115 including one illustration.

Also fixed: a post with one slide shows it at up to 400 px wide on the edit screen instead of a third of the column; the answer field on the questions screen has a visible "Your answer" label, and its accessible name is the question plus that label. Clicking the field's top edge and clicking the label both focus the field. The single-slide layout was not seen on a real single-slide post. Screenshots: `output/studio/ui/landing-real-output-1400.png`, `-390.png`, `questions-answer-label-1400.png`.
