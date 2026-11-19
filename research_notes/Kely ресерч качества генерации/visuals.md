# Professional social post visuals, generated automatically (state as of 18 Nov 2026)

Scope: LinkedIn/Instagram single images and carousels for Kely (Next.js/TypeScript). Researched 18 Nov 2026. Every source is dated by its access date (18 Nov 2026) unless a publication date is given. Many sources are vendor blogs. Each finding says when that is the case.

Baseline observed in the repo (read-only): `src/server/renderer.ts` builds a 1080x1350 SVG with `font-family="Arial, sans-serif"`, a flat background, two large decorative `<circle>`s, a thin rule, the headline, the body text and a footer. It rasterises with `sharp`. `src/server/creative-renderer.ts` composes `ellipse` / `rect` / `rule` layers plus artwork through `sharp.composite`. Five failure modes are visible in the code before any design judgement:
- the system font is Arial,
- there is no real imagery,
- decorative shapes stand in for content,
- every slide has the same fixed structure,
- SVG `<text>` has no automatic wrapping or fitting, so line breaks are computed by hand.

## 1. Rendering stack options in Node/Next.js

### Takeaway
Templates should be authored as HTML/CSS (JSX) and rendered by a CSS-capable engine. Hand-built SVG `<text>` cannot reach designer quality because it has no line wrapping, balancing, auto-fit or real font shaping. The pragmatic choices are:
- **Satori + resvg**, or its faster Rust successor **Takumi**, as the default fast path.
- **Headless Chromium (Playwright)** as the highest-fidelity path, with full CSS, hyphenation and font features. It costs about 150–500 MB of RAM per instance.

For a localhost founder test, Playwright is acceptable and gives the most typographic headroom. For small hosts, Takumi or Satori is the safer default.

