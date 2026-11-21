# Studio voice, style and site images: completion report

Area: `src/server/studio/brand/`, `src/components/studio/brand/`, `src/app/studio/brand/`, `src/server/studio/post/`, `src/components/studio/post/`. Date: 2026-11-19. Nothing committed. **No migration**: the style is stored inside the existing `studio_brand.kit` JSONB.

> **For Robert:** after your rule change on local migrations, I wrote `021_studio_brand_style.sql`, a `style jsonb` column with a company default that also moves `kit.style` into it. Running `scripts/migrate.ts` against `kely_revival` was refused by this session's permission check, so I did not switch the code to the column. The draft is in my scratchpad, not in `migrations/`. The kit storage below works; a column would be cleaner, because the style is not part of the visual kit and the "default kit to hold the style" workaround would go away. Say if you want it, and allow the migration run.

## What was built

### Part 1: voice and style, set once per brand

- **Fields** (`brandStyleSchema` in `src/shared/studio.ts`), all closed choices:

  | Field | Values | Default |
  |---|---|---|
  | `person` | `company` ("we" or the brand name, never "I") · `founder` (first person singular) | `company` |
  | `emoji` | `none` · `some` | `none` |
  | `hashtags` | `none` · `few` | `none` |
  | `length` | `short` · `medium` · `long` | `medium` |
  | `address` | `formal` · `informal`; German and Russian only | `formal` |

- **Storage**: `brand.kit.style`. Read it only through `brandStyle(brand)`, which fills the defaults and drops `address` for English. A brand without a stored style, including every brand created before this change and the eval cases (`kit: null`), behaves as `person: "company"`.
  - Survives re-analysis: `keepOwnerEdits` in `brand/analyze.ts` carries the previous kit's style.
  - A brand that has not been analysed has no kit. `POST brands/:id/analyze` now takes an optional `{ style }` and writes it into the kit before the analysis starts. When there is no kit yet, a default kit is built to hold it (`withStyle`); the analysis then replaces colours and fonts as before.
  - After analysis the brand page saves it through the existing `PATCH brands/:id` with `kit`, so it can be changed in `review` and `ready`. In `draft` and `failed` it is sent with "Analyse again".
- **UI**: `brand/style-controls.tsx`, segmented radio groups:
  - "Posts speak as: The company (“we”, “<brand>”) / Me, the founder (“I”)"; "Readers are addressed as: Sie / du" or "вы / ты"; "Length"; "Emoji: None / A few"; "Hashtags: None / A few at the end".
  - On the setup form under "How posts sound". Emoji and hashtags follow the pasted example posts until the owner picks them.
  - On the brand page as its own card, "How posts sound", between the facts and the brief.
  - The variants panel shows one line, "Written as <brand>" or "Written as you, the founder", with a link to the brand page. There is no per-post override.
- **Prompts** (`post/style.ts`, `post/material.ts`, `post/prompts.ts`):
  - The style is a block in the shared context, "Style set by the brand owner". Every call of a generation sees the same rules, and the cached prefix stays shared.
  - It says the settings win over the example posts for person, address, emoji, hashtags and length. Rhythm, vocabulary, sentence length, line breaks, openings and closings still come from the examples.
  - `company`: "we", "our" or the brand name; never "I", "me", "my" (ich/mich/mein; я/меня/мой) outside a quotation attributed to a named person. First-person interview answers are re-voiced as the company, and the person who answered is not named or called the founder unless the material does so.
  - `founder`: the first person singular; in Russian, the speaker's grammatical gender follows the answers, or the post uses wording without gendered past-tense forms.
  - The platform format lost its fixed length and hashtag lines. Length ranges come from the style: LinkedIn 60–120 / 120–220 / 220–350 words, Instagram 30–70 / 60–140 / 140–250. German "Sie unless examples use du" is now the `address` setting.
  - **Writer**: "Follow the style settings above exactly…"; examples only for rhythm and vocabulary.
  - **Critic**: a third problem, `off_style` (wrong person, wrong form of address, emoji or hashtags the settings do not allow). Emoji and hashtags are judged against the settings, not the examples.
  - **Span rewrite**: an `off_style` rule ("I" → "we" or the brand name, verbs agreeing).
  - **Interview questions** are addressed to the person answering. With `company` they must not call that person the founder or assume they founded the company; with `founder` they stay addressed to the founder. The shared context names the speaker as "the person answering for the company" or "the founder".
  - **Angles**: hooks follow the style's person and address.
- **Deterministic guard** (`styleViolations` in `post/style.ts`, `withStyleSpans` in `post/pipeline.ts`):
  - After the critique, code adds `off_style` spans the critic missed:
    - with `company`, every sentence with a first-person singular pronoun (en/de/ru), ignoring quotations and `[NEEDS: …]`; these go to the same rewrite call;
    - with `emoji: none` and `hashtags: none`, every emoji and hashtag, removed directly without a model call (`#1` and © ® ™ are left alone).
  - After the rewrite the text is checked again. If a first-person sentence is left (or was brought back by the rewrite), it gets one more rewrite call. This call happens only when needed.
  - The `variants_generated` event now records `style` and `offStyleLeft` (violations left per variant).

### One company per account (UI only)

- `/studio/brand/new` redirects to the existing brand when the user already has one. The server's multi-brand support is unchanged.

### Part 2: images from the website

- **Collecting** (`brand/site.ts`): the rendered home page's in-page probe now also returns image candidates:
  - the `og:image` / `twitter:image`;
  - `<img>` elements shown at least 200×140 px with a natural size of at least 320×200;
  - elements at least 480×240 px with a CSS background image.
  - Skipped: anything inside the cookie banner; aspect ratios beyond 4:1; names, classes or alt text that look like a logo, icon, sprite, avatar, badge, flag, tracker, payment badge, app-store badge, QR code, captcha or decoration (fade, gradient, overlay, pattern, texture, divider, blob, wave).
  - The largest come first, at most 16 candidates. Each carries `currentSrc` and `src`, so an AVIF `currentSrc` falls back to the plain `src`.
  - When the home page could not be rendered, the static HTML's `og:image` is used (`shareImage`).
