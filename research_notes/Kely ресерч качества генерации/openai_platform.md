# Building Kely's post generator on the OpenAI platform (state as of 18 November 2026)

Source dating: I fetched every page on 2026-11-18. None of the developers.openai.com doc pages shows a publication or last-updated date, so each one is dated by its retrieval date. The changelog entries carry their own event dates, and I quote those where relevant. platform.openai.com/docs/* now 301-redirects to developers.openai.com/api/docs/*. I made no API calls, created no accounts and spent no money.

Main source URLs (all retrieved 2026-11-18):
- Pricing: https://developers.openai.com/api/docs/pricing
- Models: https://developers.openai.com/api/docs/models
- Deprecations: https://developers.openai.com/api/docs/deprecations
- Changelog: https://developers.openai.com/api/docs/changelog
- Model pages: https://developers.openai.com/api/docs/models/gpt-6-luna, /gpt-6.1-terra, /gpt-5.6-luna, /gpt-image-2.6-flare
- Guides: /guides/latest-model, /guides/image-generation, /guides/prompt-caching, /guides/structured-outputs, /guides/migrate-to-responses, /guides/flex-processing, /guides/batch, /guides/evals, /guides/graders, /guides/tools-file-search, /guides/speech-to-text, /guides/rate-limits (all under https://developers.openai.com/api/docs)
- Agents SDK JS: https://openai.github.io/openai-agents-js/ (secondary for this purpose: the fetch returned mostly navigation)

## 1. Current text and reasoning models, prices, and which to use per step

### Takeaway
The current families are GPT-6.2 (Astra and Sol, launched 17 Nov 2026), GPT-6.1 (Sol, and Terra launched 26 Oct 2026) and GPT-6 (Luna and others). gpt-5.6-luna is still listed and not deprecated, but gpt-6-luna does the same job at half the price with a newer knowledge cutoff, so it should replace 5.6-luna for cheap steps. For creative writing, OpenAI's own docs describe gpt-6.1-terra ($1 in / $5 out) as built for "natural writing". It is the obvious candidate to evaluate for drafting, with gpt-6.2-sol as the step up.

### Cited Findings
- Flagship lineup on the models page: GPT-6.2 Astra (most capable; the page says "If you're not sure where to start, use GPT-6.2 Astra"), GPT-6.2 Sol ("everyday work… balancing intelligence and cost"), GPT-6.1 Terra ("fast, efficient model for visual reasoning, precise computer use, and natural writing") and GPT-6 Luna ("most efficient model, for focused, high-volume tasks"). All four have a 1.05M context window and 128K max output — [Models](https://developers.openai.com/api/docs/models)
- Standard prices per 1M tokens (input / cached input / output; prompts over 272K cost more): gpt-6.2-astra $8 / $0.40 / $40; gpt-6.2-sol $2 / $0.10 / $10; gpt-6.1-sol $2 / $0.10 / $10; gpt-6.1-terra $1 / $0.05 / $5; gpt-6-luna $0.10 / $0.01 / $0.50; gpt-6-sol $2 / $0.20 / $10; gpt-6-astra $10 / $1 / $50; gpt-5.6-sol $4 / $0.40 / $20; gpt-5.6-terra $2 / $0.20 / $12; gpt-5.6-luna $0.20 / $0.02 / $1.20; gpt-5.5 $5 / $0.50 / $30; gpt-5.4 $2.50 / $0.25 / $15; gpt-5.4-mini $0.75 / $0.075 / $4.50; gpt-5.4-nano $0.20 / $0.02 / $1.25; gpt-4.1 $2 / $0.50 / $8; gpt-4o-mini $0.15 / $0.075 / $0.60 — [Pricing](https://developers.openai.com/api/docs/pricing)
- Long context (>272K input): 2× input and cache rates and 1.5× output for the whole request, e.g. gpt-6-luna goes to $0.20 / $0.02 / $0.75 — [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna); [Pricing](https://developers.openai.com/api/docs/pricing)
- Cache-write prices now exist for GPT-5.6 and later, at 30-minute / 12-hour TTL: gpt-6.2-sol $2.50 / $5; gpt-6.1-terra $1.25 / $2.50; gpt-6-luna $0.125 / $0.25; gpt-5.6-luna $0.25 / $0.50 — [Pricing](https://developers.openai.com/api/docs/pricing)
- gpt-6.1-terra: 1,050,000 context (922K max input), 128K output, knowledge cutoff 1 Jun 2026, reasoning effort none / low / medium (default) / high / xhigh / max. Text and image in, text out. Responses, Chat Completions and Batch. Structured outputs, function calling, web and file search, image generation tool, prompt caching. Fine-tuning not supported. Its model page describes it as "clear writing" — [gpt-6.1-terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)
- gpt-6-luna: knowledge cutoff 18 May 2026, reasoning effort none through max, Batch and Flex at 50% of standard, Fast mode at 2× — [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna)
- gpt-5.6-luna: "optimized for cost-sensitive workloads" (roughly the old nano tier), knowledge cutoff 16 Feb 2026, effort none through max. The page shows no deprecated or legacy status and no successor — [gpt-5.6-luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna)
- Launch dates: GPT-5.6 Sol, Terra and Luna on 9 Jul 2026 (Luna and Terra price cuts on 30 Jul); GPT-6 Astra on 3 Sep (no `none` effort, no temperature, top_p or logprobs, and tool calling needs Responses); GPT-6 Sol and Luna on 22 Sep; GPT-6.1 Sol on 29 Sep; GPT-6.1 Terra on 26 Oct; GPT-6.2 Astra and Sol on 17 Nov 2026 — [Changelog](https://developers.openai.com/api/docs/changelog)
- Deprecations relevant to the defaults: gpt-5, gpt-5-mini, gpt-5-nano and gpt-5-pro shut down on 11 Dec 2026 (replacements gpt-6.1-sol, gpt-6.1-terra and gpt-6-luna). gpt-5.1, gpt-5.3-codex and gpt-5.4-nano shut down on 1 Apr 2027. No GPT-5.6 model is on the deprecation list — [Deprecations](https://developers.openai.com/api/docs/deprecations)
- Reasoning-effort guidance from the latest-model guide: start new integrations at `medium`, and "If you currently use `none` or `minimal`, switch to `low`". Omit temperature, top_p and top_logprobs on Responses. Put stable instructions in a leading `developer` message so they can be cached. The guide recommends Astra for "the most demanding tasks" and Sol for "complex work at lower cost". It makes no recommendation for creative writing or for cheap classification — [Latest model guide](https://developers.openai.com/api/docs/guides/latest-model)

### Inferences
- Cheap steps (interview follow-ups, ranking against a rubric, extraction, cliché flagging): use gpt-6-luna at effort none or low. It costs half of gpt-5.6-luna on both input and output and has a newer cutoff. Kely's current single-model setup can switch by changing the model ID, since Luna still supports `none`.
- Creative steps (angles, drafts, rewrite): gpt-6.1-terra is the only model whose official description mentions writing, and it costs half of gpt-6.2-sol. Kely should A/B it against gpt-6.2-sol on its own rubric, not on the marketing line. gpt-6.2-astra costs 4× Sol and is probably only worth it if evals show a clear gain.
- gpt-5.6-luna is a sensible default only in the sense that it still works. Nothing shows it deprecated yet, but the older GPT-5 family is being retired quickly (6-month notices), so moving to GPT-6 now avoids an early-2027 migration.

### Gaps
- No official page ranks the models on creative-writing quality. The writing-quality choice has to come from Kely's own evals.
- No release dates appear on the model pages. Launch dates come from the changelog only.
- I did not fetch the gpt-6.2-sol and gpt-6.2-astra model pages. Their max-effort settings come only from the models overview ("Astra supports up to xhigh and max; Terra and Luna also offer none"). Whether gpt-6.2-sol supports `none` is unverified.

## 2. Image models: current, deprecated, prices, capabilities

### Takeaway
Confirmed: gpt-image-1.5 (including the `gpt-image-1.5-2025-12-16` snapshot) and gpt-image-1-mini shut down on 1 Dec 2026, announced 2 Jun 2026. The official replacement is gpt-image-2.6-sunburst or gpt-image-2.6-flare, released 4 Nov 2026. The project note's "GPT-Image-2.5 Flare" is still a current model, but the deprecation page points to the newer 2.6 line. Images on the 2.x models are billed per token: $30 per 1M image output tokens, $8 per 1M image input tokens and $5 per 1M text input tokens. OpenAI publishes per-image tables only for older models, so per-image costs for 2.5 and 2.6 must come from the calculator or be estimated.

### Cited Findings
- Deprecations: `gpt-image-1-mini` and `gpt-image-1.5` / `gpt-image-1.5-2025-12-16` were announced on 2 Jun 2026 with shutdown on 1 Dec 2026, and the replacement is `gpt-image-2.6-sunburst` or `gpt-image-2.6-flare`. `gpt-image-1` was announced on 22 Apr 2026 and shut down on 23 Oct 2026 (replacement 2.5 Sunburst or Flare). `dall-e-2` and `dall-e-3` shut down on 12 May 2026 — [Deprecations](https://developers.openai.com/api/docs/deprecations)
- Releases: GPT-Image-2.5 Sunburst and Flare on 8 Sep 2026; GPT-Image-2.6 Sunburst and Flare on 4 Nov 2026, "with markup-guided editing" — [Changelog](https://developers.openai.com/api/docs/changelog)
- Positioning: 2.6 Sunburst is for "detailed visual work" and 2.6 Flare for "fast iteration". In the 2.5 line, Sunburst is for "workflows where editing precision matters most" and Flare for "fast, high-quality everyday generation" — [Models](https://developers.openai.com/api/docs/models); [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- Token prices (standard, image in / cached / out; text in / cached): gpt-image-2.6-sunburst, 2.6-flare, 2.5-sunburst, 2.5-flare and gpt-image-2 all cost $8 / $2 / $30 and $5 / $1.25. Batch is half: $4 / $1 / $15 and $2.50 / $0.625. gpt-image-1.5 costs $8 / $2 / $32 and gpt-image-1-mini $2.50 / $0.25 / $8. Cached image input for GPT Image 2 and 2.5 "applies only to images generated through the Responses API" — [Pricing](https://developers.openai.com/api/docs/pricing)
- Per-image output costs are published only as "historical" tables. GPT-Image-2 at 1024×1024 / 1024×1536 / 1536×1024: low $0.006 / $0.005 / $0.005; medium $0.053 / $0.041 / $0.041; high $0.211 / $0.165 / $0.165. GPT Image 1.5: low $0.009 / $0.013 / $0.013; medium $0.034 / $0.05 / $0.05; high $0.133 / $0.2 / $0.2. GPT Image 1 mini: low $0.005 / $0.006; medium $0.011 / $0.015; high $0.036 / $0.052. Per-image costs for 2.5 and 2.6 come from an interactive calculator, not a table — [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- Sizes for 2.5 and 2.6: recommended 1024×1024, 1536×1024 and 1024×1536. Custom sizes need edges that are multiples of 16, an aspect ratio between 1:3 and 3:1, a maximum edge of 3840 px, and 655,360 to 8,294,400 total pixels. Above 2560×1440 is experimental on 2.5. Quality options on 2.5 and 2.6 are low / medium / high / xhigh / max / auto (default auto). gpt-image-2 offers low / medium / high / auto — [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- 2.6-only features: `complexity` low / medium / high (default high; no extra fee; higher "can increase latency and introduce unwanted changes" but helps with dense text and layouts), markup-guided edits (a transparent PNG annotation layer, not combinable with a mask), SVG output (generations only, n=1) and animated GIF output (2–16 frames) — [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- Reference and input images: edits take several images (the gift-basket example uses four), and the extra images serve as references. No maximum count is stated. Masks apply to the first image and are prompt-guided, so the model "may not follow its exact shape with complete precision". On gpt-image-2 and later, `input_fidelity` is omitted because inputs are always processed at high fidelity, which raises input-token cost for edits with references — [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- Transparent backgrounds: `background: "transparent"` with png or webp output. The guide does not list transparency support per model — [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- Documented limitations: complex prompts can take up to 2 minutes; "text rendering is much improved but can still struggle with precise placement and clarity"; recurring characters or brand elements "may occasionally fail" to stay consistent across generations; layout-sensitive compositions are hard to control — [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- Endpoints: the gpt-image-2.6-flare model page lists `/v1/images/generations` and `/v1/images/edits` as supported and marks `/v1/responses` as not supported. The image guide describes a Responses `image_generation` tool with multi-turn editing, File ID inputs and an `action` parameter (auto / generate / edit) — [gpt-image-2.6-flare](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare); [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation). These two pages appear to conflict on whether 2.6 is available through the Responses tool.
- Batch supports `/v1/images/generations` and `/v1/images/edits` at 50% off — [Batch guide](https://developers.openai.com/api/docs/guides/batch)
- Organization verification may be required to use GPT Image models — [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)

### Inferences
- Kely's current call (gpt-image-1.5 via `/v1/images/generations`) stops working on 1 Dec 2026, 13 days after this research. The smallest code change is to swap the model ID to `gpt-image-2.6-flare` (or `-sunburst`) on the same endpoint. Drop `input_fidelity` if it is sent.
- Rough per-image estimate for 2.6: it uses the same $30/M output rate as gpt-image-2, so if token counts per image are similar, expect about $0.005–0.006 at low, $0.04–0.05 at medium and $0.17–0.21 at high for 1K-class sizes. The xhigh and max quality levels and the complexity setting will add to that by an unknown amount. Verify with the calculator or by reading `usage` from a single budget-guarded call.
- For a carousel series that needs consistent style, pass a previous cover as a reference image in `/v1/images/edits`. OpenAI itself warns that consistency can fail, so Kely should keep its own deterministic brand layer (fonts, colours, layout) outside the model and render the headline text itself rather than relying on in-image text.
- What OpenAI's image models lack, based only on OpenAI's own documented limitations: precise text placement, guaranteed character and brand consistency across images, and fine layout control, plus latency of up to 2 minutes. I did not verify how competitors compare. No claim about other providers is made here.

### Gaps
- No official per-image price for gpt-image-2.5 or 2.6 at any size or quality. The calculator is interactive and its values are not in the page text.
- Transparent-background support per model (especially 2.6 and its SVG mode) is not stated.
- Whether 2.6 works through the Responses `image_generation` tool is contradictory between the model page and the guide.
- Image rate limits (images per minute) per tier are not published. They are visible only in the org's limits page.

## 3. Responses API vs Chat Completions; structured outputs; built-in tools

### Takeaway
Responses is the recommended API for new work. Chat Completions "remains supported" and is not deprecated, but it cannot do tool calling with reasoning effort other than `none` (from GPT-5.4 on), and GPT-6 Astra requires Responses for tools. Structured outputs with strict JSON schema work on both APIs. Kely's current Responses + strict schema + `store:false` setup is aligned with the docs. The one extra requirement is to replay encrypted reasoning items if multi-turn reasoning context is ever needed.

### Cited Findings
- "While Chat Completions remains supported, Responses is recommended for all new projects." The docs cite a 3% SWE-bench gain, "40% to 80% better cache utilization" in internal tests, built-in tools, and multi-tool calls in one request. Starting with GPT-5.4, Chat Completions does not support tool calling with `reasoning_effort` other than `none` — [Migrate to Responses](https://developers.openai.com/api/docs/guides/migrate-to-responses)
- `store:false`: preserve and replay returned reasoning items, which include `encrypted_content` by default. ZDR organizations have `store:false` enforced automatically. Even with `previous_response_id`, all previous input tokens are billed again as input — [Migrate to Responses](https://developers.openai.com/api/docs/guides/migrate-to-responses)
- GPT-6 Astra: tool calling requires the Responses API, with no `none` effort, temperature, top_p or logprobs — [Changelog, 3 Sep 2026](https://developers.openai.com/api/docs/changelog)
- Structured outputs: examples use `responses.parse` / `responses.create` with `additionalProperties: false` and every property listed in `required`. The first request with a new schema has extra latency, and later requests with the same schema do not. Refusals arrive in a `refusal` field and may not match the schema. Check for incomplete output when `max_output_tokens` is hit — [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs)
- Every GPT-6 and 5.6 model page fetched lists structured outputs, function calling, web search, file search and the image generation tool among supported features — [gpt-6.1-terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra); [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna)
- Built-in tool prices: web search $10 per 1k calls plus search content tokens at model rates; web search preview for non-reasoning models $25 per 1k calls; file search $2.50 per 1k calls (Responses only) plus storage at $0.10/GB per day with 1 GB free; Hosted Shell / Code Interpreter from $0.03 per 20-minute session at 1 GB. The pricing page lists no separate fee for the image generation tool, and tool tokens are billed at model rates — [Pricing](https://developers.openai.com/api/docs/pricing)
- Moderation scores were added to Responses and Chat Completions on 4 Jun 2026. `omni-moderation-latest` is free — [Changelog](https://developers.openai.com/api/docs/changelog); [Pricing](https://developers.openai.com/api/docs/pricing)

### Inferences
- For the fact-check step, the web search tool costs about $0.01 per call plus content tokens. One or two calls per post adds roughly $0.01–0.03. Checking against founder-supplied sources passed in the prompt costs nothing extra and is more controllable.
- Raw fetch to `/v1/responses` remains a valid choice. Nothing in the docs requires the SDK.

### Gaps
- I did not read the numeric strict-schema limits (maximum properties, nesting depth, enum size). They sit in the part of the structured-outputs page past 100K characters, which I did not fetch.

## 4. Prompt caching, Batch, Flex, Fast and background tiers

### Takeaway
Caching is automatic. On GPT-5.6 and later it also has explicit breakpoints, a 1,024-token minimum, and cached reads at 0.1× input (0.05× on GPT-6.2 Astra/Sol and GPT-6.1 Sol/Terra). Cache writes are now billed at 1.25× (30-minute TTL) or 2.5× (12-hour TTL). Batch and Flex are both 50% off, Fast (formerly Priority) is 2×, and new background windows are 30–40% off.

### Cited Findings
- Caching is "enabled by default for supported OpenAI models". It matches on the prefix up to a breakpoint. On GPT-5.6 and later, implicit mode sets a breakpoint at the end of the latest eligible message, and explicit `prompt_cache_breakpoint` allows up to 4 writes per request. The minimum is 1,024 visible input tokens. TTL is set with `prompt_cache_options.ttl` to "30m" (default) or "12h" (Responses only; added 20 Oct 2026). Reads cost 0.1× input, or 0.05× on 6.2 Astra / 6.2 Sol / 6.1 Sol / 6.1 Terra. Writes cost 1.25× (30 min) or 2.5× (12 h) as total rates. `prompt_cache_key` is optional on 5.6 and later and is used for per-customer cache accounting. Cached tokens still count toward TPM. Caching is compatible with ZDR — [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching); [Changelog](https://developers.openai.com/api/docs/changelog)
- Structuring advice: put stable instructions and reference material first and dynamic content last; append messages rather than rewriting earlier turns; keep tool definitions stable (use `tool_choice:"none"` or `allowed_tools` rather than removing tools); add an explicit breakpoint after the static content — [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- Batch: 50% off, `24h` window only, up to 50,000 requests and 200 MB per file. Supports /v1/responses, chat completions, embeddings, moderations, images generations and edits. Batch does not count against per-minute limits but shares a queued-token limit with background 2h and 8h requests. Expired batches still charge for completed requests — [Batch guide](https://developers.openai.com/api/docs/guides/batch)
- Flex (beta): `service_tier: "flex"`, billed at Batch rates, slower, and can return `429 Resource Unavailable`, which is not charged. Fall back by retrying with backoff or with `service_tier: "auto"`. The default SDK timeout is 10 minutes — [Flex processing](https://developers.openai.com/api/docs/guides/flex-processing)
- Fast mode replaced Priority Processing on 30 Jul 2026 at 2× standard (e.g. gpt-6-luna $0.20 / $1.00). Ultrafast exists for 6.x Sol and Astra at 3× through 28 Feb 2027 and 6× from 1 Mar 2027 for 6.2 models. Background requests on gpt-6.2-astra, gpt-6.2-sol, gpt-6.1-terra and gpt-6-luna are 30% below standard with a 2-hour window and 40% below with an 8-hour window (public beta since 17 Nov 2026) — [Pricing](https://developers.openai.com/api/docs/pricing); [Changelog](https://developers.openai.com/api/docs/changelog)

### Inferences
- Kely should put the system rubric, brand-voice examples (the 10–20 posts, about 3–6K tokens) and the founder's interview summary at the very start of each Responses request and set an explicit breakpoint after them. All calls for one post then reuse that prefix within 30 minutes. A cache write costs 1.25× on the first call, so caching pays off from the second reuse onward.
- Interactive generation should stay on Standard. Evals and regression runs over a fixed set of interviews fit Batch or Flex (50% off). Flex is simpler because it is synchronous with the same request shape.

### Gaps
- The caching guide does not say explicitly whether `store:false` affects cache hits. ZDR compatibility suggests it does not, but this is unverified.

## 5. OpenAI Evals, graders, datasets, prompt optimizer

### Takeaway
Do not build on the OpenAI Evals platform. It was deprecated on 3 Jun 2026, became read-only on 31 Oct 2026 and shuts down on 30 Nov 2026, with "Migrate to Promptfoo" as OpenAI's stated replacement. Graders for eval workflows are part of that deprecation. For Kely, the practical path is a home-grown LLM-as-judge: a Responses call with a strict-schema rubric output, run on a fixed case set through Flex or Batch.

### Cited Findings
- Deprecation entry for the Evals dashboard, API and graders for eval workflows (status: read-only): notice 3 Jun 2026, shutdown 30 Nov 2026, replacement "Migrate to Promptfoo". `/v1/prompts` and reusable prompt objects also shut down on 30 Nov 2026 ("Move prompt content into your application code."), as does Agent Builder (replacement: "Agents SDK or ChatGPT Workspace Agents") — [Deprecations](https://developers.openai.com/api/docs/deprecations)
- The evals guide says existing evals "become read-only for existing users on October 31, 2026, and shut down on November 30, 2026", and suggests Datasets for new users. It documents evals, eval runs, JSONL data sources with `purpose: "evals"`, string_check graders and webhooks — [Evals guide](https://developers.openai.com/api/docs/guides/evals)
- The graders guide documents string_check, text_similarity (fuzzy, BLEU, ROUGE, cosine), score_model (rubric prompt, `range`, `pass_threshold`; output `result` plus `steps`) and python graders, and says OpenAI "is deprecating graders in the evals and fine-tuning workflows". Supported score_model graders are only older models (gpt-4o, 4.1, o1, o3, o3-mini, o4-mini). Standalone alpha endpoints exist at `/v1/fine_tuning/alpha/graders/validate` and `/run`. Rubric advice: write detailed, step-by-step grader prompts with examples, and confirm that the grader ranks answers of known quality correctly — [Graders guide](https://developers.openai.com/api/docs/guides/graders)

### Inferences
- The rubric-grading method in the graders guide still applies to a self-built judge: a score range, a reasoning field before the score, and calibration on known-good and known-bad posts. Implement it as a strict-JSON Responses call (for example gpt-6.2-sol or gpt-6.1-terra as the judge, scoring cliché use, specificity, voice match and factual support), run through Flex at 50% off.
- The judge should be a different, or at least stronger, model than the writer, to reduce self-preference. This is general practice, not an OpenAI statement.

### Gaps
- I could not verify what "Datasets" is or its status, nor whether a prompt optimizer still exists. The pages I fetched mention neither in detail.
- No cost statement for evals exists, and it no longer matters for new work.

## 6. Agents SDK (TypeScript) vs plain sequential Responses calls

### Takeaway
The TypeScript Agents SDK (`@openai/agents`) is active and is OpenAI's named successor to Agent Builder. It offers agents, handoffs, guardrails, tools, sessions and tracing. For Kely's fixed, deterministic pipeline, plain sequential Responses calls (which Kely already makes) are simpler and keep the budget service and fixture providers in control. I could verify little SDK detail.

### Cited Findings
- The SDK site lists `Agent`, `Handoff` / `handoff`, `defineOutputGuardrail` / `defineToolInputGuardrail` / `defineToolOutputGuardrail`, `tool`, hosted tools (`webSearchTool`, `fileSearchTool`), sessions (`MemorySession`, `OpenAIConversationsSession`), tracing (`Trace`, `Span`, `setTracingDisabled`, `OpenAITracingExporter`), realtime and voice agents, and sandbox agents. Packages: `@openai/agents`, `@openai/agents-core`, `@openai/agents/realtime` — [Agents SDK JS](https://openai.github.io/openai-agents-js/); [Agents guide](https://openai.github.io/openai-agents-js/guides/agents/) (navigation only; secondary)
- Agent Builder shuts down on 30 Nov 2026, with "Agents SDK or ChatGPT Workspace Agents" as replacements — [Deprecations](https://developers.openai.com/api/docs/deprecations)
- GPT-5.6 launched with "Multi-agent orchestration in beta" and GPT-6.1 Sol with "Multi-agent in beta" — [Changelog](https://developers.openai.com/api/docs/changelog)

### Inferences
- The SDK pays off for open-ended tool-using agents (handoffs, model-chosen tools). Kely's pipeline is a fixed DAG with strict schemas at each step, so the SDK would add a dependency, default tracing export to OpenAI (implied by `OpenAITracingExporter`; would need disabling under Kely's no-secret, budget-fenced rules) and less direct control over per-call budget checks. Recommendation: keep raw sequential Responses calls and possibly fan out the 2–3 draft variants in parallel.

### Gaps
- The SDK version, release date, default tracing behaviour and data retention, and `outputType`/Zod usage could not be verified. The pages returned navigation only.

## 7. Retrieval over 10–20 brand posts: file search / vector stores vs embeddings + pgvector

### Takeaway
At 10–20 posts per customer (about 3–6K tokens), retrieval is unnecessary. Putting all examples in the cached prompt prefix is the simplest and cheapest option. If retrieval is wanted later, embeddings plus pgvector cost almost nothing and avoid per-call tool fees.

### Cited Findings
- Embeddings: text-embedding-3-small $0.02 and text-embedding-3-large $0.13 per 1M input tokens — [Pricing](https://developers.openai.com/api/docs/pricing)
- File search: $2.50 per 1k tool calls (Responses) plus storage at $0.10/GB per day with 1 GB free. Setup is Files upload, then a vector store, then waiting for `completed`. Results are returned only with `include: ["file_search_call.results"]`. Metadata `filters` are supported. Rate limits are 500 RPM on Build and 1,000 on Launch and Grow. ZDR and data residency are supported — [Pricing](https://developers.openai.com/api/docs/pricing); [File search guide](https://developers.openai.com/api/docs/guides/tools-file-search)
- Cached input on gpt-6.1-terra is $0.05/M and on gpt-6-luna $0.01/M — [Pricing](https://developers.openai.com/api/docs/pricing)

### Inferences
- Embedding 20 posts × 300 tokens = 6K tokens costs about $0.00012 once with text-embedding-3-small. pgvector adds no OpenAI cost. File search would add $0.0025 per call per step and hands the choice of when to search to the model, along with vector-store lifecycle management per customer.
- Including all 6K example tokens as a cached prefix costs about $0.0003 per read on Terra, or $0.0075 for the first write at 1.25×. That is negligible, it involves no infrastructure, and it gives the model every example.

### Gaps
- File search's chunking defaults, file limits and embedding model are not stated on the page I fetched.

## 8. Speech-to-text for a voice interview answer

### Takeaway
Use `gpt-transcribe` at about $0.0045 per minute for recorded answers. whisper-1 and the gpt-4o-transcribe family are deprecated and shut down on 26 Feb 2027. Realtime transcription (`gpt-live-transcribe`, $0.017/min) is only needed for live streaming.

### Cited Findings
- Transcription prices: gpt-transcribe ≈ $0.0045/min; gpt-live-transcribe and gpt-realtime-whisper ≈ $0.017/min; gpt-4o-transcribe $0.006/min; gpt-4o-mini-transcribe $0.003/min; Whisper $0.006/min; gpt-realtime-translate $0.034/min — [Pricing](https://developers.openai.com/api/docs/pricing)
- Deprecation announced 26 Aug 2026 with shutdown on 26 Feb 2027: whisper-1, gpt-4o-transcribe, gpt-4o-mini-transcribe (including 2025-12-15) and gpt-4o-transcribe-diarize. Replacements are gpt-live-transcribe or gpt-transcribe — [Deprecations](https://developers.openai.com/api/docs/deprecations)
- GPT-Transcribe and GPT-Live-Transcribe were released on 28 Jul 2026 — [Changelog](https://developers.openai.com/api/docs/changelog)
- gpt-transcribe accepts `prompt`, `keywords` (single line, no `<`, `>` or newlines) and `languages` (replaces `language`; ISO 639-1 or 639-3). It streams `transcript.text.delta` events. The file limit is 25 MB in flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav or webm. Word timestamps are available only with deprecated whisper-1 — [Speech to text](https://developers.openai.com/api/docs/guides/speech-to-text)
- Realtime options: gpt-realtime-2.1 audio costs $32 in / $64 out per 1M tokens, and gpt-realtime-2.1-mini $10 / $20. gpt-live-1 costs $0.05/min. gpt-realtime and gpt-realtime-mini shut down on 20 Jan 2027 — [Pricing](https://developers.openai.com/api/docs/pricing); [Deprecations](https://developers.openai.com/api/docs/deprecations)

### Inferences
- A 1–2 minute recorded answer costs about $0.005–0.01. Passing the founder's company and product names as `keywords` should improve proper-noun accuracy. A full voice-to-voice interviewer through Realtime is far more expensive and not needed, since text questions plus recorded answers cover the flow.

### Gaps
- Language-specific accuracy figures for gpt-transcribe (for example Russian) were not found.

## 9. Rate limits and usage tiers for a new low-spend account

### Takeaway
Tiers are now Free, Build, Launch and Grow, based on cumulative credit purchases. Even Build allows 5,000 RPM, which is far beyond what localhost founder testing needs. The binding constraint for Kely is its own USD 10 budget fence, not OpenAI's limits.

### Cited Findings
- Tiers: Free (allowed geography; $100 monthly usage limit), Build ($5 in total credit purchases; $500/month), Launch ($100; $5,000/month), Grow ($500; $200,000/month). Upgrades are automatic — [Rate limits](https://developers.openai.com/api/docs/guides/rate-limits)
- Standard limits: Astra, Sol and Terra get 5,000 RPM / 1M TPM on Build, 10,000 / 4M on Launch and 15,000 / 40M on Grow. Luna gets 5,000 / 2M on Build, 10,000 / 10M on Launch and 30,000 / 180M on Grow. Free-tier limits are not listed. Exact limits are shown on the org's limits page — [Rate limits](https://developers.openai.com/api/docs/guides/rate-limits); [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna)
- Cached tokens count toward TPM — [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)

### Gaps
- Free-tier rate limits and image-model limits are not published in the docs.

## 10. Worked cost estimate per finished post

### Takeaway
A cheap all-Luna configuration costs about $0.02–0.04 per post, and a quality configuration (Terra for writing, 6.2 Sol for critique, a high-quality 2.6 image) costs about $0.35–0.40. The image and reasoning tokens dominate the quality configuration. Under Kely's USD 10 development ceiling, that is roughly 250–500 cheap posts or about 25–28 quality posts.

### Cited Findings
- Prices used: gpt-6-luna $0.10 / $0.50; gpt-6.1-terra $1 / $5 (cached $0.05, write $1.25); gpt-6.2-sol $2 / $10 (cached $0.10, write $2.50); gpt-5.6-luna $0.20 / $1.20; image output $30/M tokens for 2.6 models; gpt-transcribe $0.0045/min; web search $10 per 1k calls — [Pricing](https://developers.openai.com/api/docs/pricing)
- Historical gpt-image-2 per-image costs at the same $30/M output rate: low 1024² $0.006; high 1024×1536 $0.165 — [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation)

### Inferences
Token assumptions per post (my estimates, not measured):

| Step | Input tok | Visible output tok | Extra reasoning tok (quality config) |
|---|---|---|---|
| Interview: 4 adaptive questions | 8,000 (4 × 2K) | 800 | 0 |
| Angles: 8–10 hooks | 10,000 (incl. ~6K brand examples) | 1,500 | 3,000 |
| Rank: pick 2–3 by rubric | 4,000 | 500 | 500 |
| Drafts: 3 variants | 10,000 | 2,000 | 3,000 |
| Critique (clichés, facts vs sources) | 8,000 | 1,500 | 3,000 |
| Rewrite: final 2–3 variants | 8,000 | 2,000 | 3,000 |
| Total | 48,000 | 8,300 | 12,500 |

Voice: 4 answers of about 1 minute each. Image: 1 cover.

Cheap configuration: every step on gpt-6-luna, effort none, no caching credit.
- Text: 48K × $0.10/M = $0.0048, plus 8.3K × $0.50/M = $0.0042, for about $0.009.
- Image: gpt-image-2.6-flare, low quality, 1024²: about $0.006 (estimated from gpt-image-2 at the same rate), plus a prompt of about 300 text tokens × $5/M = $0.0015.
- Voice: 4 min × $0.0045 = $0.018.
- Total: about $0.035 with voice, or about $0.017 text-only. For comparison, the same text on gpt-5.6-luna costs about $0.020 instead of $0.009.

Quality configuration: interview and rank on gpt-6-luna (effort low); angles, drafts and rewrite on gpt-6.1-terra (effort medium); critique on gpt-6.2-sol (effort medium).
- Interview (Luna): $0.0008 + $0.0004 = $0.0012
- Angles (Terra): 10K × $1 = $0.010, plus 4.5K × $5 = $0.0225, for $0.0325
- Rank (Luna): $0.0004 + $0.0005 = $0.0009
- Drafts (Terra): $0.010 + 5K × $5 = $0.025, for $0.035
- Critique (6.2 Sol): 8K × $2 = $0.016, plus 4.5K × $10 = $0.045, for $0.061
- Rewrite (Terra): $0.008 + $0.025 = $0.033
- Text subtotal: about $0.164. Caching the 6K brand prefix across the three Terra calls saves about $0.01. Small, but free to take.
- Optional web-search fact check, 2 calls: $0.02 plus content tokens.
- Image: gpt-image-2.6-sunburst, high, 1024×1536: about $0.17 (estimated). xhigh or max quality would cost more by an unknown amount.
- Voice: $0.018.
- Total: about $0.35, or about $0.37–0.40 with web search.

Using gpt-6.2-sol instead of Terra for the three writing steps doubles those steps to about $0.20 and brings the total to about $0.45. Using gpt-6.2-astra for writing brings text to about $0.55 and the total to about $0.80.

Running nightly regression evals (for example 30 cases × text only) through Flex or Batch halves the text cost: about 30 × $0.08 ≈ $2.50 per run in the quality configuration.

### Gaps
- Token counts are assumptions. Kely should log `usage` (including `reasoning_tokens` and `cached_tokens`) from a few budget-guarded runs and recompute.
- The per-image cost for 2.6 models is an inference from gpt-image-2's historical table at the same token rate, not an official figure.
