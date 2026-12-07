# Studio onboarding: completion report

> Dated report. Since 2026-12-07 the repository holds only studio (`docs/studio-reports/clean-project.md`): the September app is gone, migrations 001–029 are one `migrations/001_kely.sql`, the local database is `kely` (not `kely_revival` or `kely_fixture`), and the work is on `main`.

## What was built

**Site reading** (`src/server/studio/brand/site.ts`, `net.ts`)
- Reads the home page plus up to 4 same-site pages. Links are picked by path hints in English, German and Russian (about, services, pricing, FAQ and similar), kept inside the home page's language prefix (`/de/`), with legal, login and cart pages skipped.
- Each page is fetched as static HTML first. The home page is always rendered in headless Chromium, because the kit needs computed styles and the logo. Any other page whose static text is under 600 characters is rendered too.
- `SafeFetcher` makes every request:
  - https only, default port, no embedded credentials;
  - the hostname is resolved, every address must be public, and the connection is pinned to the checked address;
  - redirects are re-checked hop by hop (same-site only for pages);
  - size limits apply after decompression, plus a timeout.
- Inside the browser, every request goes through `context.route` and is fulfilled by `SafeFetcher`, so nothing reaches the network unchecked:
  - GET only; WebSockets and service workers are blocked;
  - pages on other sites may load only scripts, stylesheets and images; their documents, frames and XHR/fetch are refused.
  - Playwright does not route redirect hops (I tested this), so a main-frame redirect is aborted and re-issued as a new, checked navigation.
- The whole read is bounded to about 110 s.
- Playwright is loaded through `process.getBuiltinModule("node:module").createRequire(...)`, because webpack in the dev server broke a plain `createRequire`.

**Facts** (`analyze.ts`, `prompts.ts`, `quotes.ts`)
- One `brand_facts` call asks for 8–14 facts, each with a claim, a page id and a verbatim quote.
- Code then checks every quote against the fetched page text:
  - the comparison uses NFKC normalisation, unified quote marks and dashes, collapsed whitespace and case folding;
  - `[...]` joins passages from the same page;
  - a quote found on a different page keeps the fact with the url corrected; a quote found nowhere, or a duplicate, drops the fact.
- At most 12 site facts are kept. Facts the owner added (`source: "user"`) are kept across re-analysis.
- With fewer than 3 facts in total, the brand ends `failed` with code `site_unreachable`, `site_blocked`, `site_too_thin` or `nothing_to_analyze` and a message asking for facts. The kit and any checked facts are saved first, so the owner adds facts on the same screen and presses Analyse again.

**Brief**
- One `brand_brief` call, built from the checked facts (owner facts are labelled as owner statements) and the example posts.
- Fields: audience, positioning (with fact ids), stated opinions, voice, phrases, words to avoid, constraints (with fact ids).
- Code keeps only phrases that occur word for word in the examples, or in the site text and quotes when there are no examples.
- With no examples, the prompt makes the model say so in the brand language and describe only the site's own copy. `voiceBasis` records `examples`, `site` or `none`.

**Kit** (`kit.ts`)
- Roles come from computed styles:
  - background: the colour covering the most area;
  - text: the strongest-contrast colour among those carrying a real share of the text;
  - accent: the coloured background of a link or button, otherwise the colour with the highest area × saturation²;
  - surface: a nearby background on the same light/dark side, otherwise a derived tint.
- Fonts are mapped to the shipped open families. All of them cover Cyrillic, so Russian brands need no special handling.
- Logo: an uploaded logo wins. Otherwise the best-scoring candidate in the header or home link is used (inline SVG with computed fills inlined, or an image fetched through `SafeFetcher`). The candidate is then sanitised or re-encoded and stored as asset kind `logo`, with label `site` or `upload`.

**Uploads** (`images.ts`, `uploadBrandAsset` in `handlers.ts`)
- Multipart with `kind` (logo or photo) and `file`. Limits: 10 MB, owner-scoped (`requireBrand` + `createAsset`), at most 12 photos and 5 logos per brand.
- Validation: the file signature must be PNG, JPEG, WebP or SVG (SVG for logos only); sharp limits the input to 40 MP and 12,000 px per side.
- Rasters are re-encoded and lose their metadata: photos become JPEG at most 2400 px on the long side (PNG when they have alpha); logos become PNG at most 1200 px.
- SVGs are rebuilt from an allowlist and refused if they contain a DOCTYPE, entities or CDATA. Scripts, event handlers, `foreignObject`, `<image>`, external `href`s and `url()` references go. A one-colour logo is recoloured to `currentColor`.