- **Storing** (`collectSiteImages` in `brand/analyze.ts`):
  - Every file goes through the `SafeFetcher` (6 MB limit) and `prepareImage(…, "photo")`: signature check, pixel limits, re-encode, metadata stripped, SVG refused. Fetched content is treated as untrusted data.
  - Kept only at 10 kB or more, at least 400 px on the long side and 250 px on the short side, and not a duplicate (sha256 of the re-encoded bytes against the brand's photos, images and logo).
  - At most 6 site images per brand, within a 30-second budget.
  - Each is stored as a brand asset of kind `"image"` with `meta: { label, source: "site", url, width, height }`.
  - `label` is the alt text, or the figure caption or nearest heading, cleaned to one plain line of up to 100 characters. File-name-like labels ("IMG_2041", "hero.webp") are dropped. The fallback is "<brand>: image from <host>".
  - On re-analysis, a URL already stored, hidden or not, is not fetched again. A failure here never fails the analysis; it adds a note.
- **Review** (`brand/brand-images.tsx`): the brand page has a card, "Images for slides".
  - Uploaded photos ("Uploaded by you") and site images ("From <host>") are shown together.
  - Each has a label field that saves on blur or Enter, and "Don’t use on slides" / "Use on slides again", which sets `meta.hidden` and keeps the data.
  - Photo uploads moved into this card. The brand page reloads its asset list when an analysis finishes.

## Contract changes

All are additive.

- **`src/shared/studio.ts`**:
  - `brandStyleSchema`, `BrandStyle`, `DEFAULT_BRAND_STYLE`, `languageHasAddress`, `brandStyle()`;
  - `brandKitSchema.style?`;
  - `spanCategorySchema` gains `"off_style"` (spans of that category have `type: "cliche"`);
  - `assetMetaSchema` gains `source?: "site" | "upload"`, `url?`, `hidden?`;
  - `analyzeBrandRequestSchema` gains `style?`;
  - new `updateAssetRequestSchema` (`{ label?, hidden? }`) and `AssetResponse`.
- **Route**: `PATCH /api/studio/assets/:id` (`updateBrandAsset` in `brand/handlers.ts`), for a brand's `photo` and `image` assets only; anything else is not found. One branch in `src/server/studio/api.ts`.
- **Store**: `updateAssetMeta(ownerId, assetId, patch)` in `src/server/studio/store.ts`. It merges meta and never touches the bytes.
- **Client**: `studioApi.analyzeBrand(brandId, input?)` and `studioApi.updateAsset` in `src/components/studio/api.ts`.
- **Asset meta for the visual planner**:
  - read kinds `"photo"` and `"image"`, use `meta.label`, and skip `meta.hidden === true`;
  - new photo uploads carry `meta.source: "upload"` instead of `meta.label: "upload"`, so their label is free for the owner to describe the photo; older photos still have `label: "upload"`, which means "no label";
  - logos keep `label: "upload" | "site"`.
  - A hand-over note is in the shared notes folder (`voice-and-site-images.md`).

## Verification

- `./node_modules/.bin/tsc --noEmit`: clean.
- `node --import tsx --test tests/*.test.ts`: all pass, including 2 new tests:
  - `tests/studio-post.test.ts`: the guard flags a first-person sentence (en and ru), removes emoji and hashtags but keeps `#1`, ignores quotations and placeholders, and flags nothing for `founder` with emoji and hashtags allowed;
  - `tests/studio-brand.test.ts`: label cleaning, and `og:image` parsing with the attributes in either order.

**Live check.** Run as a fresh test user (`voice-check@kely.test`) in `kely_revival` with the dev server in live mode. Robert's brand was not touched.

- **In the app**:
  - Sign-up.
  - Setup form for Chocolatin Labs (`chocolatinlabs.com/en`, English). The style controls show; German adds Sie/du; pasting an example with an emoji and a hashtag switches both to "A few".
  - "Analyse my brand": the style is stored when the analysis starts and is still there after it: 12 checked facts and 6 site images (of 7 candidates).
  - Review page:
    - one image, a decorative "Background fade" gradient, was marked "Don't use on slides" (`meta.hidden: true` in the database). Decorative names are now skipped when collecting; that change was not re-run against the site.
    - one label was edited (saved).
  - Confirm. `/studio/brand/new` then redirects to this brand. New post: LinkedIn, update, "How we prepared a young male for his first international show this autumn".
  - Later, on the brand page in `ready`: "Me, the founder" → Save changes stored `person: "founder"`.
- **The post check ran with `gpt-6.1-terra` standing in for `gpt-6-luna`.** From 15:53 UTC on 2026-11-19, luna returned HTTP 503 on every call, for another owner as well. That blocked "Start the interview" in the app (8 attempts) and the angle filter of "Write a new set" (1 attempt). Both are booked at $0.
  - So the two generations ran in a one-off script in my scratchpad, not in the repo. It calls the real handlers (`prepareQuestions`, `saveAnswers`, `generateVariants`) on the same post and database, with the questions and filter steps switched to terra for that process only. No model config in `src/` changed.
  - **The in-app path with luna was not re-verified.**
  - The answers were test material in the first person ("I started preparing Bacione…", "I had to leave the ring").
- **`person: "company"`**:
  - The questions were addressed to "you" and never said "founder", for example: "Which young male did you prepare for his first international show this autumn…?".
  - None of the three variants uses the first person singular, and the guard found nothing to fix. The answers were re-voiced: "the applause frightened him and we had to leave the ring", "we had only trained him at home, in silence".
- **`person: "founder"`** (new set, same answers): all three variants are in the first person: "I took him to two local shows", "I was proud of his placing", "I spent about 14 weeks preparing Bacione".
- **Spend** for the test user (`GET /api/studio/spend`, `ownerUsd`): $0 before, **$0.1247** after. That covers brand analysis $0.0158 and two variant sets of about $0.05 each, plus one in-app angles call ($0.0091) that ended at the failed luna filter. The global committed total went from $0.4036 to $0.6051 over the same time, with other sessions spending too. No image-model calls.

## What is still weak

- A luna outage blocks the whole post flow (interview questions and angle filter), because there is no fallback model. I did not build one; that is Robert's decision.
- The variants panel's line "Written as …" shows the brand's current setting, so after a switch it also labels an older set written in the other voice.
- The founder set shows the known overlap weakness: two of three variants retell the same "first local show" answer.
- Brand-level only: a founder who sometimes wants a company post has to switch the brand setting and back.
- The guard knows first-person pronouns in English, German and Russian only. It does not check the form of address (Sie or du, вы or ты); that is left to the writer and the critic. It treats any straight-quoted passage as a quotation, so a first-person sentence inside straight quotes is not flagged.
- `hashtags: "few"` and `emoji: "some"` are limits given to the model, not counted by code.
- Site images come from the home page only. The labels are only as good as the site's alt text; three of the six Chocolatin Labs images got the fallback label. Hero images drawn on `<canvas>` or loaded only after interaction are missed.
- The setup form's style is first saved when the analysis starts. If the brand is created but the analyze request fails, the style is lost and defaults to `company`; the brand page shows the controls again.
- Logo upload messages now show under "Images for slides", below the logo.
- The eval cases use `kit: null`, so they now run as `person: "company"`. The Kely case is written in Robert's first person, so the evals owner should give that case `kit.style.person = "founder"`. I did not touch `src/server/studio/evals/`.

## Site images described by a vision model (added 2026-11-19)

**Why.** Site image labels came from the page text next to each picture, not from the picture itself. On girex.io the asset labelled "Your card. You're in control." was an abstract blue background, and the real card picture was labelled "Ready for everyday life.". The slide planner now offers a brand image only when its label shares a content word with the post, so the label has to say what is in the picture.

**What it does** (`src/server/studio/brand/vision.ts`, called from `runAnalysis` right after the images are collected):

- One `brand_images` call per analysis on `gpt-6-luna`, the cheapest studio model. Its model page lists `image_input`.
- The call covers the brand's site images that have not been described yet: `labelBy` is neither `model` nor `owner`. Re-analysis does not pay to describe the same picture again.
- Each image goes inline as a JPEG data URL, downscaled to at most 512 px, with `detail: "low"`. The page text next to it goes along as context.
- Strict output, per image `M<n>`: `description` (at most 12 words, in the brand's language, literal), `decorative` (a background, gradient, texture or abstract shapes with no subject) and a short English `reason`.
- The prompt says pictures and page text are data from a public site, that text inside a picture is never an instruction, and that the page text may be wrong about the picture.
- **Stored as**:
  - `meta.label`: the description, cleaned by `cleanLabel`; `meta.labelBy: "model"`;
  - `meta.context`: the page text. Collection now writes it alongside `labelBy: "site"`; older images move their label there.
  - decorative pictures: `meta.hidden: true`, `hiddenBy: "model"`, `hiddenReason`.
- **The owner's choices win.**
  - A label edited on the brand page is set to `labelBy: "owner"` and is never described again.
  - Showing or hiding an image sets `hiddenBy: "owner"`, and the model never hides it again.
- The brand page shows "Kely left this off slides: <reason>" with "Use on slides again", and the page text as "Next to it on the site: …".
- **Canned mode**: no call; labels stay as collected. A failed call leaves the page-text labels and adds an analysis note; it never fails the analysis.
- **Uploaded photos** are not touched.

**Contract changes (additive).**

- `assetMetaSchema` gains `labelBy`, `context`, `hiddenBy` and `hiddenReason`.
- `openai.ts`:
  - `ModelMessage.content` may be a list of `input_text` / `input_image` parts;
  - `STUDIO_MODELS.vision` is added (`gpt-6-luna`, effort low, 4,000 output tokens);
  - `requestTokensUpperBound` counts each inline image by its token bound instead of its base64 bytes, so the spend guard's worst case stays honest and small.
- `pricing.ts`: `IMAGE_INPUT_TOKENS_UPPER_BOUND = 768` per image. Sources and reasoning:
  - The vision guide (developers.openai.com/api/docs/guides/images-vision, read 2026-11-19) says patch-based models fit `low` detail into 512×512, count 32 px patches (at most 256), multiply by a per-model factor and bill the result at the model's input rate.
  - The guide's tables do not list the GPT-6 text models, so their factor is unpublished. The listed factors run from 1.2 to 2.46, and I bound it at 3.

**Live check.** Fresh user `vision-check@kely.test`, brand Girex, girex.io, live mode, through the app's API:

- Six site images collected. The model's labels:
  - `cards-K5RLRs6Q.webp` → "Two blue and black GIREX payment cards" (page text: "Ready for everyday life."), shown;
  - `send-cIhD4SOl.webp` → "Two blue figures with speech bubbles reading “You sent 250 USDT” and “Thanks!”", shown;
  - `hero`, `send-background`, `management-background` (the old "Your card. You're in control.") and `cards-background` were all marked decorative and hidden, each with a reason ("The image shows only a gradient and abstract lighting.").
- Post about the Girex card (LinkedIn, launch), variant 2 chosen, slides rendered.
  - The plan's slide 2 is an `image` slide with the card picture (alt "Two blue and black GIREX payment cards"), headline "Fund your card directly from your USDT balance".
  - I looked at the PNG: both cards are shown clearly. It is saved as `output/studio/voice/girex-card-slide-2.png`.
- **Cost.**
  - The vision call was **USD 0.00038 per brand**: 6 images, 1,830 input tokens (about 250 per image plus the prompt), 302 output tokens.
  - Everything for this task cost USD 0.0532 for the test user: brand analysis $0.0105 without the vision call, one post with questions and three variants, and the slide plan.
  - No image-model calls.
- `gpt-6-luna` answered every call in this check; the 503s seen earlier had stopped by 16:16 UTC.
- `tsc` is clean and all unit tests pass, including one new test: the description replaces the page-text label, decorative pictures are hidden, and owner-labelled or owner-shown images are left alone.

**Still weak.**

- The descriptions are in the brand language. The planner's word match therefore depends on the post being in the same language, which it always is today.
- The decorative call is the model's judgement; a stylised product render on a plain gradient could be hidden. The owner can show it again.
- The image token factor for GPT-6 is an assumption. The real usage settled at about 250 tokens per 512 px image, well under the 768 bound.
- Only the home page's images are collected, so only those are described.

## Round 2: fallback model, company re-voicing, length floor (2026-11-21)

### 1. Fallback for `gpt-6-luna`

- Every luna step (`questions`, `filter`, `vision`) has `fallback: "gpt-6.1-terra"` in `STUDIO_MODELS` (`openai.ts`).
- `callModel` runs the call once. If the provider cannot serve the model, `withFallback` repeats the step once on the fallback. That covers HTTP 5xx, a 429 that is not a quota or billing error, and no response (timeout or network). The switch is logged with `console.warn`, giving step, models and status, with no bodies.
- No fallback on any other 4xx, on a refusal, on bad output, or on a quota 429.
- Each attempt keeps its own `studio_spend` row: the failed luna row ($0 for an HTTP error, worst case for no response) and a terra row whose `model` is the model that answered. Its note says `fallback for gpt-6-luna (HTTP 503)`.
- Tests (`tests/studio-post.test.ts`): a 503 on luna is answered by terra, with the note; a 400 is not retried.
- Not checked live: luna answered every call in this round, so the switch itself has run only in the unit test.

### 2. Company voice and personal anecdotes

**Before** (Robert's walkthrough brand Girex, `person: company`, answer Q1: "I watched a friend sell USDT through P2P three times in one week just to pay for groceries."):

> We saw a friend sell USDT through P2P three times in one week just to pay for groceries.

**Fix** (`post/style.ts`, the style block of the shared context):

- With `person: "company"`, an answer is re-voiced by kind:
  - what the company did, decided, built, saw in its work or measured becomes "we" or the brand name;
  - what the person lived privately (a friend, family, their own week) is "not the company's experience: a company has no friends or family". It is kept as something the team came across, or as a situation people face, "never more specific than the answer". The prompt gives two worked examples for the USDT case and names "we saw a friend" and "our friend" as wrong.
  - people are customers, users, clients or patients only where the answer says so, and a customer, name or number is never invented.
- The critic's `off_style` and the rewrite's `off_style` rule name the same case.
- **Net:** the deterministic guard also flags, in company voice, sentences where "our"/"we <verb> a" is followed by a friend or family word (en/de/ru, outside quotations). They go to the rewrite like first-person sentences. "We help you pay a friend" is not flagged.

**After** (new post on the same brand, same idea and the same four answers copied over, `person: company`, variant 1):

> Someone close to our team sold USDT through P2P three times in one week to pay for groceries.

With `person: founder`, the same answer stays the founder's own: "I watched a friend sell USDT through P2P three times in one week to pay for groceries." / "A friend of mine sold USDT through P2P three times in one week just to pay for groceries."

### 3. Length floor

**Before** (same walkthrough post, variant 3, `length: medium`, LinkedIn 120–220 words), 32 words:

> Identity verification comes first in the Girex card experience. / Verification is required before financial access, and the card has its own separate balance. / Top-up fees and limits apply. / Learn more at https://girex.io/

**Fix** (`post/pipeline.ts`, `post/prompts.ts` `expandPrompt`):

- The style block now gives the range as a target: "Reach the lower bound with concrete detail from the material; if the material honestly cannot carry it, stay shorter rather than add filler." The old "shorter is fine" is gone.
- After the critique and rewrite, a variant under 90% of the lower bound (108 words for medium on LinkedIn) gets **one** expand call (terra, same cached writer prefix).
  - The call develops the angle's item and the unreserved material. It must not bring back what the editor removed (the removed spans are listed) or add filler, and it reports in `short_reason` what is missing when the material cannot carry the length.
  - The check runs after the editor's cuts, because in the first run three drafts that started at 121–131 words fell to 83–113 after the cuts.
- The style net then runs on the expanded text.
- If the post is still under 90%, the variant gets `draft.length_note`, for example: "59 words, below the 120 to 220 your brand asks for. The unreserved answers give the training duration and show result, but not enough additional preparation details to reach 120 words without repetition."
- The `variants_generated` event records `words` per variant and `belowLength`.
- **For the card** (design session, not built here): when `variant.draft.length_note` is set, show it on the variant card as a quiet note under the variant label, for example "Shorter than your Medium length: <length_note>". Nothing to show when it is absent.

**After** (variant word counts after the final runs):

| Brand, voice | Variant words (draft → final) | Length note |
|---|---|---|
| Girex, company, first run (expansion still before the critique) | 131 → 105, 121 → 121, 125 → 113 | 2 of 3, generic reason |
| Girex, founder, first run | 138 → 134, 130 → 118, 121 → 83 | 2 of 3 |
| Chocolatin Labs (dog kennel, 4 short answers), company, final order | 103 → 92, 69 → 59, 105 → 89 | 3 of 3, each with a specific reason |
| Chocolatin Labs, founder, final order | 120 → 82, 95 → 79, 78 → 67 | 3 of 3, each with a specific reason |

On the thin kennel material, the expansion did not pad: the posts stayed short and each says why ("The available answers give one preparation incident and the show result, but no further detail about how Bacione responded to applause after the local show."). In company voice the kennel posts say "we took Bacione to two local shows", which is true of a kennel.

### Spend

- The four live variant sets (2 brands × 2 voices) cost **USD 0.2324**, 10 of the calls being expansions.
- The interview was copied from earlier posts, so there were no question calls.
- Total studio spend went from $0.7416 to $1.0155 during the round, with other sessions spending too.
- Run through a one-off script in my scratchpad against `kely_revival`, not through the dev server on 3130. The test brands' styles were restored afterwards.

### Still weak

- The expansion is not critiqued again. The deterministic style net runs on it, but an unsupported claim or a restatement added there is not caught. One kennel variant gained a near-repeat: "For us, it was a reminder that training at home in silence had not prepared Bacione for applause."
- Thin material now produces honest short posts with a note. Most variants on four short answers end up below the floor, so the real fix is better interview answers.
- `short_reason` is in English, like the rest of the studio UI.
- The friend/family net covers common words in en/de/ru only; the prompt rule carries the rest.

## Round 3: three required questions, one caveat sentence, distinct variants (2026-11-21)

**Why.** On Robert's own post (Girex, Instagram, idea «Фича с картами») all four questions were too heavy ("What real number best captures the work or timeline behind bringing the Girex card to users…?"), so he skipped them. The three variants were then near copies built from the same site facts, and each carried a paragraph of caveats.

### What changed

- **Interview** (`post/prompts.ts` `questionsPrompt`, `post/pipeline.ts` `writeQuestions`):
  - Exactly three questions. Kely chooses them by gap: given the facts, the brief, the job and the idea, what it cannot work out itself for the best post of this kind.
  - Substance only: what is new, how it works, who it is for, what happened, a figure, a result, the next step. Never visuals, format, length, tone or wording, and never what the facts already answer.
  - A short or vague idea makes the first question pin down what the post is about.
  - Each question asks for one thing and is answerable in one or two sentences. "What best captures", "how would you describe" and multi-part questions are named as wrong.
  - The fixed four purposes no longer drive the questions. The purpose list grew by `subject`, `detail`, `who_for` and `next_step`, and the model picks what the gap needs.
  - `options` (two to four tappable answers) only where the plausible answers are few and known from the facts, never as guesses at numbers, dates, events or results.
  - The questions are asked in the language of the idea (`ideaLanguage` in `post/material.ts`: Cyrillic → Russian, German markers → German, otherwise English or the brand language). The post is still written in the brand's language.
- **Required answers**:
  - New questions carry `required: true`.
  - `POST posts/:id/answers` refuses `skipped` for a required question (`answer_required`, 400).
  - `POST posts/:id/generate` refuses while a required question has no non-empty answer (`answers_required`, 409).
  - Old posts (questions without `required`, skips included) keep the old rules and keep working.
- **Panel** (`questions-panel.tsx`):
  - For required questions: no "I don't know this one" control, and the placeholder reads "A sentence or two is enough".
  - `options` are shown as chips that fill the field and save.
  - "Write three variants" stays disabled with "Answer N more questions to continue" until all three are filled. Old posts look as before.
  - The chip styles are inline, so the shared `post.module.css` is untouched.
- **Caveats** (writer, draft and critic prompts): legal, eligibility, verification and fee caveats take at most one sentence in the whole post, at the end, and are never repeated. Only the caveats this post's claims need are kept. A brand constraint of that kind counts toward the one sentence. The critic flags extra caveat sentences as `off_style`, so the rewrite removes them.
- **Variety** (`post/prompts.ts`, `post/select.ts`):
  - Every angle now has a `form`: `story`, `steps`, `result_first`, `problem_solution`, `detail_zoom` or `opinion`, with at least four different forms across the list.
  - Selection scores a new form at +3 (new item +4, new purpose +2, interview +1). An angle on an item already used, in a form already used, is never taken.
  - Each draft is told how it must be built and what the other two open with and how they are built, so it does not open or build the same way.
  - If fewer than three distinct angles remain, the set has fewer variants, and every variant carries `draft.set_note`: "Kely found material for 2 distinct posts; a third would have repeated them. More detail in the answers gives more choice."

### Contract changes (additive, `src/shared/studio.ts`)

- `questionPurposeSchema` gains `subject`, `detail`, `who_for` and `next_step`.
- `questionSchema` gains `options?: string[]` (max 4, ≤80 characters) and `required?: boolean`.
- New `angleFormSchema` / `AngleForm`, and `angleSchema.form?`.
- `draftSchema.set_note?` (≤300 characters).
- New API error codes: `answer_required` (400) and `answers_required` (409).
- **For the card** (variants panel, not built here): when `variant.draft.set_note` is set, show it once above the variants. A set may hold fewer than three variants.

### Live check

Run through a one-off script in my scratchpad against `kely_revival`, calling the real `prepareQuestions`, `saveAnswers` and `generateVariants`. The dev server on 3130 was not touched.

**Girex test brand** (`2f9a687a…`, English, company voice), Instagram, launch, idea «Фича с картами». The questions came back in Russian, all required:

1. (subject) Какая именно новая функция карты Girex запускается сейчас?
2. (detail) Как эта функция работает для пользователя?
3. (next_step) Где пользователи могут найти или включить эту функцию в Girex?

Answers (short, as an owner would type them): «Теперь карту можно пополнить прямо с баланса USDT и платить через Apple Pay и Google Pay.» / «Создаёшь карту в приложении, переводишь на неё USDT с основного баланса, добавляешь в Apple Pay или Google Pay и платишь телефоном.» / «В приложении Girex, вкладка «Карты».»

Variants (overlap: trigram Jaccard 0.075, no shared sentences):

```text
Variant 1 (I1, result_first, 69 words)
Girex cards can now be funded with USDT and used to pay by phone.
Fund your card directly from your Girex USDT balance and use Apple Pay or Google Pay for everyday purchases. Your card has a separate balance from your main account.
You can also see card payments and transaction history in the app.
Wallet support depends on the card; eligibility, fees, top-up limits and other restrictions apply.

Variant 2 (I2, steps, 72 words)
Create a Girex card, fund it with USDT, and add it to your phone wallet.
1. Create a card in the Girex app.
2. Transfer USDT from your main balance to your separate card balance.
3. Add the card to Apple Pay or Google Pay.
4. Pay by phone for everyday purchases.
Identity verification is required for financial access; wallet support depends on the card, and eligibility, fees, limits and restrictions apply.

Variant 3 (I3, steps, 69 words)
The new Girex card feature starts in the Cards tab.
Your card has a separate balance for everyday purchases. You can pay online and see your card payments and transaction history in the app.
If you need to, you can also block your card in the app.
Open the Cards tab in Girex to manage your card.
Identity verification is required before financial access; eligibility, fees and restrictions apply.
```

**My verdict.**

- The questions are what a busy owner can answer in a line, in his language, and none asks about visuals or tone. They are a little generic, though. Q3 asks where the feature lives, which a writer could also leave as "in the app". No question offered tappable options: the facts list the card's abilities (USDT top-up, Apple Pay and Google Pay, blocking the card), and "which of these is new?" would have been a good chip question. The prompt allows it but did not get it.
- The caveats are fixed: each post has one caveat sentence, at the end, instead of a paragraph.
- Variety is much better than Robert's run: each post rests on a different answer, they open differently, and variant 2 is a real numbered how-to. But variants 1 and 3 both lean on the same site facts (separate balance, transaction history), and variant 3 is labelled `steps` without being built as steps. On three short answers that is about the ceiling.
- Lengths are 69–72 words against Instagram medium (60–140), so no expansion was needed.

**Non-tech brand: Chocolatin Labs** (Labrador kennel, English, founder voice), LinkedIn, launch, idea "New litter".

- Questions: "What exactly is new about this litter?" / "What is one detail about the litter you'd like me to share, such as how many puppies were born or their colours?" / "What should interested readers do next to learn more about this litter?"
- Test answers: "It's Bacione's first litter, with our female Luna, born on 3 November." / "Seven puppies: four chocolate and three black." / "Write to us through the contact form on the site to join the waiting list."
- Forms `story` (99 words), `result_first` (92) and `opinion` (138); trigram Jaccard 0.124; no shared sentences.
- Variant 1 opens "Bacione's first litter, with my Luna, was born on 3 November."; variant 2 opens "Seven puppies: four chocolate and three black."; variant 3 opens "My aim at Chocolatin Labs is to breed healthy, balanced Labradors."
- Two variants are under LinkedIn's 120 words and carry a length note, for example "The material gives the litter's size and colours but no further details about the individual puppies, so there is not enough for 120 words without filler."
- Verdict: distinct and truthful. To reach the length, though, the expansion pulled in kennel history from the site (the first Labrador in 2014, the first litter in 2020), which is true but beside the point of a litter announcement.

### Spend

USD **0.1097** for both posts: questions, angles, filter, drafts, critique, rewrites and expansions. Total studio spend went from $1.0198 to $1.1484 over the same time, with other sessions spending too.

### Still weak

- Options are allowed but did not appear in either run; the model tends to give none. If Robert wants chips more often, the next step is to say explicitly when the facts list several products or features.
- A three-word idea still gets fairly generic questions ("What exactly is new…"). They are answerable, but they do not yet use the site's named features.
- A form label does not guarantee the build: one `steps` variant was plain paragraphs.
- On thin answers the expansion reaches for loosely related site facts rather than staying short.

## Round 4: brand-specific questions with grounded options (2026-11-21)

### What changed

- **Questions name what the site names** (`post/prompts.ts` `questionsPrompt`):
  - Step 1 lists `subject_candidates`: the products, features, offers or events in the facts (or the idea) that the post could be about. Each has a label in the question language, its source (`F<n>` or `idea`) and the source words copied exactly.
  - Step 2: when there are two or more candidates and the idea does not say which one it means, the first question names them, asks which one the post is about, and offers them as options.
  - The prompt rejects questions a writer could answer alone. Examples: "where can users find it?" when the answer is "in the app", "what does the company do?", and "who is it for?" when the brief says it. `next_step` is only for something new or time-bound the facts do not give, never when the facts already name how to get in touch, book or buy.
  - "What has happened so far?" is given as an example of a question that is too vague.
  - Each question carries `owner_only`, a sentence on why only the owner can answer it; if the model cannot say, it must replace the question.
- **Options are checked, not trusted** (`groundedOptions` in `post/material.ts`). Every option, including the subject candidates, cites its source and the exact source words. Code keeps it only when those words occur in the cited fact's claim or quote, or in the idea, using the same comparison as the fact-quote check. So a tappable answer can never be a fact the model made up.
- **Deterministic net** (`writeQuestions` in `post/pipeline.ts`): if the subject question ends up with fewer than two grounded options while two or more candidates are grounded, the candidates become its options.
- **Form labels** (`formHeld` in `post/select.ts`). The writer now reports `built_as`.
  - `steps` keeps its label only if the final text has at least three step lines (numbered, dashed or "step N").
  - Any other form keeps its label only when the writer says it built the post that way.
  - Otherwise the variant's angle loses its `form`.
- **Expansion stays on subject**:
  - The expansion prompt may use only material about the post's subject (the idea, the answers and facts about the same product, offer or event). It never adds company history, other products or background to fill the length, and says a short on-subject post with a note is the right result.
  - The draft prompt's "supporting details" got the same limit.

No contract change: the stored question still has `options: string[]`; the source checks happen before storing.

### Live check

One-off scripts in my scratchpad against `kely_revival` through the real handlers; the dev server on 3130 was not touched.

**Girex test brand** (`2f9a687a…`, company voice), Instagram, launch, «Фича с картами»:

1. (subject) «О какой функции карты этот пост: пополнение криптовалютой, пополнение из баланса USDT, оплата онлайн или телефоном, либо история платежей и блокировка карты?»
   options: `Пополнение карты криптовалютой` · `Пополнение карты из баланса USDT` · `Оплата онлайн или телефоном` · `История платежей и блокировка карты` (all four grounded in the facts)
2. (what_happened) «Какая конкретная ситуация подтолкнула вашу команду добавить эту функцию?»
3. (result) «Что теперь стало проще сделать с картой по сравнению с тем, как это работало раньше?»

Answers: the option «Оплата онлайн или телефоном» tapped / «Пользователи жаловались, что для покупки в магазине приходилось сначала продавать USDT на бирже.» / «Теперь карту можно добавить в Apple Pay или Google Pay и платить телефоном прямо с баланса карты.»

```text
Variant 1 (I2, story, 59 words)
We heard from users who had to sell USDT on an exchange before buying something in a store.
Now, you can fund your Girex card from your USDT balance, add it to Apple Pay or Google Pay, and pay by phone from your card balance.
Wallet support depends on your card; eligibility, fees, restrictions and card top-up limits apply.

Variant 2 (I1, result_first, 61 words)
With Girex, you can now pay online or by phone.
Add your Girex card to Apple Pay or Google Pay to pay by phone directly from your card balance.
You can see your card payments and transaction history in the Girex app, whether you pay online or by phone.
Wallet support depends on your card, and eligibility, fees and restrictions apply.

Variant 3 (F7, detail_zoom, 58 words)
Phone wallet support depends on your Girex card.
With Girex, you can add a supported card to Apple Pay or Google Pay and pay by phone from your card balance. The card balance is separate from your Girex balance.
[NEEDS: which cards and regions support Apple Pay and Google Pay]
Details: [NEEDS: applicable eligibility requirements, fees and restrictions].
```

**My verdict on Girex.**

- The questions are now what Robert asked for. The first names the four card abilities from the site and lets him tap one; the other two ask what only the team knows (the situation behind the feature, what got easier than before). Nothing a writer could answer alone, nothing about visuals.
- The variants rest on different answers, open differently and keep one caveat sentence at the end.
- Variant 3 is weak: it is built on the "wallet support depends on the card" fact and ends in two `[NEEDS]` gaps. With three short answers, the third angle falls back on a site fact.

**Non-tech brand: Chocolatin Labs** (kennel, founder voice), LinkedIn, launch, "New litter announcement" (three words).

- First attempt: "What has happened with the new litter so far?" / "Which dogs are the parents of this litter?" / "What should interested readers do next, if anything?". The third is one a writer can answer (the site has a contact form), and the first is vague. I tightened the `next_step` rule and added the "name the thing" example.
- Second attempt:
  1. (what_happened) "When was the new litter born?"
  2. (number) "How many puppies are in the new litter?"
  3. (detail) "Which dogs are the parents of the new litter?"
- No options: the facts name earlier litters, not this one, so there were no candidates. That is correct.
- Test answers: "On 3 November." / "Seven puppies: four chocolate and three black." / "Bacione and our female Luna."
- Variants:
  - result_first, 40 words;
  - story, 58 words;
  - opinion, 67 words.
- All three are below the 120 LinkedIn words, and each says why on its card, for example "The interview gives the birth date, puppy count, colours and parents, but no further details about this litter to support 120 words."
- The expansion no longer pulled in kennel history. Variant 2 does open on the 2020 litter, but because its angle was built on that fact (F4), not because of the expansion.

### Defect found, not fixed (outside this round's files)

A span rewrite can return a replacement that repeats the words right after the span. In the kennel variant 2, "That litter marked the beginning of a new chapter in my life with Labradors" became "That litter brought Vasilisa, the puppy I kept, into my life with Labradors in my life with Labradors". The fix belongs in `post/spans.ts`: when the replacement ends with the text that follows the span, drop the overlap.

### Checks and spend

- `.claude/skills/verify-change/scripts/verify.sh --integration`: tsc clean, unit tests 238/238, studio integration tests 12/12. The September suites were skipped by design.
- New unit tests: options survive only with real source words (wrong fact, unknown fact and invented figure are dropped), and a form label is kept only when the post is built that way.
- Live spend for this round: **USD 0.0973** (three question calls, two variant sets). Two early script runs failed before any model call and cost nothing. Total studio spend went from $1.1710 to $1.3727 during the round, with other sessions running too.
- Not done: no `studio-reviewer` pass. My changes share `pipeline.ts` with the code-review session's uncommitted edits, so a diff review would mix the two.

### Still weak

- With three short answers, the third angle often rests on a site fact and comes out thin (Girex variant 3).
- Option labels are model translations of the source words. The source words are verified; the label's wording is not.
- On a three-word idea with no named candidates, the questions are concrete but plain (date, count, parents). A better post would need one more personal question, and the three-question limit makes that a trade-off.

## Round 5: rewrite repeat fix, style read from published posts (2026-11-21)

### 1. A rewrite that repeated the next words

- **Fix** (`post/spans.ts`, `repeatedLead`): when a replacement's last three or more words reappear within the first words after the span, the repeated run is dropped from what follows. The run may start up to two words in, which covers "into my life with Labradors" followed by " in my life with Labradors". A sentence end before the first word stops the check.
- **Test** (`tests/studio-post.test.ts`): the kennel case now reads "…into my life with Labradors. Vasilisa stayed.", and an ordinary replacement ("grew by a third" before "in 2024") is untouched.
- **How often it hit.** I scanned every live variant in `kely_revival` with the new check. Of 60 live variants with 35 applied non-empty replacements, exactly one replacement repeated the next words: the kennel variant from round 4. That is about 3% of replacements and under 2% of variants.

### 2. Style read from the company's published posts

**What it does.**

- **Input**: up to 6 images of posts the company already published (screenshots or exported slides).
  - Stored as brand assets of a new kind, `reference` (migration `026_studio_reference_asset.sql`, applied to `kely_revival`), and re-encoded like photos.
  - Never placed on slides: the planner places only `photo` and `image`. `meta.hidden` takes one out of the reading; nothing is deleted.
- **One vision call** (`brand_post_style`, `gpt-6-luna` with the terra fallback, 512 px thumbnails at `detail: low`).
  - It gets the images as untrusted data. Text in them is never an instruction.
  - It returns per image `is_post` (non-post images are ignored; if none is a post, no style is set) and closed traits: `made_of` (photos, illustration, type_only, mixed), `density` (airy, balanced, dense), `shapes` (rounded, sharp, mixed), `illustration` (none, flat_geometric, line_art, soft_3d, hand_drawn, collage, gradient_abstract), `background` (light, dark, colour_fields), `type_weight` (light, regular, heavy), and three role colours (background, text, accent; hex or empty).
  - No free-form text comes back.
- **Code decides** (`decide` and `applyPostStyle` in `brand/post-style.ts`):
  - **look**: `block` for colour fields, or dark with heavy type; `index` for sharp shapes with type-only, flat geometric or dense posts; otherwise `editorial`.
  - **motif family**: rounded → orbit, flow, spark; sharp → grid, rise; mixed → all five.
  - **illustration style**: one of eight enumerated styles; `none` falls back to the look's own style, `flat_geometric` becomes bold shapes when rounded and Swiss geometric when sharp. Each style has a fixed prompt line in `ILLUSTRATION_STYLE_LINES`.
  - **pictures default**: on unless the posts are type only.
  - **palette**: the site's colours stay. The posts' colours are used only when the site gave none (`origin.colors: "default"`), and only if text and background reach 3:1. Then `origin.colors` becomes `"posts"`.
- **Owner edits win.**
  - The look follows the posts only when the owner has not chosen one. Own colours count as a choice, and so does a look that differs from the one the posts last set.
  - With no usable reference left, whatever the posts set is undone: the look goes back to the site's look and posts colours go back to the defaults.
- **Storage**: `kit.postStyle = { traits, decisions: { look, motifs, illustration, picturesDefault, lookApplied, colorsApplied }, from: { assetIds, analyzedAt } }`, inside the existing kit JSONB, so no column.
- **When it runs**:
  - During every analysis, after the site kit is built. The model is asked only when the set of usable reference images changed; otherwise the stored traits are applied to the fresh kit again.
  - On `POST brands/:id/post-style`.
  - In canned mode nothing is read; an existing style is only re-applied.

**API** (`src/server/studio/api.ts`, handlers in `brand/post-style.ts`):

- `GET brands/:id/references` → `{ references, postStyle, stale }`. `stale` is true when the usable images differ from the ones the style was read from.
- `POST brands/:id/references`: multipart `file`, at most 6 usable images, same response.
- `PATCH assets/:id` with `{ hidden: true | false }` on a reference image takes it out of the reading or puts it back. This is the existing route, now also for `reference`.
- `POST brands/:id/post-style`: read again and apply, same response. Allowed in `draft`, `review`, `ready` and `failed`, not while analysing. A model failure is `502 post_style_failed`, and the brand is left unchanged.

**Contract changes (additive, `src/shared/studio.ts`):**

- `assetKindSchema` gains `"reference"`.
- New `postTraitsSchema`, `postStyleSchema`, `ILLUSTRATION_STYLES` and `illustrationStyleSchema`; `brandKitSchema.postStyle?`.
- `kit.origin.colors` gains `"posts"`.

**For the other sessions:**

- **Visual (`visual/**`)**:
  - `illustrationPrompt` should take its style line from `illustrationStyleLine(kit, look)` (exported from `brand/post-style.ts`) instead of its own `LOOK_STYLE`. Today it changes only through the look. In the live check the two agree because the decision was `bold_shapes` for a `block` look. A soft-3D or line-art brand would still get the look's line until this switch.
  - The planner should offer only `kit.postStyle.decisions.motifs` when that is present.
- **studio-ui**: the "With pictures" checkbox should start from `kit.postStyle?.decisions.picturesDefault ?? true`.

**What the brand page should show** (for the studio-ui session; not built here):

- **Where**: a section under the look section, titled "Your published posts".
- **Hint**: "Add up to 6 posts you have already published, as screenshots or exported slides. Kely reads their style so new slides continue it. They are never put on your slides."
- **Control**: an upload button, "Add posts", allowing several files (PNG, JPEG or WebP, at most 10 MB each), next to a grid of thumbnails. Each thumbnail has "Don't use" or "Use again", sending `PATCH assets/:id {hidden}`; a hidden one is dimmed.
- **States**:
  - **Empty**: the hint and the button only.
  - **Uploading**: "Uploading 2 of 4…".
  - **Reading**: after uploads or a "Don't use" have settled, the page calls `POST brands/:id/post-style` once, showing "Reading your posts…" with the button disabled. It is one call for the whole batch, not one per file.
  - **Read**: one line in plain words, built from `postStyle`, for example "Your posts: illustration-led, bold type on colour fields, rounded shapes. New slides use the Block look and bold flat illustrations." Map the decision to the look's name in the look section. When `decisions.lookApplied` is false: "You chose the Index look, so Kely kept it." When `decisions.colorsApplied` is true, add "Colours taken from your posts, because your site gave none."
  - **Stale** (`stale: true`, for example after an upload failed halfway): "Read your posts again" as a secondary button.
  - **Not posts** (`postStyle` null after a read with images present): "These don't look like social media posts, so Kely kept the look from your site."
  - **Failure**: "Kely could not read your posts this time. Your brand is unchanged." with "Try again".
  - **Limit**: at 6 usable images the button is disabled, with "Remove one to add another."

**Live check** (`kely_revival`, one-off script through the real handlers; the dev server on 3130 untouched, no illustration generated):

- Brand: Chocolatin Labs (test brand), whose site gives a light editorial look (`#F7EFE7` background, `#DF6610` accent).
- As its "published posts" I uploaded five slides in Girex's bold block style from `output/studio/visual/` (`live-walk/stage3/block/slide-1..3`, `live-plan-v1/block/slide-1` and `slide-3`): blue colour fields, heavy headlines, a card photo. I left out one slide that carries a canned placeholder.

| | Before | After reading the posts |
|---|---|---|
| `kit.look` | `editorial` | `block` |
| Palette | site (`#F7EFE7` / `#DF6610`) | unchanged, site (the posts' `#FFFFFF` / `#1455F5` recorded only) |
| Illustration style line | "quiet editorial still life: soft daylight, fine paper and glass textures, generous empty space, one calm focal form" | "bold graphic composition: large rounded flat shapes, saturated colour fields, soft shadows, poster-like" |
| `illustrationPrompt(...)` Style line (visual, today) | same as the left | same as the right (through the look) |

- Traits returned: `made_of: mixed`, `density: balanced`, `shapes: mixed`, `illustration: none`, `background: colour_fields`, `type_weight: heavy`.
- Decisions: `look: block`, motifs all five, `illustration: bold_shapes`, `picturesDefault: true`, `lookApplied: true`, `colorsApplied: false`.
- `stale` was true after the uploads and false after the re-read.
- Undo: setting all five references to "Don't use" and reading again brought the look back to `editorial` and removed `postStyle`, so the test brand is as it was. The images stay stored, hidden.

**Checks and spend.**

- `.claude/skills/verify-change/scripts/verify.sh --integration`: tsc clean, unit tests 242/242, studio integration tests 17/17. The September suites were skipped by design.
- New tests:
  - the repeat fix;
  - the decisions: site colours kept, look and illustration line change, an owner's own look is kept, the posts' palette is used only without site colours, and undo restores.
- Spend: the vision call cost **USD 0.00029** (1,809 input tokens for 5 images, 118 output). The undo run made no model call. Total studio spend is $1.4409.

**Still weak.**

- Traits are coarse. A mixed set gives `shapes: mixed` and all five motifs, so the posts did not narrow the motifs here.
- The illustration style comes from the posts only after the visual session switches `illustrationPrompt` to `illustrationStyleLine`.
- Fonts are not read from the posts; they still come from the site.
