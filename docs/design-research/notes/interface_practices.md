# Interface practices for an AI post-creation tool (Kely)

Researched 2026-11-21. Labels: [research] = peer-reviewed or controlled study; [guideline] = published design guideline from a platform or institution; [practitioner opinion] = vendor or practitioner writing, no controlled data; [inference] = my own reasoning from the cited findings, applied to Kely. Dates are publication or last-update dates as shown on the source. Where a source page showed no date, it says "undated".

Kely flow for reference: sign up → paste website → brand built (1–3 min) → review brand → short idea → exactly three questions → three text variants (1–3 min) → pick → edit → slides rendered (1–3 min) → export.

## 1. Onboarding to first value

### Takeaway
Hard evidence on SaaS time-to-value is thin and mostly vendor-sourced; the strongest data is indirect (forced account creation costs roughly one in five e-commerce users). The well-supported principles are: infer what you can, ask only what the model cannot infer, and route review effort to uncertain items instead of asking users to check everything.

### Cited Findings
- [research/industry benchmark] Mandatory account creation causes about 18% of shoppers to abandon checkout (Baymard, undated learn page). Third-party reports of Baymard or Statista data give 19–26% for 2024; I could not verify those against Baymard's paywalled study — [Baymard: Reduce cart abandonment](https://baymard.com/learn/reduce-cart-abandonment); [Contentsquare cart abandonment stats (19%)](https://contentsquare.com/guides/cart-abandonment/stats/); [RetailBoss, 2024 ranking (26%, Statista)](https://retailboss.co/10-reasons-for-abandonment-during-checkout-in-the-u-s)
- [practitioner opinion] Median B2B SaaS time-to-value is "around 30 days", top performers under 7 days (vendor blog, no methodology) — [Supademo, undated](https://supademo.com/blog/product-led-onboarding-tactics)
- [practitioner opinion] Reverse trials (full access first, no card) are claimed to shorten time-to-value; no measured figure is given — [ProdPad](https://www.prodpad.com/?p=82728); [Userpilot, 2022-07-02](https://userpilot.com/blog/2022/07/02/saas-reverse-trial/); good free-to-paid conversion 3–5%, great 6–8% — [CommandBar, Aug 2024](https://helphub.commandbar.com/blog/maximize-your-conversion-with-reverse-trials)
- [guideline] Set expectations up front: "Make clear what the system can do" (G1) and "how well the system can do what it can do" (G2) are the first two of Microsoft's 18 Human-AI guidelines (Amershi et al., CHI 2019) — [Microsoft HAX Design Library](https://www.microsoft.com/en-us/haxtoolkit/library/); [publication page, 2019](https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/)
- [guideline] Apple: "Set clear expectations about what your AI-powered feature can and can't do"; for open-ended inputs "consider offering curated suggestions that make it easy to get started"; if there are known limitations "let people know up front, show them how to get good results" — [Apple HIG Generative AI, updated 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [guideline] Apple, on inferring vs asking: "ask people to provide the information needed for the feature to work well rather than solely inferring personal or cultural characteristics" — [Apple HIG Generative AI, 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [guideline] Microsoft G10 "Scope services when in doubt": disambiguate or degrade gracefully when uncertain about user goals — [HAX Design Library](https://www.microsoft.com/en-us/haxtoolkit/library/)
- [practitioner opinion, common product practice] Review of auto-extracted data is routed by confidence: fields above a threshold pass automatically, fields below go to review; low-confidence fields are visually flagged (Box) or highlighted yellow (MuleSoft); split-pane with source beside extracted values; null/missing values should go to a separate "missing data" path, not mixed with low-confidence — [Box: confidence levels and HITL review, undated](https://support.box.com/hc/en-us/articles/50863269964179-Confidence-levels-and-human-in-the-loop-review-for-Box-Preview); [MuleSoft IDP review docs, undated](https://docs.mulesoft.com/idp/reviewing-processed-documents); [Landing AI HITL workflows, undated](https://landing.ai/llms/building-human-in-the-loop-review-workflows-for-document-ai)
- [guideline] PAIR: showing that a prediction could be wrong lowers trust in that specific output, which is the goal (calibration, not maximum trust) — [PAIR Guidebook, Explainability + Trust chapter](https://pair.withgoogle.com/chapter/explainability-trust/) (2nd edition; chapter page undated)

### Inferences
- [inference] Kely's website-only start is already the "infer first" pattern. The brand review screen should not be a full form to approve: show the brand as a readable summary, and mark only fields where extraction was thin or guessed (e.g. "Not found on your site — tell us" for missing audience/offer, separate from "we guessed this" for low-confidence values). Matches the HITL split of missing vs low-confidence.
- [inference] Since brand building takes 1–3 min, consider starting it before account creation (paste URL on landing → account form while it runs). This uses the wait productively and pushes signup after commitment. Not directly tested anywhere I found; the Baymard figure only shows forced-signup friction in checkout.
- [inference] Show a first concrete artifact (e.g. "here's how we'd describe you" or a sample post headline) on the brand screen so the "aha" comes before the second 1–3 min wait.

### Gaps
- No controlled study found on try-before-signup vs signup-first for AI SaaS activation; all time-to-value numbers are vendor blogs.
- No primary source found for "progressive profiling" effect sizes.

## 2. Asking questions inside a flow

### Takeaway
Evidence favours one question per screen for focused, branching flows (GOV.UK) but shows no completion-rate difference on desktop and some mobile friction for page-by-page (SurveyMonkey). For three questions, either works; what matters more is examples, a skip path, and short "why" text. Voice is about 3x faster than phone typing for short text.

### Cited Findings
- [research/government UX research] GOV.UK: "very simple one-question-per page designs work better for our users than anything more complicated — at least as a starting point"; they also found one-question-per-page easier for non-linear flows — [GOV.UK design notes, "One thing per page", 2015-07-03](https://designnotes.blog.gov.uk/2015/07/03/one-thing-per-page/); [GOV.UK user research blog, 2015-08-13](https://userresearch.blog.gov.uk/2015/08/13/no-more-accordions-how-to-choose-a-form-structure/)
- [research/industry] SurveyMonkey found little difference in completion and break-off between scrolling and paged formats on PCs; on phones, paged presentation produced more technical difficulties and lower satisfaction — [SurveyMonkey Curiosity, undated](https://surveymonkey.com/curiosity/pros-cons-of-scrolling-and-multiple-pages-in-surveys)
- [guideline] NN/g: single-column layouts outperform multi-column for completion; "one thing per page" is an application of reducing cognitive load — [NN/g, 4 Principles to Reduce Cognitive Load](https://nngroup.com/articles/4-principles-reduce-cognitive-load) (date not shown in search results)
- [practitioner opinion] One-at-a-time suits short to medium forms; 20–30 questions one-at-a-time feel longer than 5–6 pages — [Fillout blog, undated](https://fillout.com/blog/one-question-at-a-time-form); [Jotform blog, undated](https://jotform.com/blog/one-at-a-time-question-on-survey-form)
- [research, classic 2016] Speech input on a phone was 3.0x faster than the iPhone keyboard for English, with a 20.4% lower error rate (Ruan, Landay et al., 32 participants) — [Stanford News, 2016-08-24](https://news.stanford.edu/stories/2016/08/stanford-study-speech-recognition-faster-texting); [paper page](https://hci.stanford.edu/research/speech/paper.html). Critique: it compares speech to phone texting, not typing generally, and error correction is easier in text — [Language Log](https://languagelog.ldc.upenn.edu/nll/?p=27785)
- [guideline] Apple: "offer diverse, predefined example inputs that hint at what's possible" — [Apple HIG Generative AI, 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [guideline] Apple: when asking for personal data, "explain the benefits in a way that's concise, specific, and easy to understand" — [Apple HIG Generative AI, 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [research] ABScribe (CHI 2024, n=12): task-focused prompt buttons led writers to blunter, more generalizable prompts than a chat baseline, where users were polite and verbose; the button interface lowered perceived workload with large effect sizes — [arXiv 2310.00117, CHI 2024](https://arxiv.org/abs/2310.00117)

### Inferences
- [inference] For Kely's three questions: on desktop show all three on one page with a progress cue (only three, low load), or one-per-screen with "1 of 3". On phone, one per screen with a large text area and a mic button is the stronger choice given the 3x speech speed, even though SurveyMonkey saw paged friction on phones (that was for long surveys with page loads; keep transitions client-side).
- [inference] Each question should show: the question, one line of "why we ask" tied to the post ("so the post has a real number, not a generic claim"), one example answer drawn from the user's own brand, and a visible "Skip / I don't know — let Kely decide" option. Skipping should be safe and the output should say what was assumed.
- [inference] Avoid a chat transcript for the questions: ABScribe suggests structured controls produce terser, more useful inputs than chat.

### Gaps
- No NN/g article directly comparing conversational (chat-like) vs form question flows with completion data.
- No controlled data found on "I don't know" options' effect on output quality in AI writing tools.

## 3. Waits of one to three minutes

### Takeaway
Past 10 seconds a spinner is wrong; show progress as steps or percent, text that says what is actually happening, elapsed time or a rough estimate, and let users leave with a salient completion notice. Visible work ("labour illusion") raises perceived value, with a caveat that it also exposes idle time.

### Cited Findings
- [research, classic] Nielsen's thresholds: ~0.1 s feels instant, ~1 s keeps flow, ~10 s is the attention limit; past 10 s show percent-done or users assume failure (based on Miller 1968) — [NN/g topic: response time](https://www.nngroup.com/topic/response-time/); [NN/g, Response Times: The 3 Important Limits, 1993, updated 2014](https://www.nngroup.com/articles/response-times-3-important-limits/)
- [guideline] Progress indicator for anything over ~1 s; looped animation only for ~2–10 s; percent-done for 10 s+; if estimates vary widely, switch to percent-done earlier; add explanatory text ("Loading comments…"), counts ("3 of 50"), a time estimate when over 10 s ("About 3 minutes remaining"); keep estimates rough and pad them; let users stop long actions; avoid static "Loading…" — [NN/g, Katie Sherwin, "Progress Indicators Make a Slow System Less Insufferable", 2014-10-26](https://nngroup.com/articles/progress-indicators)
- [research, cited by NN/g] Users who saw a moving progress bar were willing to wait on average 3x longer than with no indicator (University of Nebraska-Lincoln study) — [NN/g, 2014-10-26](https://nngroup.com/articles/progress-indicators)
- [guideline] For waits over 10 s: show percent complete or time remaining when estimates are reliable; otherwise a list of completed and remaining steps; show the current step without excessive system detail; show elapsed time; offer background processing; completion notices must be highly salient, should not auto-dismiss, and should summarise what happened — [NN/g, Kate Kaplan, "Designing for Long Waits and Interruptions", 2021-09-05](https://www.nngroup.com/articles/designing-for-waits-and-interruptions/)
- [guideline] Apple: generative models take longer, "design a loading experience or generate in the background while a person uses another part of the app"; use specific feedback ("Summarizing key themes from your notes") instead of "Processing…"; "Specific feedback reduces uncertainty and makes waiting feel purposeful"; on failure "describe what happened in plain language and offer a clear next step" — [Apple HIG Generative AI, updated 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [research] Labour illusion: in five experiments (travel and dating sites), people preferred a slower site that showed its work over an instant one with identical results; mediated by perceived effort and reciprocity — [Buell & Norton, Management Science 57(9), 2011](https://pubsonline.informs.org/doi/10.1287/mnsc.1110.1376)
- [research] Caveat: true operational transparency shows idleness as well as effort; earlier work assumes customers see effort but not loafing — [Bray, MSOM 2023 (preprint PDF)](https://www.kellogg.northwestern.edu/faculty/bray/doc/transparency/transparency.pdf)
- [research, classic] Progress bars with backward-moving, decelerating ripples reduced perceived duration by ~11% (abstract-level figure, not checked against full PDF) — [Harrison, Yeo, Hudson, "Faster Progress Bars", CHI 2010](https://chrisharrison.net/index.php/Research/ProgressBars2)
- [guideline] Skeleton screens communicate what the page will look like; not needed for loads under 1 s; they are a tool for perceived wait, not a substitute for performance — [NN/g, Skeleton Screens 101](https://nngroup.com/articles/skeleton-screens/) (date not shown in excerpt)

### Inferences
- [inference] For each of Kely's three long jobs, show a step list that reflects real pipeline stages ("Reading your site — 4 pages found", "Pulling your offer and audience", "Writing variant 2 of 3", "Rendering slide 3 of 6"), with elapsed time and a rough "usually 1–3 min". Only tick a step when the backend actually finishes it (Bray's caveat: fake progress or visible stalls hurt).
- [inference] Stream partial results where real: show each text variant as soon as it completes rather than waiting for all three; show slides as each renders. This is both progress and early value. (No controlled study found on streaming vs batch reveal; this follows NN/g's "show completed steps" and Apple's "generate in the background".)
- [inference] Offer "You can leave — we'll email you when it's ready" for the 1–3 min waits, and make the result reachable from a recent-items list on return (NN/g 2021). Email requires an explicit opt-in.
- [inference] Use skeletons only for the final reveal layout (e.g. three variant cards appearing), not as the main indicator for a 1–3 min wait.

### Gaps
- Buell & Norton's limits (how long a transparent wait can be before preference flips) were not verified in this session.
- No 2023–2026 controlled study found specifically on waiting UX for LLM generation (streaming vs progress steps).

## 4. Comparing three variants

### Takeaway
Choice-overload effects are real but conditional: they grow with option complexity, preference uncertainty and a desire to minimise effort. Three text variants is within the range practitioners use (text tools often give 2, image tools 4). The supported design moves are making variants meaningfully different, labelling what differs, comparing in place, and allowing regeneration or partial changes instead of all-or-nothing.

### Cited Findings
- [research] Meta-analysis (99 observations, N=7,202): assortment size causes choice overload when moderated by choice-set complexity, decision difficulty, preference uncertainty and an effort-minimising goal — [Chernev, Böckenholt & Goodman, J. Consumer Psychology 25(2), 2015](https://www.kellogg.northwestern.edu/academics-research/research/detail/2015/when-product-assortment-leads-to-choice-overload-a-conceptual/)
- [research] Earlier meta-analysis (63 conditions) found a mean effect near zero with large variance; the literature is split — [Scheibehenne, Greifeneder & Todd, 2010](https://abcwest.cogs.indiana.edu/pmwiki/pdf/scheibehenne.options.2010.pdf); summary of the split — [Kellogg Insight](https://insight.kellogg.northwestern.edu/article/what-predicts-consumer-choice-overload)
- [guideline] Apple: "Consider offering alternate versions of results… a single result or multiple meaningfully different results"; choice gives a sense of control and bridges the gap between the model's interpretation and the user's intent — [Apple HIG Generative AI, 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [practitioner opinion] Text variations are usually offered in groups of 2, image generators usually 4 — [Shape of AI, Variants, undated](https://shapeof.ai/patterns/variants)
- [practitioner opinion] Plain regenerate loses the parts that worked; pair regenerate with seeing multiple variants; allow regenerating "a new variant or set of variants from the same place" — [Shape of AI, Regenerate](https://www.shapeof.ai/patterns/regenerate); [Shape of AI, Variations](https://www.shapeof.ai/patterns/variations) (both undated)
- [practitioner opinion] Partial regeneration ("inpainting" of selected text): user selects the wrong sentences, regenerates only those — [ElPassion, Generative UI patterns, 2026-08-16](https://www.elpassion.com/blog/generative-ui-patterns); SAP Fiori: put regenerate as close to the content as possible for single elements — [SAP Fiori Regenerate usage](https://www.sap.com/design-system/fiori-design-web/v1-145/ui-elements/regenerate/usage)
- [research] ABScribe (CHI 2024): storing variations adjacent in place (not overwriting) reduced workload; writers preferred non-linear revision across many fine-grained variations — [arXiv 2310.00117](https://arxiv.org/abs/2310.00117)
- [practitioner opinion] Fewer options reduce confusion; single output may be better for long/complex outputs; some tools let users choose 1 or 3 outputs — [UX Planet, undated](https://uxplanet.org/how-to-design-ai-interfaces-to-improve-user-choices-344d869e7473)

### Inferences
- [inference] Three LinkedIn-length posts are "complex" options by Chernev's moderators (long, multi-attribute), so overload risk is real. Mitigate: give each variant a short label of its angle ("Story", "Contrarian take", "How-to") and 2–3 aligned attributes (hook line, length, CTA) so users compare by attribute instead of rereading three full posts.
- [inference] Show hooks first (first 2 lines, which is what LinkedIn shows before "see more"), expandable to full text. Picking by hook is a smaller decision.
- [inference] Allow "regenerate this one" per variant and "use the hook from B with the body of A" only if cheap; otherwise pick-then-edit is enough for v1. Keep a "none of these — tell Kely what's off" path that feeds one sentence back.

### Gaps
- No study found that tests 2 vs 3 vs 4 AI text variants directly.
- The Iyengar & Lepper jam study (6 vs 24 options) is the classic origin but was not re-verified this session; its replication is contested (see Scheibehenne 2010).

## 5. Sources and trust for AI text

### Takeaway
Guidelines agree: disclose AI, state limits in plain language next to the action, put sources next to the specific claim, and make claims that need checking visually salient. Users rarely click citations, and citations raise confidence even when wrong, so the interface itself must surface what to verify.

### Cited Findings
- [guideline] Microsoft's 18 Human-AI guidelines (CHI 2019, validated with 49 practitioners), in four phases. Most relevant: G1 what it can do, G2 how well, G9 support efficient correction, G10 scope when in doubt, G11 make clear why the system did what it did, G15 encourage granular feedback, G8 efficient dismissal — [HAX Design Library](https://www.microsoft.com/en-us/haxtoolkit/library/); [Microsoft Research blog](https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction/)
- [guideline] NN/g: people rarely click citation links, yet citations raise confidence; make citations visually distinct, place each next to the claim it supports, deep-link to the passage, use descriptive labels instead of "Source"; avoid step-by-step "reasoning" displays that imply certainty; use neutral wording ("This answer is based on the following source") instead of first-person anthropomorphic explanations; disclaimers in plain language, paired with an action, near the input not in a footer — [NN/g, Megan Chan, "Explainable AI", 2025-12-12](https://www.nngroup.com/articles/explainable-ai/)
- [guideline] NN/g: fluent output triggers a halo effect and discourages checking; recommends flagging uncertainty per assertion, highlighting claims to verify, reducing citation-checking cost with previews, letting users select part of the output to question it, and keeping warnings persistent — [NN/g, Pavel Samsonov, "AI Chatbots Discourage Error Checking", 2025-05-16](https://www.nngroup.com/articles/ai-chatbots-discourage-error-checking/)
- [guideline] NN/g: hallucinations may not be eliminable with current LLMs; RAG helps but does not fully fix them — [NN/g, What Are AI Hallucinations?](https://www.nngroup.com/articles/ai-hallucinations/) (date not shown in excerpt)
- [guideline] Apple: clearly communicate that AI content may contain errors; "Avoid requesting factual information unless you're confident the model has access to verified and up-to-date information"; never imply AI content is human-authored — [Apple HIG Generative AI, 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [guideline] PAIR: users should not trust the system completely; plan trust calibration across the product; in high-stakes cases give reasons, not just outputs — [PAIR, Explainability + Trust](https://pair.withgoogle.com/chapter/explainability-trust/)

### Inferences
- [inference] Kely's key risk is invented facts about the user's own company (numbers, clients, claims). Mark every factual claim in a variant with where it came from: "from your site", "from your answer to Q2", or "not sourced — check" (highlighted). This is the NN/g "highlight claims to verify" pattern applied to a narrow, checkable source set.
- [inference] Put the source chip inline next to the sentence, tap to see the quoted snippet from the website or answer. Do not show a generic "AI can make mistakes" footer as the only safeguard.
- [inference] Avoid "Kely thought about…" first-person reasoning; use "Based on your answer about pricing".

### Gaps
- No quantified study found on how inline provenance chips change error-catching rates in AI writing tools specifically.
- The third-party claim "63% more likely to rely on AI that shows confidence" (attributed to NN/g 2024) could not be verified and is excluded.

## 6. Review and edit of generated visuals

### Takeaway
Guidelines favour editing in place (direct manipulation) over regenerate-only, scoped regeneration of a selected part, visible acknowledgement when an edit takes effect, and easy undo/revert. I found no specific evidence on carousel slide editors; recommendations here are mostly inference from general AI and correction guidance.

### Cited Findings
- [guideline] Apple: "Make it easy for people to refine or revert generated results, and acknowledge when their corrections take effect"; surface Edit, Undo, Retry, Adjust near generated content; give "a clear signal that their action had an effect" (added 2026-06-08) — [Apple HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [guideline] Apple: let people dismiss unwanted content and revert or retry transformations — [Apple HIG Generative AI, 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [guideline] Microsoft G9 "Support efficient correction": make it easy to edit, refine or recover when the AI is wrong — [HAX Design Library](https://www.microsoft.com/en-us/haxtoolkit/library/)
- [practitioner opinion] Inline actions: show the AI result as a suggestion layer, not an overwrite; require accept/reject/refine; confirm before overwriting text — [Shape of AI, Inline Action](https://www.shapeof.ai/patterns/inline-action); [Shape of AI, Inline Target](https://shapeof.ai/patterns/inline-target)
- [practitioner opinion] Partial regeneration of a selected part keeps what works — [ElPassion, 2026-08-16](https://www.elpassion.com/blog/generative-ui-patterns); [Shape of AI, Regenerate](https://www.shapeof.ai/patterns/regenerate)
- [guideline] NN/g on failures: completion summaries should state what happened, including steps skipped — [NN/g, 2021-09-05](https://www.nngroup.com/articles/designing-for-waits-and-interruptions/)

### Inferences
- [inference] Let users edit slide text directly on the rendered slide (or in a side field that re-renders that slide only), not by regenerating the whole carousel. Re-render a single slide in seconds; full re-render only on layout change.
- [inference] Per-slide actions: edit text, swap image, regenerate this slide; a lock on slides the user has approved so later regenerations don't touch them.
- [inference] Run automatic checks (text overflow, text too small, contrast, empty slide) silently; show a check only when it fails, attached to the specific slide, with a one-click fix ("Shorten to fit", "Move to next slide"). Show "All slides OK" as a single line, not a list of passes.
- [inference] Keep undo for every edit and a "back to original" per slide.

### Gaps
- No controlled study found on direct manipulation vs regenerate for AI-generated graphics or carousels.
- No source found on before/after comparison UX for AI image edits.

## 7. Mobile use

### Takeaway
Reading and short answers on a phone are realistic (comprehension on mobile is comparable for ordinary text and voice input is fast); heavy editing of long text and multi-slide layout is harder, and paged flows on phones showed more friction in survey research. I found no authoritative source on mobile patterns for comparing AI variants.

### Cited Findings
- [research] NN/g 2016: comprehension on phones was slightly higher than on computers for ordinary articles, but reading becomes harder and slower on mobile as content complexity rises — [NN/g, Mobile Content comprehension](https://www.nngroup.com/articles/mobile-content/)
- [guideline] Mobile copy must be more concise; reading through a "peephole" increases cognitive load; defer secondary content on mobile — [NN/g, Mobile Content](https://www.nngroup.com/articles/mobile-content/); [NN/g, Defer Secondary Content for Mobile](https://www.nngroup.com/articles/defer-secondary-content-for-mobile/)
- [research] Speech input 3x faster than phone keyboard for English (2016) — [Stanford News, 2016-08-24](https://news.stanford.edu/stories/2016/08/stanford-study-speech-recognition-faster-texting)
- [research/industry] Page-by-page questions on phones caused more technical difficulties and lower satisfaction than a single scrolling page — [SurveyMonkey, undated](https://surveymonkey.com/curiosity/pros-cons-of-scrolling-and-multiple-pages-in-surveys)

### Inferences
- [inference] Phone-realistic in Kely: paste URL, answer the three questions (voice-first), read and pick a variant, small text fixes, preview the carousel as a swipeable deck, export/share. Desktop-better: heavy rewriting and brand review with many fields.
- [inference] For three variants on a phone, show one variant card at a time with swipe or tabs labelled by angle ("Story · Contrarian · How-to") and a dot indicator; show hook first and expand on tap. Side-by-side is not viable at phone width.
- [inference] Design desktop-first for the editor but make every step completable on a phone; that matches the "some founders will use a phone" premise without building a mobile-specific editor.

### Gaps
- No NN/g or academic source found on comparison views (tabs vs swipe vs stacked) for AI variants on mobile.
- No study found on long-text composition or carousel editing on phones; claims about "what is realistic" are inference.