**UI**
- `brand-setup-panel.tsx`: name, website (optional), language, "anything the site does not say" (one fact per line, becomes owner facts), 0–20 example posts, a logo upload and up to 12 photos. Submit creates the brand, saves the notes, uploads the files, starts the analysis and opens the brand page.
- `brand-review-panel.tsx`:
  - a progress card while analysing;
  - a recoverable failure card;
  - facts tagged "Quote checked on your site", "claim edited by you" or "Added by you", with the quote and a page link, editable and removable, plus a box to add more;
  - the brief, tagged "Inferred by Kely", editable, with a note when there were no example posts;
  - the kit: colour pickers, font and look selects, a preview, the logo, photos and uploads, with source labels;
  - a sticky bar with Analyse again / Save changes / "Confirm and go to posts", which saves, confirms and lands on `/studio`.
- `brand-flow.tsx` is the brand page workspace. It polls while analysing and holds the brand's assets. Styles are in `src/app/studio/brand/brand.css`.

**Canned mode**
- The site is still read, because that costs nothing.
- The facts "model" returns real sentences lifted from the fetched pages with `[Canned]` claims, so the same quote check runs on them. The brief is labelled `[Canned]`. `brand.canned` is set and the foundation's canned notice shows.

## Edits outside my folders
- `src/server/studio/api.ts`: the one upload route, `else if (action === "assets" && method === "POST") result = await uploadBrandAsset(user, id, request);`, plus the import.
- `src/shared/studio.ts` (additive only):
  - `brandFactSchema`: `source?: "site" | "user"`, `edited?: boolean`; new export `USER_FACT_URL`;
  - `brandBriefSchema`: `opinions?: string[]`, `voiceBasis?: "examples" | "site" | "none"`;
  - `brandKitSchema`: `origin?: { colors, fonts, logo, siteFonts }`;
  - `assetKindSchema`: added `"photo"`;
  - `updateBrandRequestSchema`: `facts?: BrandFact[]`, so the review can correct facts through the existing PATCH.
- `migrations/020_studio_brand.sql`: widens the `studio_asset.kind` check to allow `'photo'`. Applied to `kely_revival` only, through `scripts/migrate.ts`.
- `tests/studio-brand.test.ts`: new.

## Deviations from the contract
- `src/app/studio/brand/[id]/page.tsx` now renders my `BrandFlow` instead of the foundation's `BrandWorkspace`. That way it can load the brand's assets server-side; there is no endpoint to list them. `BrandWorkspace` is untouched and still type-checks against the new panel, whose extra props are optional.
- Owner-added facts need a `url`, and the schema requires a public URL. They get the brand website, or `https://kely.invalid/supplied-by-owner` when there is none. `source: "user"` is what marks them; `quote` equals `claim`.
- PATCH `facts` is not re-verified on the server, because `patchBrand` passes them straight through. An owner could mark their own fact as site-checked; it is their own data.
- The brief step uses `STUDIO_MODELS.brief` for both calls. The facts call uses `maxOutputTokens: 12000`.

## Verification
- `./node_modules/.bin/tsc --noEmit`: clean for the whole project.
- `node --import tsx --test tests/*.test.ts`: 224 of 224 pass, including my 3 tests (a fabricated quote is dropped; the guard refuses 127.0.0.1, localhost, a hostname resolving to 10.x, a metadata IP and a cross-site fetch; uploads reject non-images and truncated PNGs, and SVGs lose script, `onload`, `<image>` and external refs).
- `tests/integration/studio-foundation.test.ts`: 4 of 4 pass on a fresh database with 020 applied.
- Browser, shared server at `:3130`, canned, in my own headless Chromium with fresh sign-ups. I did not use the shared browser pane: it was signed in as another agent's user.
  - Happy path: sign up → setup with girex.io, one example post, the SVG logo and a photo → analysing → review with 8 checked facts, uploaded logo and photo shown → edit a claim, add a fact → confirm → lands on `/studio`.
  - Recovery path at 390 px wide: no website, no facts → "Kely needs a bit more to go on" → add 3 facts → Analyse again → review.