### Cited Findings
- Satori (README, current main) uses Taffy for flexbox, grid and block layout. `subgrid` throws and masonry is unsupported. It is "not a complete CSS implementation": `columns`, `writingMode` and `fontStretch` are ignored, and `@font-face`, `@keyframes` and `@import` are ignored. Invalid inline styles throw unless `onStyleError` is set. — [vercel/satori README](https://github.com/vercel/satori/blob/main/README.md)
- Satori text features: `textWrap: balance` and `pretty` work only on text without inline elements, and `pretty` is approximated. `lineClamp` has the same restriction. `fontFeatureSettings` and `fontKerning` are supported, and shaping is done by HarfBuzz. It reads TTF, OTF, WOFF and WOFF2. **Variable fonts render only at their default instance.** Only fonts passed explicitly are used. `loadAdditionalAsset` gives per-script and emoji fallback. `lang` selects locale-specific glyphs. RTL uses a simplified bidi algorithm. — [vercel/satori README](https://github.com/vercel/satori/blob/main/README.md)
- Older Satori docs and some 2026 third-party articles still say Satori is flexbox-only and lacks OpenType features and WOFF2. The current README contradicts them. — [satori npm v0.9.0](https://www.npmjs.com/package/satori/v/0.9.0); [html2img.com Satori CSS limits (Aug 2026)](https://html2img.com/articles/satori-css-limits/); contradicted by the [README](https://github.com/vercel/satori/blob/main/README.md)
- Fixes to balanced text: one PR stopped `text-wrap: balance` from changing text size, and another made text with inline elements balance correctly. Earlier there was a misalignment bug on text without whitespace. — [PR #925](https://github.com/vercel/satori/pull/925); [PR #901](https://github.com/vercel/satori/pull/901); [Issue #498](https://github.com/vercel/satori/issues/498)
- Takumi (Rust, takumi-js 2.2.0) compared with Satori 0.26, per Takumi's own comparison page, which was fetched from a CI preview domain:
  - It supports `<style>` and stylesheets, `::before`/`::after`, `@media`, `@keyframes`, `calc()`, grid, block, inline and float layouts, `z-index`, blend modes and RTL.
  - It renders PNG, JPEG and WebP directly, without resvg or sharp.
  - It runs on worker threads.
  - Its install size is 8.6 MB, against 14 MB for satori plus resvg-js and 35 MB for @vercel/og.
  - Listed production users are Dcard, TanStack, Fumadocs, Luma and Nuxt OG Image.
  - The page gives no speed numbers.
  - Source: [Takumi: Comparison to Satori](https://ci-pin-actions-bun-cache.preview.takumi.kane.tw/docs/comparison-to-satori)
- Nuxt OG Image ships Takumi as a renderer and claims it is "2-10x" faster than Satori, based on Takumi's own benchmarks. It recommends Satori when SVG output is needed and a browser when full CSS is needed. — [Nuxt SEO: Takumi renderer](https://nuxtseo.com/docs/og-image/renderers/takumi)
- In a single-site case study, moving from Satori to Takumi cut Astro build time by 37% (67.0 s to 42.24 s, 160 routes). — [nkaushik.in](https://nkaushik.in/writing/migrating-og-image-generation-from-satori-to-takumi/)
- Rough cost figures from blog posts, not controlled benchmarks:
  - Self-hosted Puppeteer needs a Chromium binary of about 400 MB and 150–300 MB of RAM per instance, with serverless cold starts. — [Rendex comparison 2026](https://rendex.dev/compare/best-html-to-image-apis-2026)
  - Puppeteer takes 500 ms–2 s per image. Satori is estimated at 50–100 images/s per vCPU and about 50 MB of RAM. — [pistack.xyz, 8 Jun 2026](https://www.pistack.xyz/posts/2026-06-08-self-hosted-open-graph-image-generators-satori-og-image-puppeteer/)
  - One author measured Satori JSX→SVG at about 10–15 ms plus 20–30 ms for resvg. — [DEV: Takumi article](https://dev.to/tamizuddin/build-once-render-anywhere-generating-og-images-and-pdfs-from-jsxhtml-without-a-headless-browser-795)
- HTML/CSS is the best format for LLM-generated layouts. P2P (ICLR 2026) reports that "HTML significantly outperforms SVG and LaTeX" for poster generation. — [P2P arXiv 2505.17104](https://arxiv.org/pdf/2505.17104)

### Inferences
- These points come from engine design. I did not benchmark them.
  - Chromium is the only option with native CSS `hyphens: auto` (needed for German compound words), `text-wrap: balance/pretty` including inline spans, full variable-font axes, `font-feature-settings`, `hanging-punctuation`, and complete Cyrillic and other-script shaping and fallback.
  - Satori and Takumi shape Cyrillic correctly with HarfBuzz-class shaping only if a Cyrillic-capable font is passed. Satori ignores generic families, so the fallback chain must be explicit.
- Auto-fit, meaning shrinking the headline until it fits N lines, needs measurement:
  - In Chromium it is trivial: binary-search the font size and read `scrollHeight`.
  - With Satori, measure the rendered SVG's text bounding boxes or pre-measure with opentype.js or fontkit, then re-render.
  - Hand-built SVG gives no measurement primitive at all. This is the root reason the current renderer computes line breaks manually.
- Deployability:
  - Satori/resvg and Takumi fit Vercel functions and small Render instances (512 MB).
  - Playwright on a 512 MB Render instance is tight. Use one shared browser, render sequentially and reuse the page. Plan for 1 GB or more.
  - On Vercel, Chromium needs `@sparticuz/chromium`-style packaging. Not verified in this pass.
- Remotion stills and node-canvas/Skia were not researched in depth:
  - Remotion stills drive Chromium internally, so they cost the same as Playwright plus framework overhead.
  - Canvas/Skia (`@napi-rs/canvas`, `skia-canvas`) gives good shaping but no layout engine, so it repeats the current problem of hand-written layout.
- Recommended path:
  - Write templates as JSX components that are compatible with both Satori/Takumi and Chromium.
  - Use Chromium (Playwright, already in the repo for tests) as the reference renderer for the founder-testing milestone.
  - Keep Takumi as the production fast path once the templates avoid unsupported CSS.

### Gaps
- No controlled 2026 benchmark compares all five stacks on identical 1080x1350 templates with Cyrillic and German text. Kely should run its own: about 20 templates × 3 languages, measuring p50/p95 time and RSS.
- The Takumi page is a self-published comparison on a preview domain. Its text-wrap, font-feature and variable-font support were not stated.
- Vercel/Render memory limits and Chromium packaging specifics were not verified on official pages in this pass.

## 2. Template systems and how many templates are needed

### Takeaway
Every commercial template API (Bannerbear, Placid, Templated, Canva Autofill) uses the same model: a designer-made template with **named layers or data fields**, and an API that **fills slots** with text, images or charts, with per-layer auto-fit. None lets the caller invent layouts. The research literature agrees that LLMs are still weak at precise free layout. Kely should have the LLM **choose a template and fill its slots under length constraints**, not generate layout.

### Cited Findings
- Placid: each text layer has a resizing mode. "Fit", the default, shrinks text to its box, and "Plain Text" overflows. The API addresses layers by the name set in the editor, and any property not overridden keeps the template default. URL parameters such as `title[position_x]` and `image[hide]` are also supported. — [Placid help: text elements](https://placid.app/help/add-and-edit-text-elements-in-your-template); [Placid REST layers](https://placid.app/docs/2.0/rest/layers); [Placid URL layers](https://placid.app/docs/2.0/url/layers)
- Bannerbear: a template ID plus a list of `modifications` targeting layers by `name`. Text auto-resizes for long titles. Text Auto Fit shipped in August 2020. — [Bannerbear Image Generation API](https://bannerbear.com/product/image-generation-api); [Bannerbear changelog](https://bannerbear.com/changelog)
- Templated also documents a text autofit feature. — [Templated help: text autofit](https://help.templated.io/en/article/text-autofit-feature-dljgdw/)
- Canva Connect Autofill:
  - Brand templates expose a dataset of typed fields: text, image (by `asset_id`) and chart (tabular data). Sheet fields are in preview.
  - Jobs are asynchronous.
  - Canva's docs say it is available when acting for users on Canva Pro, Teams or Enterprise.
  - The community announcement says Autofill is for Enterprise members, with a limited development trial. The sources conflict.
  - Sources: [Canva Autofill guide](https://www.canva.dev/docs/connect/autofill-guide/); [Canva autofill API reference](https://www.canva.dev/docs/connect/api-reference/autofills/); [Get brand template dataset](https://www.canva.dev/docs/connect/api-reference/brand-templates/get-brand-template-dataset/); [Canva dev community: sheet data preview](https://community.canva.dev/t/connect-api-autofill-sheet-data-now-available-in-preview/8747)
- One third-party page says Canva Autofill cannot change colours or fonts. This is unofficial. — [Layerre glossary](https://layerre.com/glossary/canva-autofill/)
- LLM layout ability, CVPR 2026 PosterIQ: models can describe a layout, but "their ability to precisely localize text or generate accurate bounding boxes (Layout Generation) showed significant room for improvement." — [PosterIQ CVPR 2026](https://openaccess.thecvf.com/content/CVPR2026/papers/Feng_PosterIQ_A_Design_Perspective_Benchmark_for_Poster_Understanding_and_Generation_CVPR_2026_paper.pdf)
- LaySPA and PosterLlama treat layout generation as structured (HTML) code generation and are evaluated on the CGL and PKU-PosterLayout datasets. These are research results, not product-grade systems. — [LLMs as Layout Designers, arXiv 2509.16891](https://arxiv.org/html/2509.16891v4)
- The P2P and PosterVerse pipelines generate HTML-based typography. — [P2P](https://arxiv.org/pdf/2505.17104); [Awesome-Layout-Generation list](https://github.com/wd1511/Awesome-Layout-Generation)
- Practitioner critique: AI-generated carousels often generate each slide independently, so fonts, colours and layouts drift from slide to slide. They also lack "a typographic scale, no margin logic, no color anchor." These are vendor blogs. — [Venngage: AI slop in design](https://venngage.com/blog/ai-slop-in-design/); [Postunreel: carousel mistakes](https://postunreel.com/blog/ai-carousel-design-mistakes-to-avoid); [Pimp my Type](https://pimpmytype.com/about-ai-design/)

### Inferences
- Hybrid recommendation:
  - The LLM outputs a JSON content plan: an archetype per slide plus slot text, with hard character and line limits per slot taken from the template schema.
  - Code validates the plan, renders it, measures overflow and asks for shorter text if needed.
  - Layout generation by the LLM should be at most *selecting variants* (image left or right, accent position), never coordinates.
- Credible first version: about 8 slide archetypes, each with 2–3 variants, under one design system. Three or four distinct "looks" (type pairing plus colour treatment) applied through brand tokens make posts from different brands look different. The archetypes:
  1. Cover/hook
  2. Statement or quote, with attribution and photo
  3. Big number or stat
  4. List/steps, 3–5 items
  5. Before/after or comparison
  6. Image-led: illustration or photo with caption
  7. Text plus supporting image
  8. CTA/closing
- A carousel is a sequence grammar, not a set of independent images. Typical shapes are cover → 3–8 body slides → CTA, all sharing one grid, type scale, page numbers and colour anchor.
- I found no published 2026 failure-rate numbers comparing "template fill" with "LLM-generated HTML" for social posts. The evidence above is indirect.

### Gaps
- Internal template structures of Contentdrips, PostNitro, aiCarousels, Gamma and Predis are undocumented publicly. I found no API docs for them in this pass, and the Gamma result was a marketing guide.
- I found no vendor figures on how many templates they ship per archetype.
- No quantitative failure rates for LLM-chosen versus LLM-generated layouts in production.

## 3. What separates professional from cheap; current formats

### Takeaway
Output looks cheap when hierarchy is flat or the steps between levels are too small, when it uses default or system fonts, when abstract filler shapes replace content, when there is no grid or margin logic, and when slides are inconsistent. Output looks professional with:
- a deliberate type scale with large jumps,
- one restrained palette with one accent,
- generous consistent margins,
- real subject matter (photo, product, screenshot, data, or a consistent illustration),
- consistent slide rhythm and a strong cover hook.

Formats: 1080x1350 (4:5) is the safe default for both LinkedIn document carousels (as PDF) and Instagram. Instagram 3:4 (1080x1440) is an option for single posts when the profile grid matters.

### Cited Findings
- Flat hierarchy is the most common complaint, with "text blocks are the same size" and nothing guiding the eye. One guide: "If your H2 is 20px and your body is 18px, that is not hierarchy, that is noise." Generic type choices are another complaint ("almost always Inter"). — [Postunreel](https://postunreel.com/blog/ai-carousel-design-mistakes-to-avoid); [gendesigns.ai](https://gendesigns.ai/blog/ai-generated-ui-mistakes-how-to-fix); [Pimp my Type](https://pimpmytype.com/about-ai-design/)
- Venngage describes an "uncanny valley" in AI design from inconsistent kerning, baselines and stroke weights, and from stock-like generic imagery. This is a vendor blog. — [Venngage](https://venngage.com/blog/ai-slop-in-design/)
- LinkedIn documents: the official Documents API caps files at 100 MB and 300 pages and accepts PPT, PPTX, DOC, DOCX and PDF. — [Microsoft Learn: LinkedIn Documents API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/documents-api?view=li-lms-2023-10)
- LinkedIn carousel size guidance from vendor blogs: 1080x1350 (4:5) or 1080x1080. LinkedIn applies the first page's dimensions to the whole document, so every page must be the same size. Recommended length is 8–12 slides. Minimum text is about 28 px, or about 22 px body and 36 px headings, depending on the guide. Carousel *ads* are different: separate 1080x1080 image cards. — [contentin.io](https://contentin.io/blog/linkedin-carousel-size/); [carouselpost.io](https://carouselpost.io/guides/linkedin-carousel-size-guide); [postiv.ai](https://postiv.ai/blog/linkedin-carousel-size); [Neal Schaffer](https://nealschaffer.com/linkedin-carousel/)
- Instagram:
  - The profile grid moved to 3:4 tiles in 2025 (sources say January or August 2025) and native 3:4 (1080x1440) upload was added. Instagram has not published the tile ratio on a help page.
  - 4:5 (1080x1350) remains the recommendation for carousels. All slides follow slide 1's ratio.
  - One source says 3:4 posts currently can't be promoted.
  - All third-party sources. — [Neal Schaffer: Instagram size](https://nealschaffer.com/instagram-post-size/); [outfeed.ai](https://outfeed.ai/blog/instagram-post-size/); [igcompressor](https://www.igcompressor.com/blog/instagram-grid-3-4-size-explained)

### Inferences
These are standard design-practice rules, offered as recipes. They are not cited and should be validated by a designer.
- **Type scale:**
  - Use a ratio of 1.333–1.618.
  - On a 1080x1350 canvas: headline 84–120 px, subhead 40–48 px, body 32–38 px, meta/footer 22–26 px.
  - Use two weights at most, with line-height 1.05–1.15 for display and 1.3–1.45 for body.
  - Keep display text slightly tight (−1 to −2% tracking) and 4–9 words per headline.
- **Grid:**
  - Use outer margins of 80–96 px, a baseline grid (8 px), and fixed positions for page number and brand mark across all slides.
  - Allow one focal element per slide.
- **Palette:**
  - Use brand primary plus neutral background plus one accent, held to the 60/30/10 split.
  - Text must pass WCAG AA (4.5:1 body, 3:1 large text).
- **Imagery:**
  - Prefer real photos, product shots, screenshots or data visualisations, or one locked illustration style.
  - Abstract ovals and blobs are the clearest "template filler" signal and are exactly what Kely renders now.
- **Rhythm:**
  - Alternate dense and airy slides.
  - Keep the same headline position on every body slide.
  - The cover carries the hook (a promise or a number), the last slide carries the CTA.
- **Layouts:** the variable-length text problem is solved by auto-fit plus length limits in the copy prompt, not by shrinking fonts without bound. Set a floor size.

### Gaps
- I found no LinkedIn or Meta first-party help page in this pass confirming carousel pixel dimensions. Only the LinkedIn API file limits are official.
- I found no rigorous 2025–2026 engagement study isolating design variables. The engagement claims in vendor blogs are not methodologically documented and are excluded.

## 4. Brand-kit extraction

### Takeaway
Do it in layers:
1. Deterministic extraction from the site: CSS custom properties, computed colours and fonts from a headless-browser render, `<link rel=icon>`, apple-touch-icon, `og:image`, and the inline SVG logo in the header.
2. A screenshot plus a vision model to rank roles (primary, accent, background) and describe the photography style.
3. Confirmation by the user.

Map proprietary fonts to licensed open substitutes, from Google Fonts or Fontsource, by classification. Never ship scraped web-font files.

### Cited Findings
- Google Labs Pomelli builds a "Business DNA" profile from a URL: tone of voice, custom fonts, images and colour palette. Google: it will "automatically extract and understand your business' unique brand identity". It is a public beta in the US, Canada, Australia and NZ. — [Google blog: Pomelli](https://blog.google/innovation-and-ai/models-and-research/google-labs/pomelli/)
- Third-party descriptions say Pomelli analyses CSS, images and text and also accepts uploads (logo, product photos, past designs). It is one Business DNA per website. One hands-on test reports correct colours and fonts on one site. — [dataslayer.ai](https://www.dataslayer.ai/blog/google-pomelli-ai); [moondeskmedia](https://moondeskmedia.com/blog/how-to-use-google-pomelli); [buildfastwithai](https://blog.buildfastwithai.com/what-is-google-pomelli-ai)
- Open-source extractors:
  - **OpenBrand** (MIT): logos, colours and images from a URL. Deterministic, no AI calls. Available as a library, API, MCP server or npm package. — [OpenBrand docs](https://docsearch.algolia.com/mcp/docs/repo/tight-studio/openbrand); [Product Hunt](https://www.producthunt.com/products/openbrand-2)
  - **dembrandt**: an npm CLI that extracts design tokens (logo, colours, typography, borders). — [dembrandt GitHub](https://github.com/dembrandt/dembrandt)
  - **extractvibe** (MIT). — [extractvibe](https://gh.r-mj.com/seangeng/extractvibe)
- Hosted options: brand.dev styleguide API, Sivi Extract Brand, ScrapeGraphAI branding format, Apify actors. — [brand.dev](https://brand.dev/company-styleguide-api); [Sivi](https://developer.sivi.ai/docs/sivi-api/core-api/brand/extract-brand); [ScrapeGraphAI](https://scrapegraphai.com/blog/extract-website-colors-fonts-logos-python)

### Inferences
- **Recipe:**
  1. Load the page with Playwright, behind the existing source-acquisition safety rules.
  2. Collect `getComputedStyle` for `body`, `h1`–`h3`, buttons and links, plus `:root` custom properties.
  3. Weight colours by rendered pixel area from a screenshot, using k-means in Lab space.
  4. Read the logo from the header `<svg>`/`<img>` whose alt, class or src contains "logo", falling back to the apple-touch-icon and favicon.
  5. Read font families from computed `font-family` and `@font-face` srcs.
  6. Use a vision model only to label roles and to write a short "photography style" description.
- **Fonts:**
  - Web fonts served to a browser are usually licensed for web display only. Re-using the file to render images server-side may violate the licence.
  - Use the family name as a hint and substitute, for example Helvetica/Neue Haas → Inter or Geist; Futura → Jost; Gotham → Montserrat; Garamond → EB Garamond; Proxima Nova → Figtree or Mulish.
  - Allow users to upload a font they own.
  - Ensure each substitute covers Latin Extended (German) and Cyrillic, which is part of the reason to prefer Google Fonts families with a `cyrillic` subset.
  - These pairings are a common practice, not sourced here.
- Pomelli shows that URL-based extraction is now what users expect from AI marketing tools.

### Gaps
- Canva Brand Kit's automatic extraction method ("Magic" brand kit from URL) was not documented on an official page in this pass.
- No accuracy benchmarks exist for any extractor.
- Font-licence wording for server-side rendering of web fonts was not verified against specific foundry EULAs.

## 5. Illustration generation with OpenAI image models

### Takeaway
As of November 2026, the current OpenAI image models are **`gpt-image-2.6-sunburst`** (detail, precise layout, edit accuracy and consistency) and **`gpt-image-2.6-flare`** (speed). `gpt-image-2`, the 2.5 pair, `gpt-image-1.5` and `gpt-image-1-mini` are also priced. Pricing is per token: image output costs $30 per 1M tokens, so a portrait image costs roughly $0.012 at low quality, $0.048 at medium and $0.19 at high.

Getting a locked style:
- send a fixed set of style reference images with explicit roles,
- restate the style constraints in every prompt,
- request transparent PNGs for cut-out subjects.

OpenAI itself says text placement, recurring brand elements and precise layout remain imperfect. Compose text in code. Use full-image generation only for illustration areas, or for occasional one-off posters that a human reviews.

### Cited Findings
- **Models and prices:**
  - Official pricing lists `gpt-image-2.6-sunburst`, `gpt-image-2.6-flare`, `gpt-image-2.5-sunburst`, `gpt-image-2.5-flare` and `gpt-image-2` at $5 text input, $8 image input and $30 image output per 1M tokens. Batch is half price.
  - `gpt-image-1.5` and `chatgpt-image-latest` are $32 output.
  - `gpt-image-1-mini` is $2 / $2.50 / $8.
  - Source: [OpenAI API pricing](https://developers.openai.com/api/docs/pricing)
- **Release:** third-party sources date the 2.6 Flare and Sunburst release to 4 Nov 2026. I found no primary OpenAI announcement. — [Hugging Face blog](https://huggingface.co/blog/ai-shu/image-2-6-explained); [Linearity](https://www.linearity.io/blog/gpt-image-2-6/)
- **Output tokens by quality** (square / portrait / landscape): low 272 / 408 / 400; medium 1056 / 1584 / 1568; high 4160 / 6240 / 6208. — [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- **Historical per-image prices for `gpt-image-2`** (square / portrait): low $0.006 / $0.005; medium $0.053 / $0.041; high $0.211 / $0.165. — [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
  - My arithmetic on the token table gives different portrait figures: 1584 × $30/1M ≈ $0.048 for medium and 6240 × $30/1M ≈ $0.187 for high. The guide's two tables disagree. Input tokens for reference images add to the cost.
- **Quality levels:** 2.6 and 2.5 accept low, medium, high, xhigh, max and auto. Earlier models go up to high. A separate `complexity` parameter takes low, medium or high, and defaults to high. — [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- **Sizes:**
  - Width and height must be multiples of 16, with aspect ratio between 1:3 and 3:1, a maximum edge of 3840 px, and 655,360 to 8,294,400 total pixels.
  - **1080x1350 itself is not valid** because 1080 is not a multiple of 16. Use 1024x1280 or 1088x1360 (both 4:5) and resize or crop.
  - Source: [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- **Transparency:**
  - Set `background: "transparent"` with PNG or WebP output.
  - `gpt-image-2` always processes inputs at high fidelity, so `input_fidelity` must be omitted.
  - Output formats are PNG, JPEG and WebP. SVG output works on generations only, with n=1. GIF output takes 2–16 frames.
  - Source: [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- **Edits:**
  - The edits endpoint accepts multiple input images (the example uses four).
  - Masks are prompt-based and apply to the first image.
  - "Markup" annotation edits are available.
  - Organization verification may be required.
  - Complex prompts can take up to 2 minutes.
  - Source: [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
  - Third parties report up to 16 reference images per edit. Unverified. — [Hugging Face blog](https://huggingface.co/blog/ai-shu/image-2-6-explained)
- **OpenAI's stated limitations:** "placement and clarity of text can still be imperfect". Recurring characters or brand elements "may not stay consistent across generations". Precise placement in layout-sensitive designs "can be difficult". — [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- **Seeds:** the guide does not mention a seed parameter. — [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- **Style consistency guidance:**
  - Reuse a generated reference and repeat its defining details.
  - Assign each reference a role ("subject, style, clothing, or background").
  - Say "Use the same style from the input image".
  - Restate critical constraints if the output drifts.
  - Source: [OpenAI image prompting guide](https://developers.openai.com/api/docs/guides/image-prompting)
- **Text guidance:** quote exact copy, spell brand names, ask for no extra text, and use medium or high quality for small or dense text. For ads, render copy "exactly once, clearly and legibly". For transparency, check the decoded alpha channel, because "A drawn checkerboard is not transparency." Start with Flare when latency matters and Sunburst for detail, precise layout or edit accuracy. — [OpenAI image prompting guide](https://developers.openai.com/api/docs/guides/image-prompting)
- **Third-party reviews of text-in-image:**
  - Good for headlines, short labels and posters. "Cracks" show as more text blocks are added.
  - Precise accuracy percentages (for example "99%") have no published methodology.
  - Sources: [CrePal review](https://crepal.ai/blog/aiimage/image-gpt-image-2-review/); [VentureBeat on ChatGPT Images 2.0](https://venturebeat.com/technology/openais-chatgpt-images-2-0-is-here-and-it-does-multilingual-text-full-infographics-slides-maps-even-manga-seemingly-flawlessly); [toolcolumn review](https://www.toolcolumn.com/review/gpt-image-review)
- **Comparison:** PosterIQ (CVPR 2026) found Gemini-2.5-Flash-Image had the highest overall poster-generation score among the models it tested. Other providers are mentioned only as a comparison. — [PosterIQ](https://openaccess.thecvf.com/content/CVPR2026/papers/Feng_PosterIQ_A_Design_Perspective_Benchmark_for_Poster_Understanding_and_Generation_CVPR_2026_paper.pdf)

### Inferences
- **Locked-style recipe:**
  1. Per brand, generate or choose 2–4 "style anchor" images once, after user approval, and store them.
  2. Keep a fixed style block of about 60–100 words covering medium, line quality, palette as brand hexes, lighting, texture and what to avoid, and add it to every prompt.
  3. Call the edits endpoint with the anchors labelled as "Image 1–N: style reference only; do not copy subject".
  4. Add the brand palette constraint.
  5. Request "no text, no letters, no logos". Brand text and logos go in code.
  6. Use `gpt-image-2.6-sunburst` at medium for final art and Flare at low for drafts or previews.
  7. Generate at 1024x1280 for full-bleed images, or as a transparent PNG at 1024x1024 for spot illustrations placed in template slots.
- Budget under the shared USD 10 ceiling:
  - A medium portrait costs about $0.05 in output alone, plus input-token cost for 2–4 reference images. The input cost is unpriced here; estimate it from the guide's calculator before enabling live runs.
  - The USD 10 ceiling allows roughly 100–150 medium illustrations, or about 50 high-quality ones.
  - A 10-slide carousel should use 1–3 illustrations, not 10.
- **Full-image generation including text** is good enough for one-off poster-style single images with short, quoted copy in Latin script. It is not good enough for carousels, which need exact repetition of grid, logo and page numbers across slides, or for exact brand logos, long copy, or reliably correct Cyrillic and German text. That last point is unverified, so test it. Use the template to own text, logo and layout, and generation to own the picture.

### Gaps
- No official per-image price table for 2.6 at 4:5. The costs above are derived from tokens.
- Reference-image input token counts were not found.
- No official confirmation of the maximum number of reference images.
- No seed or determinism control is documented.
- No benchmark of Cyrillic or German text accuracy for 2.6.
- The latter part of both OpenAI guides (beyond about 100k characters) was only partly read.

## 6. Automated visual QA

### Takeaway
Do deterministic checks first, in code: overflow and clipping, minimum font size, WCAG contrast, safe zones, logo presence. Then use a vision model as a critic against a fixed rubric. The research shows render-critique-refine loops improve layouts when the critique is grounded by rules, rewards or a fixed rubric. Pure model self-judgement can stagnate or degrade.

### Cited Findings
- VASCAR: a training-free loop in which a vision-language model refines a layout over rounds using visual critique of its rendered draft. It runs up to 15 iterations and costs latency and API spend. — [VASCAR arXiv 2412.04237](https://arxiv.org/html/2412.04237)
- DesignLab (slides): iterative detection and correction of design flaws improves drafts over time, with a user study. — [DesignLab arXiv 2507.17202](https://arxiv.org/pdf/2507.17202)
- VFLM, "Seeing is Improving" (Mar 2026): a generate→render→reflect→refine loop trained with RL "consistently outperforms advanced MLLMs, existing layout models, and code-only baselines." — [arXiv 2603.22187](https://arxiv.org/abs/2603.22187)
- Counterpoint, "Revision Matters": self-revisions relying fully on the model's own judgement "lead to an echo chamber that prevents iterative improvement, and sometimes leads to generative degradation." — [arXiv 2406.18559](https://arxiv.org/html/2406.18559)

### Inferences
- **Code checks** (cheap, deterministic, run on every render):
  - In Chromium, compare each text node's `scrollWidth` and `scrollHeight` with its box and fail if they exceed it.
  - Font size must not drop below the floor (about 28 px body on 1080 width).
  - WCAG contrast is checked between text colour and the *sampled* background pixels behind the text box, which matters over photos.
  - No element may cross the safe margins.
  - The logo must be rendered at at least a minimum size.
  - Hyphenation and orphans: the last line must have at least 2 words.
  - Brand hexes must be used.
  - An OCR pass on generated illustrations rejects images that contain stray letters.
- **Vision critic:** one pass with a fixed rubric of hierarchy, focal point, crowding, cross-slide consistency and image-text fit. It outputs structured issues mapped to allowed fixes: shorten slot X, switch variant, swap image crop. Cap it at 1–2 iterations. Use it to *select and repair*, never to invent layout.

### Gaps
- No production data (outside papers) on how much vision-critic loops improve user acceptance of social posts.
- No measured false-positive rates for VLM critique.

## 7. User perception of AI imagery in business posts

### Takeaway
The evidence points to a consistent trust and authenticity penalty when audiences know or suspect imagery is AI-generated. Many people cannot reliably detect AI photos, but the "AI look" (glossy, generic, uncanny) is what triggers the penalty. Stylised, consistent illustration and real brand photography are safer than photoreal AI scenes of people or products.

### Cited Findings
- Clutch, Sep 2025: 57% of consumers could not correctly identify AI-generated photos, although 66% felt confident they could. Clutch, Jun 2026, 408 consumers: 33% say AI worsens their perception of a brand and 16% say it improves it. — [Clutch: AI in branding](https://clutch.co/resources/ai-in-branding)
- NIM, a survey of about 1,000 per country in the US, UK and Germany: identical ads labelled AI-generated were rated less natural and less useful. — [NIM: Transparency without trust](https://www.nim.org/en/publications/detail/transparency-without-trust)
- An experimental paper found that disclosing AI involvement lowers perceived authenticity, which in turn lowers purchase intention, brand image and brand trust. — [ResearchGate: AI-generated vs human-created advertising](https://www.researchgate.net/publication/399748854_AI-generated_versus_human-created_advertising_Effects_on_consumer_trust_and_purchase_intent)
- An IJRASET paper (Apr 2026) reports a mean trust of 5.63 for human-created images against 4.24 for purely AI-generated ones. Lower-tier venue. — [IJRASET 2026](https://www.ijraset.com/best-journal/the-impact-of-aigenerated-marketing-imagery-on-consumer-trust-and-purchase-intentions-examining-effect-of-humanai-assisted-images-on-marketing)
- A Listen Labs article frames an "authenticity paradox": AI may raise visual appeal and lower trust. It also relays claims (Fractl 2026 and Kantar 2025 distinctiveness figures) that I could not verify at the primary source. — [Listen Labs](https://listenlabs.com/articles/ai-impact-on-brand-perception/)

### Inferences
- Styles that read as premium, from practitioner consensus (uncited):
  - real product or team photography with consistent grading,
  - flat or editorial illustration with a limited palette,
  - strong typography-led slides,
  - clean data visualisation.
- Styles that read as slop:
  - glossy photoreal people with plastic skin,
  - "3D render" icons,
  - purple-blue gradients,
  - over-detailed fantasy scenes,
  - garbled text,
  - the same generic aesthetic across unrelated brands.
- The watercolour café scene the founder liked fits this pattern: illustration, not fake photography.
- Offer a "use my photos" path first. Use AI illustration as the fallback, in a style chosen per brand. Avoid photoreal AI depictions of the business's actual products or staff, which can also mislead customers.

### Gaps
- I found no study specific to B2B LinkedIn audiences, and none specific to illustration versus photoreal AI imagery.
- G2, Reddit and Product Hunt user reviews of AI carousel tools were not collected in this pass.

## 8. Recommended minimal first version

### Takeaway
Ship a JSX/HTML template system rendered by Playwright locally (Takumi as the later fast path), with about 8 archetypes and 2–3 variants each, driven by a brand kit of tokens, logo and open-font substitute. The LLM fills slots with length limits and chooses archetypes and variants. Deterministic QA runs on every render, plus one vision-critic pass. Use `gpt-image-2.6-sunburst` for 1–3 locked-style, text-free illustrations per post, composited into image slots. Delete the decorative-ovals renderer.

### Cited Findings
- Commercial template APIs all use named-slot templates with auto-fit. — [Placid](https://placid.app/help/add-and-edit-text-elements-in-your-template); [Bannerbear](https://bannerbear.com/product/image-generation-api); [Canva Autofill](https://www.canva.dev/docs/connect/autofill-guide/)
- LLM free layout remains weak at precise placement. — [PosterIQ](https://openaccess.thecvf.com/content/CVPR2026/papers/Feng_PosterIQ_A_Design_Perspective_Benchmark_for_Poster_Understanding_and_Generation_CVPR_2026_paper.pdf)
- OpenAI warns about text, consistency and layout limitations. — [OpenAI image guide](https://developers.openai.com/api/docs/guides/image-generation)

### Inferences
- **Stack:**
  - Templates are React components styled with CSS tokens: `--brand-primary`, `--accent`, `--bg`, `--font-display`, `--font-body`, plus scale steps.
  - Render with Playwright at 1080x1350 at device scale 1 (or 2, then downscale).
  - Export PNG for Instagram and PDF for LinkedIn. The PDF uses the same pages, via Chromium `page.pdf` or by assembling PNGs.
  - Fonts are bundled locally from Fontsource with Latin-ext and Cyrillic subsets.
- **Templates v1:**
  - cover/hook, statement/quote, big number, list/steps, before/after, image-led, text plus image, CTA
  - × 2–3 variants each
  - × 3 visual "looks": editorial serif, modern sans, bold block colour
- **Content contract:** for each slot, set maximum characters, maximum lines, and whether it is required. The LLM returns JSON and the renderer measures it. On overflow, re-ask for a shorter version once, then fall back to auto-fit down to the floor size, then fail visibly.
- **Illustration:**
  - The per-brand style anchors are approved by the user once.
  - Prompts are text-free.
  - Use a transparent PNG for spot art and 4:5 full-bleed (1024x1280) for hero art.
  - Cache and reuse. Budget-guard every call through the existing budget service.
- **Main risks:**
  1. Chromium memory and cold start on small hosts.
  2. Font licensing and fidelity of substitutes, plus Cyrillic coverage.
  3. Style drift across generations, with no seed control.
  4. Variable-length and German compound text breaking layouts, which needs hyphenation (`lang="de"`, `hyphens:auto`).
  5. AI-imagery trust penalty and photoreal misrepresentation.
  6. Model churn: 1.5 and the 2.x naming changed within months.
  7. The template catalogue's quality depends on real designer input. An engineer-only design system risks staying "clean but generic".

### Gaps
- No user-tested evidence yet that this exact template set satisfies Kely's target founders. Plan a blind side-by-side test against Canva or Contentdrips outputs at the founder-testing milestone.
