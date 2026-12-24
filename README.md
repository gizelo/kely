# Kely

Kely writes and designs social posts for founders and small businesses: LinkedIn or Instagram, one image or a carousel of up to six slides. The owner gives the business substance; the copy and the visuals are Kely's job.

Status: a private beta by link, run on free hosting. Accounts are browser-bound guests; there is no registration and no billing.

## The flow

1. **Site.** The owner enters the business's website on the landing page. Kely creates a guest account and reads the site: facts, name, language, logo, colours, photos, graphics and the look of the pages.
2. **Brand check.** Kely shows what it understood (what the business does, the voice, the look) and the owner confirms or corrects each part.
3. **Idea.** The owner says what the post is about in a sentence.
4. **Up to three questions.** Kely asks only what the post would be weaker without, one question at a time; each can be skipped, and with none it writes at once.
5. **One finished post.** Kely writes the post, checks it for unsupported claims and stock phrasing, and opens it in full. "Another version" tells it a different way and keeps the earlier ones.
6. **Choose and edit.** The owner picks one, optionally "With pictures". The text sits beside the rendered slides; edits redraw the slides.
7. **Export.** PNG per slide, a PDF carousel and the caption text.

## Architecture

- Next.js 16 and React 19, TypeScript throughout. Postgres with plain SQL; Drizzle only as the Better Auth adapter.
- Better Auth with email accounts (local only) and anonymous guests (cloud).
- Text generation through the OpenAI Responses API. Every model response is a strict JSON schema validated with zod; the model supplies content, code owns layout, and only the slide design steps emit HTML and CSS, which pass an allow-list, and no model emits URLs to fetch.
- Slides are designed per post from the brand's own pictures, graphics and look, and rendered to PNG by Playwright Chromium, with every network request blocked; images go through sharp; exports through `pdf-lib` and `fflate`.
- Long steps (site reading, drafting, rendering) run in-process in the background with run fencing, so an interrupted step is detected and can be restarted.
- Every model call passes a spend guard (`src/server/studio/spend.ts`) with a global and a per-owner ceiling. Every query is scoped by owner.

| Where | What |
|---|---|
| [`docs/studio-architecture.md`](docs/studio-architecture.md) | The contract: layout, tables, statuses, model steps, HTTP, ownership per area |
| [`docs/studio-deploy.md`](docs/studio-deploy.md) | Deploying on Render Free, environment, limits |
| [`docs/studio-reports/`](docs/studio-reports/) | Dated build reports with measurements |
| [`docs/design-research/`](docs/design-research/) | Research behind the slide design |
| [`reports/`](reports/), [`research_notes/`](research_notes/) | Product and generation-quality research (Russian) |
| `src/server/studio/` | Server: `brand/`, `post/`, `visual/`, `media/`, `evals/`, the API router, spend guard, store |
| `src/components/studio/`, `src/components/landing/`, `src/app/` | Client and pages (`/` is the landing, `/studio/*` the app) |
| `migrations/001_kely.sql` | The whole schema |

## Running locally

Requirements: Node 24, pnpm 11, Docker.

```bash
pnpm install
docker compose up -d postgres
node --import tsx scripts/migrate.ts
node scripts/studio-dev.mjs
```

This serves http://localhost:3130 in **canned mode**: every model step returns labelled canned output, so the whole flow works at no cost. Sign up with any email at `/studio/sign-up`, or start the server with `--guest` to use the landing's site field as in the cloud.

**Live mode** makes real OpenAI calls. Put `OPENAI_API_KEY=...` in `.env.local` (Next.js loads it), then:

```bash
node scripts/studio-dev.mjs --live
```

Spend is capped by `KELY_STUDIO_SPEND_CAP_USD` (default USD 7) against the local `studio_spend` table. `--images` adds generated illustrations, about USD 0.035 each.

Checks:

```bash
./node_modules/.bin/tsc --noEmit
node --import tsx --test tests/*.test.ts
node --import tsx --test --test-concurrency=1 tests/integration/*.test.ts
```

The integration suites create and drop their own throwaway database from `migrations/`.

## Evals

`scripts/studio-evals.ts` measures drafting quality: six binary judges (specific, grounded, stock phrasing, voice, hook, job), a regression run over a case set, product metrics from the database, and human labels to calibrate the judges against. Canned by default; a live run prints its worst-case cost and stops unless given `--confirm-spend`. Details: [`docs/studio-reports/evals.md`](docs/studio-reports/evals.md).

```bash
node --import tsx scripts/studio-evals.ts cases
```

## Deploying

One Docker web service on Render Free (512 MB, 0.1 CPU) and a Neon Free database, described in `render.yaml`. Migrations run on start. The free tier sets real limits: sites are read as plain HTML rather than in a browser, a six-slide render takes up to about a minute and a half, the service sleeps after 15 idle minutes, generated illustrations are off, and each guest has 40 MB of storage and USD 0.5 of model spend. The full guide is [`docs/studio-deploy.md`](docs/studio-deploy.md).