- Live (`KELY_STUDIO_LIVE=true`, run directly through `runAnalysis`):

| Site | Pages read | Facts proposed → kept after quote check | Palette (bg / surface / text / accent) | Fonts (site → kit) | Logo |
|---|---|---|---|---|---|
| girex.io | 1 (one-page site, rendered) | 13 → 12, then 14 → 12 on the second run (capped at 12) | #141414 / #242424 / #FFFFFF / #0758FF, look block | Manrope / Inter → Manrope / Inter | inline SVG, recoloured to currentColor |
| houseofsmile.de/de/ | 5 (static) | 14 → 12 | #F8F9F5 / #E9EEDD / #212518 / #86AB36, editorial | Sora / Inter → Manrope / Inter | webp → PNG, lightOnly |
| chocolatinlabs.com/en | 5 (static) | 12 → 12 | #F7EFE7 / #F5E4D6 / #000000 / #DF6610, editorial | Poppins / Poppins → Montserrat / Montserrat | logo-full.svg, recoloured |

- What was wrong:
  - Girex quotes still carry some icon-ligature words in a few places ("contactless", earlier "check_circle"), because Material icon names are part of the page's `innerText`. After a prompt tweak and whitespace collapsing it is mostly gone.
  - Chocolatin text came out #000000, where the hand-picked value was #57422D, and its body font is Montserrat, because the site uses Poppins throughout.
  - The House of Smile brief is in German as asked; the "no example posts" note is now in the brand language.
  - No opinions were found on any of the three sites (the list is correctly empty).
- Live spend for this task: USD 0.051 in total (owner-scoped `ownerUsd`), about $0.011–0.016 per site.

## Known gaps
- Every routed browser request is fetched by `SafeFetcher` with a pinned address. Chromium handles `data:` and `blob:` URLs without routing them; they open no network connection. Same-site cross-origin XHR that needs a CORS preflight (OPTIONS) is refused, so an SPA that loads its copy from `api.<site>` that way would read as thin.
- There is no delete or hide for uploaded photos or logos (there are no DELETE endpoints); the latest logo upload wins.
- Analyse again replaces site facts, including claims the owner edited. Owner-added facts and owner-edited colours and fonts are kept.
- Brand photos are not taken from the site, only from uploads.
- Only one browser per analysis, and analyses are not queued: several at once mean several Chromium processes.

## For the visuals and post areas
- **Photos:** `listAssets(ownerId, { brandId })` filtered to `kind === "photo"`. JPEG (PNG when it had alpha), at most 2400 px, `meta.width` and `meta.height` set, `meta.label === "upload"`.
- **Logo:** `kit.logo.assetId` points to a `logo` asset, SVG or PNG.
  - SVGs are sanitised. They use `currentColor` when `lightOnly` is false, so inline them and set `color`.
  - `lightOnly: true` (rasters and multi-colour SVGs) means use the logo only on light tones and set `kit.logo.wordmark` elsewhere.
- **Fonts:** `kit.fonts.heading` and `kit.fonts.body` are exactly one of `Inter`, `Manrope`, `Montserrat`, `Golos Text`, `Source Serif 4`, `Unbounded`. `kit.origin.siteFonts` holds the site's real family names, for information only.
- **Look:** `kit.look` is `block` for dark backgrounds and `editorial` otherwise; the owner can change it.
- **Facts:**
  - ids are `F1..` with site facts first;
  - `source !== "user"` means the quote was verified verbatim on `url`;
  - `source === "user"` facts are the owner's own words (quote equals claim; url is the website or `USER_FACT_URL`);
  - `edited: true` means the owner changed the claim, and the quote is still the original evidence.
- **Brief:**
  - `constraints` and `positioning` end with fact ids such as "(F5)";
  - `phrases` are code-verified to occur in the examples or the site;
  - `opinions` may be empty;
  - `voiceBasis !== "examples"` means there is no house style, so drafts should not imitate one;
  - `brand.examples` are only example posts; no other material is stored there.
