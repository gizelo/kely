# Studio post creation: completion report

> Dated report. Since 2026-12-07 the repository holds only studio (`docs/studio-reports/clean-project.md`): the September app is gone, migrations 001–029 are one `migrations/001_kely.sql`, the local database is `kely` (not `kely_revival` or `kely_fixture`), and the work is on `main`.

Area: `src/server/studio/post/` and `src/components/studio/post/`. Date: 2026-11-19. Nothing committed.

## What was built

Server (`src/server/studio/post/`):

- `material.ts`: the material items the writer may rest on (`I<n>` = the answer to `Q<n>`, `F<n>` = brand fact) and the shared context. The shared context holds the brand, platform, language, post job, idea, facts, interview, the questions the founder skipped, the brand brief, constraints and example posts. It is the first developer message of every call in one generation, so all calls share one cacheable prefix.
- `prompts.ts`: the prompts ported from the spike, plus strict zod output schemas for every step.
- `pipeline.ts`: two pipelines.
  - `writeQuestions` asks for 3–4 questions in the brand's language (`gpt-6-luna`).
  - `writeVariants` runs angles (8–10, `gpt-6.1-terra`), then the binary filter (specific, grounded, duplicate; `gpt-6-luna`), then spread selection, then three drafts (`gpt-6.1-terra`). Each draft gets a span-only critique from `gpt-6.2-sol`, a different model from the writer, and only the flagged spans are rewritten (`gpt-6.1-terra`).
  - Every call goes through `callModel` with a labelled canned value. Model output is trimmed, bounded and checked against the post's material before it is stored. An angle whose `ref_id` is not in the material is dropped. Placeholders are recomputed from the text.
- `select.ts`: spread selection (defect 2).
- `spans.ts`: applies span rewrites and cleans the seams (defect 3).
- `measure.ts`: word-level normalised edit distance and the variant-overlap metric.
- `handlers.ts`: real `prepareQuestions`, `saveAnswers`, `generateVariants`, `chooseVariant` and `updateFinalText`.
- `canned.ts`: canned outputs built from the post's own material, so with live calls off the variants differ, the critique flags a span and the rewrite removes it. Everything is labelled `[Canned]`.

Panels (`src/components/studio/post/`):

- **Interview:**
  - Before questions exist, the one action is "Start the interview".
  - Each question then has an answer field that saves on blur. Saves are queued so they never overlap.
  - "I don't know this one" marks a question as skipped, and the note says the drafts will leave a `[NEEDS: …]` gap. "Answer it after all" undoes it.
  - The one action is "Write three variants". It is enabled once something is answered, or when every question is skipped.
  - Once variants exist, the interview folds into a summary ("Interview · 3 of 4 answered") that can still be opened and edited.
