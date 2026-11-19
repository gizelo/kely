# Techniques that make LLM-written marketing / social copy non-generic, on-brand and publishable (state as of November 2026)

Scope note: 14 search/fetch calls. Many figures below come from search-result snippets rather than full-text reads; where that is the case it is flagged. Dates are publication / arXiv submission dates. Vendor pages and marketing blogs are labelled as such and are not treated as measured evidence.

## H1 — Substance before text (interview agent, concrete detail per post, "could a competitor publish this?")

### Takeaway
There is strong indirect evidence that LLM output homogenises when the model generates content on its own, and that prompt/parameter tweaks do not fix that; there is essentially no published measurement that an interview step raises acceptance of social posts. The hypothesis is plausible and consistent with the evidence, but its specific product claims (3-4 questions, voice input) are unmeasured.

### Cited Findings
- Across three preregistered studies (2,200 college admissions essays), each additional human essay contributed more new ideas than each additional GPT-4 essay, and "parameter- or prompt-modifications" did not close the diversity gap (2025) — [Homogenizing effect of LLMs on creative diversity, ScienceDirect, 2025](https://www.sciencedirect.com/science/article/pii/S294988212500091X)
- A 2026 study of LLM revision of personal narratives ("Voice Under Revision") reports LLMs normalise personal narrative voice (title-level finding; full text not read) — [arXiv 2604.22142, Apr 2026](https://arxiv.org/pdf/2604.22142)
- LLMs show significantly lower uncertainty (i.e. more predictable choices) in creative writing than professional writers — [arXiv 2602.16162, Feb 2026](https://arxiv.org/pdf/2602.16162)
- Writers' taxonomy of LLM idiosyncrasies includes clichés and "unnecessary exposition" — i.e. filler that appears when content is thin — [Chakrabarty, Laban, Wu, "Can AI writing be salvaged?", CHI 2025 (arXiv Sep 2024)](https://arxiv.org/html/2409.14509v3)
- Shipping founder-ghostwriting tools converge on the same input pattern: raw founder material (voice notes, calls) + voice profile from past posts + human approval. PublishFlow drafts a week of posts from calls and notes the founder already has and never publishes without approval; GhostPost turns one voice note into 5 posts in different formats (story, insight, contrarian, listicle, question) and says it uses Claude; Datacose turns a 5-minute voice memo into a month of drafts. All claims are vendor marketing, undated pages, no independent quality data — [PublishFlow](https://publishflow.io/); [GhostPost](https://www.ghostpost.in/); [Datacose](https://www.datacose.com/ai-employee/linkedin-ghostwriter); [Bloomberry](https://www.bloomberry.ai/ai-ghostwriter-for-founders) (claims to capture "contrarian takes, specific observations")
- Engagement data indirectly supports "specifics + human input": an Originality.AI analysis (3,368 posts, 99 profiles, Jan–Nov 2025, as reported secondhand) found likely-AI posts drew ~45% less engagement, while AI-drafted-then-human-edited posts averaged slightly *higher* engagement than purely human posts — [SocialNexis summary](https://socialnexis.com/guides/ai-posts-engagement-decay-rate); [beginnersinai](https://www.beginnersinai.com/p/ai-wrote-half-of-linkedin-posts-in-2025-now-it-s-being-punished). Detector-based labels; not peer-reviewed.

### Inferences
- The homogenisation results imply that the main lever is input information, not prompt wording: if prompts cannot restore diversity, new facts from the founder are the remaining source of distinctiveness. This supports the "substance before text" core.
- The "could a competitor publish this?" test is an operationalisable binary check that fits Hamel Husain's pass/fail judge advice (see H4); it can be implemented as a judge criterion: "Does the post contain at least one detail (number, name, event, failure) that is only true of this company?"
- Market convergence of ghostwriting tools on voice-note input is a weak signal (survivorship of a pattern), not evidence of quality.
- Recipe (inference, not measured): question set keyed to post job — launch: what changed / for whom / one number; trust: a customer moment, what went wrong, what you did; hiring: what the person will actually do in week one, why someone would leave a good job for this; expertise: an opinion you hold that peers disagree with, plus the evidence. Ask 3-4, accept "skip", allow voice. Refuse to draft (or draft with visible placeholders) when no concrete detail exists.

### Gaps
- No found study measuring acceptance/publish rate of social posts with vs. without an elicitation interview.
- No data on optimal number of questions, or voice vs text elicitation quality for this use case.
- No independent evaluation of any interview-based ghostwriting product.

## H2 — Style from examples, not adjectives (10-20 best posts, derived brief, RAG over brand posts, edit-diff memory)

### Takeaway
Partly confirmed. Few-shot examples beat zero-shot and adjective descriptions, but gains plateau around 4-5 examples, and LLMs still fail to imitate implicit everyday style well, especially informal registers. Major vendors mostly extract a rules/adjective profile from samples rather than doing per-request retrieval; the strongest documented learning-from-edits method stores *inferred preference descriptions* retrieved by context similarity.

### Cited Findings
- Few-shot prompting clearly beats zero-shot for imitating everyday authors' implicit style, but outputs stay far from human style, especially in informal domains; more than 4-5 examples gave diminishing returns on most metrics. Evaluated with computational style-distance proxies, not human judges; English only — [Wang et al., "Catch Me If You Can? Not Yet", EMNLP 2025 Findings, arXiv Sep 2025](https://aclanthology.org/2025.findings-emnlp.532.pdf)
- A second 2025 study is more optimistic: few-shot reached near-perfect stylistic alignment by its metrics and prompting strategy mattered more than model size, but outputs remained substantially more predictable (lower perplexity) than human writing — [Jemama, arXiv 2509.24930, Sep 2025](https://arxiv.org/pdf/2509.24930). Conflicts with Wang et al. on magnitude; different metrics.
- Personalised generation work commonly uses RAG over a user's own writing samples — [Position paper, arXiv 2502.06560, Feb 2025](https://arxiv.org/pdf/2502.06560)
- Jasper (first-party help docs): Style Guide = admin-defined rules for formatting, terminology, capitalisation; auto-setup takes 1-3 source documents and runs "rules extraction" (replacement, abbreviation, case-sensitivity rules); Brand Voice is a separate layer describing tone, style, personality, on/off-limits words — [Jasper Style Guide help, undated](https://help.jasper.ai/hc/en-us/articles/25925092890011-Style-Guide); [Jasper Brand Voice help](https://help.jasper.ai/hc/en-us/articles/18618654325787-Jasper-Brand-Voice)
- Writer.com (third-party, competitor-authored review): auto-generates adjectives describing detected voice traits, then an editable profile; requires ≥300 words of samples, recommends 500+ — [Atom Writer review, undated, competitor](https://www.atomwriter.com/blog/writer-com-brand-voice-style-guide-review/). Competitor Noren claims Jasper's extraction is limited to tone and vocabulary — [Noren blog, competitor](https://usenoren.ai/blog/jasper-brand-voice-limitations). No first-party Writer, Copy.ai, Typeface or Taplio architecture docs were found.
- PRELUDE/CIPHER (Cornell + Microsoft Research): infers a natural-language description of the user's latent preference from each edit, stores it with the context, and at generation time retrieves inferred preferences from the k closest past contexts and aggregates them. Reported edit-distance reduction vs baselines: 31% on summarisation, 73% on email writing (one secondary snippet says 25% for email — check the paper). Evaluated with a GPT-4 simulated user, not real users — [Gao et al., NeurIPS 2024, arXiv Apr 2024](https://arxiv.org/abs/2404.15269)
- PROSE (2025) extends this: learns preference descriptions from user writing demonstrations, with an improved benchmark PLUME — [arXiv 2505.23815, May 2025](https://arxiv.org/pdf/2505.23815)
- Shipping LinkedIn tools (Postiv, ContentIn, Resonate, PublishFlow) all claim voice profiles built from the user's post history; unverified marketing — [Postiv](https://postiv.ai/linkedin-ghostwriter); [ContentIn](https://contentin.io/); [Resonate](https://www.getresonate.ai/)

### Inferences
- Collecting 10-20 posts is still worthwhile — not to put them all in the prompt, but as a pool: retrieve ~3-5 most similar by post job/topic per request (plateau at 4-5 per Wang et al.), and use the whole pool to derive the brief and banned-word list.
- Combine both: a short derived brief (positions, opinions, recurring phrases, banned words) plus a few raw examples. Vendor practice (Jasper/Writer) is brief-only; research shows raw examples beat zero-shot, so brief-only is likely weaker for voice.
- Content-copying risk: retrieved examples carry their own facts/hooks; instruct "match voice, not content" and run an n-gram overlap check against retrieved examples (inference; no paper measured this specifically for marketing copy).
- For edit memory, CIPHER's design (store a short inferred preference per edit, retrieve by context similarity, aggregate) is the best-evidenced pattern and naturally limits overfitting to one edit because preferences are aggregated across k neighbours.

### Gaps
- No human-rated study of brand-voice imitation specifically for marketing/social posts.
- No first-party documentation of Copy.ai, Typeface, Taplio internals.
- No direct comparison of fixed example set vs similarity retrieval for style (only that RAG is the common approach).
- PRELUDE/PROSE use simulated users; no real-user durability or overfitting data found.

## H3 — A pipeline, not one prompt (angles → rubric selection → draft → critique → rewrite; 2-3 variants)

### Takeaway
Partly confirmed, with an important twist: generate-many-then-rank works *when the ranker is good*, but off-the-shelf frontier LLM judges are near chance at writing-quality ranking, and same-model self-critique tends to make creative text more generic. Use diversity at the angle stage and a calibrated selector; keep the critique pass narrow (clichés, facts), not "make it better".

### Cited Findings
- On a 4,729-pair writing-quality benchmark, zero-shot frontier judges were at or below chance: GPT-4o 40.9%, o1 51.7%, DeepSeek-R1 46.0%; GPT-4o with 5 few-shot examples 54.3%. A general reward model (Skywork-8B, ~93% on RewardBench) got 60.5%; the Pangram AI detector 65.0%; trained writing-quality reward models (WQRM, ModernBERT) 74.3% — [Chakrabarty et al., "AI-Slop to AI-Polish?", arXiv 2504.07532, Apr 2025](https://arxiv.org/html/2504.07532v1) (full text read)
- Test-time compute in that paper: 20 candidate edits per draft, best chosen by WQRM; expert average rank (1 = best) Best Edit 1.58 vs Random Edit 2.09 vs First Draft 2.26; 9 professional writers preferred WQRM-selected outputs 66% overall, 72.2% when the reward gap > 1 point — same source
- Same-model Self-Refine reportedly gave modest gains on objective tasks but made open-ended creative output more generic; most gains come from the first refinement round. Secondary blog summary of Madaan et al. 2023, not verified against the paper — [vadim.blog](https://vadim.blog/the-research-on-llm-self-correction/)
- A 2025 Nature-family paper using self-reflection for academic responses flags homogenisation from the model's own biases and suggests a separate heterogeneous critic model — [npj AI, 2025](https://www.nature.com/articles/s44387-025-00045-3)
- "LLM Review" proposes blind peer review (critique decoupled from generation; independent revision) and reports reduced homogenisation in creative writing (ResearchGate listing; details unverified) — [ResearchGate](https://www.researchgate.net/publication/399754076_LLM_Review_Enhancing_Creative_Writing_via_Blind_Peer_Review_Feedback)
- LAMP pipeline detects and rewrites seven categories of AI artifacts (cliché, redundant exposition, purple prose…) using 25 few-shot examples from professional writers — [StoryScope citing LAMP](https://jenna-russell.github.io/assets/pdf/storyscope.pdf); 18 writers produced 8,035 fine-grained edits on 1,057 paragraphs — [Chakrabarty et al., CHI 2025](https://arxiv.org/html/2409.14509v3)
- Shipping tool GhostPost generates 5 differently-formatted posts per input (vendor claim) — [GhostPost](https://www.ghostpost.in/)

### Inferences
- "Generate 8-10 angles, pick 2-3 by LLM rubric" is only as good as the picker; with an uncalibrated frontier judge, selection is near random for writing quality. Showing the founder 2-3 variants with genuinely different angles turns the human into the ranker and doubles as preference data (pairwise labels) — this is the most defensible part of H3.
- Critique pass should be targeted span-level edits (LAMP-style: find cliché/exposition span → rewrite span) plus fact check against interview/source facts, not holistic "improve this post", which risks blandness.
- Prefer a different model (or at least a different prompt role with no access to "make it better") for critique; limit to one round.
- Cost: angles+draft+critique ≈ 3-5 LLM calls per post; with budget constraints, the interview step likely gives more quality per dollar than extra critique rounds (inference).

### Gaps
- No 2025-2026 study directly comparing a multi-step pipeline vs a single strong prompt with a current frontier model on marketing copy.
- No measured cost/latency trade-off for this use case.
- Original Self-Refine creative-task numbers not verified.

## H4 — Evals (golden set, LLM judge calibrated on founder ratings, publish-without-major-edits metric)

### Takeaway
Confirmed as a method, with strong caveats: uncalibrated LLM judges are unreliable for writing quality and biased toward AI-styled text, so the judge must be binary, criterion-specific and validated against the founder's labels with TPR/TNR. Edit distance / publish-without-edit rate is a reasonable product metric but needs a quality guardrail.

### Cited Findings
- Hamel Husain "Critique Shadowing": one principal domain expert gives pass/fail + detailed written critique; critiques become few-shot examples for the judge; iterate until judge converges on expert labels; avoid 1-5 scales. ~30 examples to discover failure modes (until no new ones appear); ~100 labelled examples per failure mode to validate; below ~60 the confidence intervals are too wide; 30-50 per label per dev/test split. Report true-positive and true-negative rate separately — raw agreement misleads (always-pass judge = 95% agreement at 5% error rate). Honeycomb example reached >90% agreement in three iterations. Re-run after model updates — [hamel.dev, Oct 29 2024, modified Sep 1 2026](https://hamel.dev/blog/posts/llm-judge/) (full text read)
- Frontier judges near chance on writing quality pairs (GPT-4o 40.9%, o1 51.7%); task-specific trained reward model 74.3% — [arXiv 2504.07532, Apr 2025](https://arxiv.org/html/2504.07532v1)
- LLM judges systematically prefer AI-generated stories' stylistic characteristics over human-authored unpredictability — [The Limits of Automatic Evaluation of Creativity in LLMs, arXiv 2608.23705, Aug 2026](https://www.alphaxiv.org/abs/2608.23705) (snippet only)
- Self-preference bias exists in post-trained judges; a competing explanation is familiarity bias toward low-perplexity text — [Measuring Self-Preference in LLM Judgments, EMNLP 2025](https://aclanthology.org/2025.emnlp-main.86.pdf). A 2026 paper finds apparent self-preference disappears once quality and judge severity are controlled, but self/other labels alone shift scores bidirectionally — [arXiv 2608.18091, Aug 2026](https://arxiv.org/html/2608.18091v1) (snippets)
- Comparative-judgment study on children's stories: position swap changed 23% of decisions; LLM reversed 75% of decisions under bogus expert claims — reported in search snippet (source among [arXiv 2606.19544](https://arxiv.org/pdf/2606.19544) / [nomoremarking](https://substack.nomoremarking.com/p/superintelligent-judges)); attribution not verified
- "Revision Distance" (edits an LLM-simulated user would make to reach a target) aligned with human judgments in 76% of instances — [ACL Findings 2024](https://aclanthology.org/2024.findings-acl.126.pdf)
- In a scientific-writing study, editing effort was measured as character-level Levenshtein distance between AI draft and edited text — [arXiv 2511.12529, Nov 2025](https://arxiv.org/pdf/2511.12529)
- Keep-rate / edit distance can reward rubber-stamping; pair with a quality or brand-adherence check (practitioner guide, opinion) — [llmcms guide](https://www.llmcms.org/guides/top-5-metrics-to-measure-ai-s-real-impact-on-content-production-and-quality)

### Inferences
- Judge design for Kely: several binary criteria, each its own judge call — "contains a company-specific concrete detail", "no banned/cliché phrase", "every factual claim traceable to interview/source", "matches brand brief positions" — rather than one 1-10 "quality" score. Holistic quality preference should come from the founder's pairwise choices among variants.
- Use pairwise with position swapping for any comparative judging (23% position flips observed in one study); use a judge from a different model family than the generator where possible.
- Golden set size: start ~30 posts to find failure modes; budget ~60-100 labels per criterion before trusting a judge number.
- Product metric: share of drafts published with normalised edit distance below a threshold (e.g. <20% characters changed) *and* not regenerated, tracked alongside a rejection rate; absolute thresholds are a product choice, no published benchmark.

### Gaps
- No published telemetry from shipping writing products on publish-without-edit rate or acceptance benchmarks.
- No evidence on how many founder ratings are needed specifically for a single-brand creative judge (Hamel's numbers are general).

## H5 — Anti-slop (explicit detection and removal of AI-sounding patterns)

### Takeaway
Confirmed that slop patterns are real, measurable and reader-penalised; partly confirmed on method: naive phrase/token banning degrades coherence and does not scale, while backtracking samplers, span-level rewriting with writer examples, or fine-tuning work better. For an API-only product, post-hoc span detection + rewrite is the practical option.

### Cited Findings
- Some slop patterns appear >1,000x more often in LLM output than in human text; Antislop Sampler (backtracks to the pattern start, lowers probability, resamples) suppresses 8,000+ patterns while maintaining quality, whereas plain token banning becomes unusable at ~2,000; strict bans can break coherence when no alternatives exist; FTPO fine-tuning achieves ~90% slop suppression with minimal quality loss, beating DPO and token banning — [Paech et al., "Antislop", arXiv 2510.15061, Oct 2025](https://arxiv.org/abs/2510.15061) (abstract/snippets)
- Writers agreed on a 7-category taxonomy of undesirable LLM idiosyncrasies (clichés, unnecessary exposition, purple prose, etc.); edits applied one at a time raised writing-quality score ~0.2 per edit — [CHI 2025](https://arxiv.org/html/2409.14509v3); [arXiv 2504.07532](https://arxiv.org/html/2504.07532v1)
- An AI-text detector (Pangram) ranked writing quality better (65%) than frontier LLM judges (≤52%) — i.e. "sounds like AI" correlates with expert-judged worse writing — [arXiv 2504.07532](https://arxiv.org/html/2504.07532v1)
- Vendor analysis claims four stock AI phrasings (e.g. "it's not X, it's Y") cost English LinkedIn posts 3-7% reach (2025-2026; vendor blog, not peer-reviewed) — [MagicPost](https://magicpost.in/blog/ai-posts-less-engagement-linkedin)

### Inferences
- Banning phrases in the prompt is cheap but shifts the model to neighbouring tells (consistent with Antislop's coherence finding); a post-generation detector (regex list + LLM span classifier using the 7 LAMP categories) followed by span rewrite is more robust.
- Maintain the banned list per brand (from the brand brief) plus a global list; refresh it by mining frequent n-grams in Kely's own outputs vs the brand's human posts (Antislop's profiling idea, applied offline).
- logit_bias is limited on hosted frontier APIs; treat sampler-level methods as unavailable unless self-hosting (inference).

### Gaps
- No direct study found showing banned-phrase prompts create *new* tells in frontier API models; the evidence is indirect (coherence loss, token-ban limits).
- No canonical, maintained catalogue of 2026 frontier-model tells for LinkedIn copy from a neutral source.

## Learning from edits (cross-cutting H2/H4)

### Takeaway
Storing inferred natural-language preferences per edit and retrieving by context similarity (CIPHER) is the best-evidenced approach, with large edit-distance reductions in simulated-user tests; real-user evidence is missing.

### Cited Findings
- CIPHER: 31% (summaries) and 73% (emails) edit-cost reduction vs baselines with GPT-4 simulated users — [NeurIPS 2024](https://arxiv.org/abs/2404.15269)
- PROSE/PLUME (2025) improves preference inference from writing demonstrations — [arXiv 2505.23815](https://arxiv.org/pdf/2505.23815)
- 8,035 writer edits were enough to train a writing-quality reward model outperforming frontier judges — [arXiv 2504.07532](https://arxiv.org/html/2504.07532v1)

### Inferences
- Recipe: for each published post, diff draft vs published → LLM writes 1-3 short preference statements ("cuts opening rhetorical questions", "uses '%' not 'percent'") → store with post job/topic embedding → at generation retrieve k nearest, aggregate, and only promote a statement into the permanent brief after it recurs in ≥2-3 independent edits (guards against one-edit overfitting). Also store the published post as a new retrievable example.

### Gaps
- No real-user longitudinal results; no measured threshold for promotion.

## Do LinkedIn / Instagram or readers punish AI-sounding content?

### Takeaway
Readers: yes, measurable trust penalty in social contexts (peer-reviewed survey). Platforms: engagement data suggests unedited AI posts underperform, but evidence is detector-based and mostly from vendors; no verified LinkedIn policy of algorithmic AI penalties was found. No Instagram data found.

### Cited Findings
- Pre-registered survey (N=547): AI-mediated communication perceived as less trustworthy, authentic and useful than human; in social media, any AI use, even assistance, incurred a significant trust penalty; "disclosure paradox" (people demand disclosure and penalise it) — [Sahebi, Formosa, Bankins, 2025/2026; venue details conflict between listings](https://www.sciencedirect.com/science/article/pii/S2949882126000551)
- A review found no consistent trust penalty across 10 studies isolating disclosure itself — [NN/g, PACED framework](https://www.nngroup.com/articles/disclose-ai-paced/)
- Originality.AI (Jan–Nov 2025, 3,368 posts): likely-AI posts ~45% less engagement; AI-assisted human-edited posts slightly higher than pure human (secondhand) — [SocialNexis](https://socialnexis.com/guides/ai-posts-engagement-decay-rate)
- Claims of a LinkedIn "Authenticity Update" (March 2026) using NLP classifiers to deprioritise AI posts appear only on blogs and are unverified; one FAQ says LinkedIn's official position is it does not penalise AI content as a category — [beginnersinai](https://www.beginnersinai.com/p/ai-wrote-half-of-linkedin-posts-in-2025-now-it-s-being-punished); [Syxo](https://www.syxoai.com/blog/why-ai-linkedin-posts-get-buried)

### Inferences
- The practical penalty is on generic, unedited text, not AI involvement per se — which aligns with H1 and H5 rather than suggesting hiding AI use.

### Gaps
- No first-party LinkedIn or Meta statement verified; no Instagram-specific data.

## Overall assessment per hypothesis

- **H1 Substance before text — Partly confirmed (plausible, under-measured).** Strong evidence that prompts alone cannot de-homogenise output, and market convergence on founder raw input; no direct acceptance study of interviews. Change: make the concrete-detail requirement a hard binary gate and judge criterion; measure the interview's effect yourself with an A/B on publish rate.
- **H2 Style from examples — Partly confirmed.** Examples > adjectives, but plateau at ~4-5 in-prompt; LLMs still miss implicit informal style. Change: collect 10-20 as a retrieval pool, inject 3-5 nearest; derive brief + banned words; use CIPHER-style preference memory with a recurrence threshold.
- **H3 Pipeline — Partly confirmed / partly contradicted.** Generate-then-rank helps only with a calibrated or trained ranker; frontier LLM judges are near chance on writing quality; same-model holistic self-critique risks blandness. Change: diversify angles, let the founder pick among 2-3 variants, keep critique narrow (span-level clichés + fact check), one round, ideally a different model.
- **H4 Evals — Confirmed as method, with redesign.** Use binary per-criterion judges validated by TPR/TNR on 60-100 founder labels each; pairwise with position swap; don't trust a holistic LLM quality score; product metric = publish with low normalised edit distance, guarded by rejection/regeneration rate.
- **H5 Anti-slop — Confirmed, method refined.** Patterns are real and costly; naive banning degrades coherence. Change: detector (regex + LLM span classifier over the 7-category taxonomy) → span rewrite, plus periodic mining of Kely-specific tells.
