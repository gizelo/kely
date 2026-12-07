# Current interface: own reading (2026-11-21)

> Dated report. Since 2026-12-07 the repository holds only studio (`docs/studio-reports/clean-project.md`): the September app is gone, migrations 001–029 are one `migrations/001_kely.sql`, the local database is `kely` (not `kely_revival` or `kely_fixture`), and the work is on `main`.

Sources: September landing at http://localhost:3130/ (screenshot `output/design-research/current/landing-first-screen.jpg`), studio "before" screenshots on branch `claude/studio-design-cb3251` (`.claude/worktrees/studio-design-cb3251/output/studio/design/before/`), the live walk `output/studio/orchestrator-walk/` (Girex, real model output), the audit `docs/studio-reports/design.md` on that branch, and the component copy in `src/components/studio/**` (read only).

## Landing (September, `src/app/page.tsx` → `PublicLanding`)

- Eyebrow "YOUR AI DESIGNER", headline "On-brand social posts, without the design work." Sub: "Tell Kely what you want to say. Kely shapes the plan with you, learns your style…". CTA "Join the private beta", then a waitlist email form. No way in: studio sign-up is not linked.
- The promise is the September product: "Approve the plan", "Refine in words", "Kely remembers lasting preferences". The revived flow has no plan approval and no chat refinement; it has interview → three variants → pick. The landing sells a different product.
- The hero visual and the three "Concept examples" are labelled concept work, not Kely output. The real slides Kely now renders (`output/studio/orchestrator-walk/sheet.png`) are stronger proof and are not shown.
- Says "designer" first; the research says the text (specific facts from the founder) is what wins. The landing does not mention the interview, the three variants, or that Kely reads the site.
- Visual: lavender/lime pastel, italic violet serif accent in the headline, rounded tablet mock. Reads as a 2024 AI-startup template.

## Studio flow today, counted

| # | Screen / state | What the user does | Kely could do it |
|---|---|---|---|
| 1 | Sign up | name, email, password | — |
| 2 | Brand form | brand name, website (marked optional), language select, facts "one per line", example posts one box each, 4 style controls (person, length, emoji, hashtags), logo, photos → Analyse | language from site; name from site; facts from a pasted paragraph; split pasted posts; logo from site |
| 3 | Wait (brand analysis) | one grey sentence | — |
| 4 | Brand review | 12 facts each in a textarea with quote and Remove; 4 style controls again; 7 brief textareas; 4 hex pickers, 2 font selects, slide look select; images with a label field and "Don't use" each → Confirm | show only uncertain facts; brief and look are Kely's job, shown as a summary with "change" |
| 5 | Posts home | brand select (one option), platform, job (6 options), idea → Create | brand implicit; job inferred from idea; platform remembered |
| 6 | Post: start | press "Start the interview" | questions ready when the post opens |
| 7 | Interview | 3–4 questions, textarea each, "I don't know this one", "Ask different questions" → "Write three variants" | — (this is the user's real input) |
| 8 | Wait (variants, 2–3 min) | one grey sentence | — |
| 9 | Variants | read three full posts in misaligned cards, three violet buttons | a one-line difference per variant |
| 10 | Your post | plain textarea; saving clears slides; `[NEEDS: …]` gaps overwritten by hand | gap as a field; slides follow text |
| 11 | Slides start | press "Design slides" | render in default look once a variant is chosen |
| 12 | Wait (slides) | — | — |
| 13 | Slides panel | look ×3, checks report, edit text, plan again, image upload with label + kind, illustration subject | checks only on failure; image label/kind proposed |
| 14 | Export | ZIP, PDF, TXT, PNG 1…n | one "Download for LinkedIn" + "Copy caption" |

Decisions before the first post is in hand: about 25 explicit choices or fields (excluding the three interview answers and the sign-up), four button presses that only start a step, three waits with no progress, and a review screen with roughly 30 editable items. The founder's principle is that the user supplies only the essence, the description, the business and the features; everything else on this list is Kely's job.

## What the live run shows that canned screenshots hide

- Live variants are 150–300 words; three columns become very tall and the choose buttons sit at different heights (orchestrator-walk `04-variants.png`).
- Variants 1 and 2 of the Girex run repeat the same compliance paragraph ("Identity verification is required…"). The interface presents them as three equal choices although two read as near-duplicates; a one-line "what is different" would expose this.
- The brand review for one site already holds 12 facts, all "Quote checked on your site". When everything carries the same green tag, the tag carries no information.
- The variant headline (the angle) is already a good summary of the difference ("Open with the grocery-shopping moment…", "Present the launch as a simple sequence…", "Make the launch practical…"). It is set in the same grey 14 px as everything else.
- The slides are the most finished-looking thing in the product (bold brand colour, real logo, big type). The interface around them looks less designed than the output.

## Visual language today

- Every block is a white card with a dark 1 px outline and 22 px radius; one sans at near one size; violet primary; pastel status chips in capitals (`VARIANTS READY`, `REVIEW`).
- No distinction between what Kely wrote (the product) and what Kely says about it (the interface).
- At 390 px every screen scrolls sideways by 11 px.

## Candidate direction on the design branch (not a decision)

"Editorial desk": warm paper `#f6f4ef`, ink-black actions, violet-ink accent, Source Serif 4 for headings and post text, Inter for the UI, hairline rules between steps, step bar, folded finished steps, variants on a subgrid, wait panel with elapsed time and ghost columns, manuscript editor, sticky slide preview. It solves layout problems well; as a brand it is close to many 2025 "warm paper + serif" AI writing tools, so it is one of the directions to weigh, not the answer.