- **Variants:**
  - The three variants sit side by side. Each shows its angle and "Built on: Your answer to question N" (or the fact's source URL) with the quote it rests on.
  - `[NEEDS: …]` placeholders are highlighted, with a count of gaps. The editor's applied span fixes are in a fold.
  - Each card has a "Choose this one" button. "Write a new set" sits below; it asks for confirmation if a choice would be set aside.
  - After choosing, the panel folds to "Variants · you chose variant N". Switching or writing a new set stays possible inside the fold.
- **Your post:**
  - A text editor for the final post.
  - Remaining placeholders are listed and highlighted.
  - "Copy text" is the primary action. It falls back to select and `execCommand("copy")` where the async clipboard is refused, which is the case in the embedded browser pane.
  - "Save changes" becomes primary when the text has unsaved edits, and "Undo changes" is available.
- **`post.module.css`**: the panels' styles. **`needs.tsx`**: the placeholder highlighter.

State changes:

- Answers can be saved, and a new set can be generated, from `questions_ready`, `variants_ready`, `text_final` and `ready`, and from `failed` at `generate`.
- Asking again supersedes the old set through `replaceVariants`. Nothing is deleted. Asking again also clears the chosen variant, the final text and the slides.

### The three live-run defects

1. **Variants shared most of their body.**
   - Each draft is told it is one of three. It builds the body on its own angle's item, and may add one or two supporting details only from items that are not reserved.
   - Every other kept angle's material is listed as reserved: the whole item when that angle rests on a different item, only its quote when both rest on the same item.
   - The same reserved list goes to the span rewrite. In the first English run a rewrite had brought reserved material back in.
   - A brand constraint may still take one sentence in every post.
   - The overlap is measured on every generation and stored in the `variants_generated` event.
2. **Angle selection took the first three that passed.**
   - `selectAngles` is a greedy spread. Each slot takes the candidate with the highest score:
     - new material item +4;
     - new purpose +2 (what_happened, result, number, what_went_wrong come from the question the answer belongs to; facts count as `fact`);
     - founder answer +1.
   - Ties go to the earlier angle.
   - Angles that passed all checks are used first. Grounded non-duplicates that failed only the specificity check fill remaining slots, and are labelled as such.
   - Each kept angle's `keep_note` records its slot, the reasons and the score, for example `slot 2: passed; new item I2, new purpose result, founder answer; score 7 of 9 candidate(s)`.
3. **Removing a span left stray whitespace.**
   - `applySpans` replaces the first verbatim occurrence only. A span that is no longer present is marked `applied: false`.
   - Cleanup works per line: it collapses double spaces, removes the space before punctuation, trims lines, drops lines that are only punctuation, and collapses runs of blank lines.
   - When an empty replacement removes a sentence opener, a leading `,` `;` `:` or dash is removed and the next letter is capitalised.

### Measurement signals (`studio_event`)

- `questions_prepared`: count, purposes, canned.
- `answers_saved`: answered, skipped, asked.
- `variants_regenerated`: the number of variants superseded, whether a variant had been chosen, and the status it came from.
- `variants_generated`:
  - count, canned, whether it was a regeneration;
  - angles proposed and passed;
  - each kept angle's ref and purpose;
  - the overlap metric;
  - placeholders per variant.
- `variant_chosen`: variantId, angleId, refId, position, previousVariantId.
- `text_edited`:
  - `editDistance`: word-level Levenshtein distance divided by the longer text's word count, between the chosen variant's text and the saved text;
  - `editDistanceFromDraft`: the same against the pre-critique draft;
  - `placeholdersLeft`, position, length.

## Edits outside my folders

- `src/shared/studio.ts`: one strictly additive field, `answerSchema.skipped: z.boolean().optional()`, with a one-line JSDoc. Without it a skipped question would not survive a reload and could not be told apart from an unanswered one. Nothing was reordered or renamed.
- `tests/studio-post.test.ts`: a new test file. The `tests/*.test.ts` glob only picks up files there.
- No migration. Everything fits the existing JSONB columns.

## Deviations from the contract

- `saveAnswers` and `generateVariants` also start from `text_final` and `ready`, so a user who has already chosen a variant can change answers or ask for a new set. Generation already cleared slides in the stub. Regenerating after choosing asks for confirmation in the UI.
- `saveAnswers` merges the sent answers into the stored set instead of replacing it, so one answer can be autosaved at a time.
- The edit-text event keeps the stub's type name `text_edited` and adds the distance fields.
- Each call's `schemaName` names the step kind (`studio_post_draft`), not the angle. The name is part of the cached prefix: with per-angle names the first English run got zero cache hits. With the fix, the later drafts and critiques read about 2.4k cached tokens each.
- Drafts start 1.2 s apart (live only), so the first draft has written the shared prefix to the cache before the others read it.

## Final prompts

The full text is in `src/server/studio/post/prompts.ts`. Changes from `scripts/spike/text/prompts.ts`:

- **Questions:** "each with a different purpose"; build on the facts and the brief.
- **Angles:** "give every interview answer at least one angle of its own"; "copy only the part this angle needs, not the whole item".
- **Shared context:** adds the brand brief (audience, voice, positioning, own terms, avoid), and lists the skipped questions as material that does not exist.
- **Writer (developer message, identical across drafts and rewrites):**
  - The body develops the angle's own item.
  - An explicit "Never invent a fact, number, customer, name or quote", with the placeholder rule `[NEEDS: …]`.
  - Native-language guidance:
    - German: „…“, Sie, German word order and compounds.
    - Russian: «…», the long dash, Russian verbs instead of English noun chains, no calques such as «сделать разницу».
- **Draft (user message), the new block:**
  ```
  ## This post is one of three the founder will choose between
  The other two are written on different angles at the same time. For the choice to be real, each post must tell its own story from its own material.
  - Build the body on I2. You may add one or two supporting details from other items that are not reserved below, briefly and only where they serve this angle.
  - Reserved for the other posts; do not retell, summarise or reuse their details, numbers, examples or quotes:
    - I1 (the whole item), the base of angle A1.
    - I3 (the whole item), the base of angle A5.
  - A brand constraint may still need a short clause in every post; say it in your own words for this post, in at most one sentence.
  ```
- **Rewrite:** the same reserved list, introduced by "a replacement must not bring in material reserved for the other two".
- **Critique and filter:** unchanged from the spike.

## Verification

**Live runs through the handlers.**

- Harness: a throwaway script, `run-post.mts` in the session scratchpad. It creates a test user, a ready brand with the Kely facts and constraints, and a post. It runs `prepareQuestions`, then `saveAnswers` with the real answers from `scripts/spike/cases/kely.json`, then `generateVariants`, and polls until the post is `variants_ready`.
- Russian used the same true facts and answers written in Russian. Quotes from the English README were kept in English.
- Database: `kely_revival`.

**Overlap** between the three final variants (mean over pairs):

| Run | Trigram Jaccard | Share of trigrams shared | Identical sentences (≥4 words) |
|---|---|---|---|
| Spike, 2026-11-19 (before) | 0.163 | 0.280 | 2 |
| English, first run of the port | 0.051 | 0.095 | 0 |
| English, final run (after the rewrite fix) | 0.098 | 0.179 | 0 |
| Russian | 0.022 | 0.042 | 1 |

What the variants still share is the closing paragraph: why I'm rebuilding, plus the "not proven yet" caveat. Every post needs that closing because it is the idea of the post and a brand constraint. The bodies no longer repeat each other's material.

The model's interview questions (English, live):

1. (what_happened) When did you first see a Kely draft that merely paraphrased a company's website, and what was the specific post or moment that made you decide to rebuild it?
2. (result) What do you want the founder interview to give Kely that the website could not, and who do you expect that to help first?
3. (number) How many draft variants will you blind-rate for the rebuild, and what would count as a pass?
4. (what_went_wrong) What has been the hardest part of getting Kely to ask useful questions instead of producing another website summary?

**English final variants** (angles A1 on I1, A3 on I2, A5 on I3; slots 1–3, all "passed; new item, new purpose, founder answer; score 7"):

Variant 1:
```text
Two months after I stopped working on Kely, I reopened an old Girex carousel.

The first slide said: "Cross-border money movement has a model behind it." Just a headline on an empty beige background.

The caption wasn't much better. It rewrote the homepage with hedges like "the stated structure." There was nothing in it that a Girex competitor couldn't have posted.

The other brands had their own version of the same visual: a headline and two grey ovals.

That's why I'm rebuilding Kely around a different starting point. Before writing, it should interview the founder. The planned flow starts with the post's purpose, asks questions, explores angles and produces three versions for a person to edit.

Kely is still in local development, and the new flow isn't proven yet. The goal is a post the founder would publish after a light edit, not one that needs no human input.
```

Variant 2:
```text
Kely had 24,000 lines of code and guarded a $10 API budget very carefully.

Most of that code was for credits, quotas and two spend ledgers. I had built substantial infrastructure before solving the core problem: Kely had nothing to say beyond what was on a company's website.

That's why I'm rebuilding it around the material a founder can provide. Before writing, the new flow starts with the post's job and interviews the founder. I expect that to bring out things a website won't: what happened last week, a number, or what broke.

The new flow is a script for now, not part of the app, and it isn't proven yet. Kely is a personal project in local development; it isn't deployed or sold.

I'll be the first person to use it, writing about Kely and my job search. The goal is a draft I can publish after a light edit, not one that needs no human input.
```

Variant 3:
```text
Three very different brands showed the same pattern in Kely's drafts.

A money exchange, a dental practice in Heidelberg and a labrador kennel: three brands, three languages, and the same pattern. Each post retold the website, with caveats.

The pipeline wasn't getting enough material to say anything else.

I also rewrote the product spec three times in ten days in September. None of those rewrites touched what the post actually said.

That's why I'm rebuilding Kely around a different flow: start with the job of the post, interview the founder, explore angles and draft three variants. A person then chooses what to edit.

Kely is still in local development, and the new flow isn't proven. The goal is a post I can publish after a light edit, not one that needs no human input.
```

The critic flagged and the rewrite fixed:

- "asks questions about the post's job" (unsupported);
- "got the same kind of post from Kely" (unsupported);
- "It wasn't just one awkward draft." (filler, removed with a clean seam);
- "last September" → "in September" (unsupported).

**Russian variants** (same angles):

Variant 1:
```text
Через два месяца после паузы в работе над Kely я открыл карусель для Girex.

На первом слайде был заголовок на пустом бежевом фоне: «Cross-border money movement has a model behind it».

Подпись пересказывала главную страницу компании, добавляя оговорки вроде «заявленная структура». В ней не было ничего, что не мог бы опубликовать любой конкурент Girex.

Эта карусель показала мне проблему старого подхода: экспорт есть, а сказать в посте нечего.

Поэтому я пересобираю Kely вокруг интервью с фаундером. Сначала — вопросы о самой идее или событии, затем — выбор углов и три варианта поста. Я хочу, чтобы основой был материал самого фаундера, а не только текст с сайта.

Пока это процесс, который я проверяю, а не доказанный результат. Kely остаётся личным проектом в локальной разработке: продукт не запущен и не продаётся.

Цель — пост, который фаундер сможет опубликовать после лёгкой правки, на которую уйдёт не больше двух минут.
```

Variant 2:
```text
В старой Kely было 24 тысячи строк кода, и она бережно охраняла бюджет API в 10 долларов.

Большая часть кода занималась кредитами, квотами и двумя журналами расходов. Но всё это не решало главную проблему: Kely было нечего сказать.

Она брала информацию с сайта компании и пересказывала её. При этом за пределами сайта остаётся то, из чего мог бы получиться пост: что произошло на прошлой неделе, какая появилась цифра или что сломалось.

Поэтому я пересобираю процесс. Вместо того чтобы сразу писать по материалам сайта, Kely сначала должна расспросить фаундера. Затем — предложить несколько подходов к теме и три варианта текста, из которых человек выберет один для правки.

Пока это только скрипт: в приложении нового процесса нет. Я ещё не знаю, удастся ли с его помощью получать посты, готовые к публикации после лёгкой правки. Но сначала хочу проверить, помогает ли интервью найти то, о чём вообще стоит писать.
```

Variant 3:
```text
Я посмотрел старые посты Kely для трёх брендов на трёх языках и увидел одну и ту же картину.

Girex, стоматология в Гейдельберге и питомник лабрадоров — очень разные бренды. Но во всех трёх случаях посты пересказывали сайт, добавляя оговорки.

Kely писала из одного и того же ограниченного источника — сайта компании.

При этом в сентябре продуктовую спецификацию переписывали три раза за десять дней. Ни одна из этих переделок не затронула главное: что именно говорится в посте.

Поэтому я пересобираю процесс. Вместо того чтобы начинать с сайта, хочу сначала определить задачу и взять интервью у фаундера. Затем — найти углы подачи, подготовить три варианта и точечно править выбранный.

Новый процесс я пока проверяю: Kely остаётся личным проектом в локальной разработке.

Моя цель — посты, которые я смогу опубликовать после лёгкой правки.
```

The Russian run's model questions were in Russian, addressed with «вы». The critic caught three `not_x_but_y` constructions («а не …») and one filler sentence. The Russian is not translated English, though «Kely писала из одного и того же ограниченного источника» is a little stiff.

These are test outputs on the founder's own project material, not posts for a client brand.

**Browser** (shared server, canned mode, own test user signed up through the studio):

- The brand and the first post were created through the studio API from the page. A second post created through the New post form opened on "Start the interview". On the first post: interview started; one answer typed, one question skipped; reload restored both.
- Here I found and fixed a bug: two autosaves racing (blur plus skip) lost an answer. Saves are now queued.
- Generated. While generating, the page shows the status and the interview folds.
- Chose variant 2; reload kept `text_final` and the chosen card. Edited the text, which replaced the placeholder so the gap list emptied, and saved; reload kept the edit.
- Copy reported "Copied to the clipboard." after a real click, through the fallback.
- "Write a new set" moved the post back to `variants_ready` with three new variants. The old three are still stored, marked superseded, and the chosen variant and final text were cleared.
- The database had every event listed above, including `text_edited` with `editDistance: 0.1765`.

**Checks:**

- `./node_modules/.bin/tsc --noEmit` passes for the whole project at the time of writing.
- `node --import tsx --test tests/*.test.ts`: 214 tests pass.
- The new tests (5) cover:
  - spread selection versus first-three;
  - fallback labelling;
  - clean removal of spans;
  - a span that is not verbatim being ignored;
  - edit-distance normalisation.

## Live spend

Owner `studio-post-agent-test` in `kely_revival`: **USD 0.1690** in all, against a budget of USD 1.00. The whole `studio_spend` table was at $0 before I started.

| Run | Cost |
|---|---|
| English, first run (with questions) | $0.0699 |
| Russian (with questions) | $0.0516 |
| English, final run (no questions step) | $0.0475 |

## Known gaps

- What the variants still share is the closing paragraph. It is the post's idea plus a brand constraint, so every post needs it. If that is still too much, the next step would be to split the unreserved supporting items between the three drafts.
- The writer occasionally slightly over-generalises, and the critic does not always flag it, for example "I had built substantial infrastructure…" in English variant 2. The writer still invented no facts or numbers in the runs I read.
- The critic and rewrite fix spans in the post language, but the angle idea shown on each card is English (by design of the spike prompts). The studio UI is English, so it reads consistently there; a Russian founder sees an English one-line angle summary.
- A live `prepareQuestions` runs inside the request, a few seconds with `gpt-6-luna`. The button shows "Preparing questions…", but a second click from another tab could start a second call.
- No German live run. The prompt carries German guidance, but it was not checked against the API.
- The harness lives only in the session scratchpad and was not added to the repo.
- The test brand and posts created by the harness remain in `kely_revival` under the `studio-post-agent-test` user, and the browser test user remains too.
