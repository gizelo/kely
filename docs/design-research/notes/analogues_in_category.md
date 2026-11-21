# In-category analogues: onboarding and creation flows (Taplio, Supergrow, aiCarousels, Holo, Canva AI)

Scope and method. I picked five products: Taplio (AI LinkedIn writer and scheduler), Supergrow (AI LinkedIn writer with an interview mode and a carousel maker), aiCarousels (carousel maker), Holo / tryholo.ai (brand from a website), and Canva AI (formerly Magic Design). These had the most public material. All accessed 2026-11-21 unless a date is given.

Sources:
- The Mobbin connector (`search_flows`) returned "Mobbin MCP requires a paid plan", so I have no Mobbin screen IDs.
- Evidence comes from the products' own landing pages (read as text and screenshotted in a real browser), their help centres, third-party reviews (several written by competitors, flagged where so), Trustpilot and Product Hunt.
- I signed up for nothing. On aiCarousels I used the public no-sign-up generator with a sample idea it offered. The flow stopped at a Cloudflare "are you human?" check. I did not try to pass it, but the loading screen was readable behind it.

Labels: [observed] means I saw it on a page or screenshot. [vendor claim] means the vendor's own page or docs say it. [review/anecdote] means a third party said it. [inference] is my reasoning.

Screenshots saved in `/Users/robertgizelo/Documents/projects/kely/output/design-research/analogues/`:
- `taplio-landing-hero.jpg`
- `supergrow-landing-hero.jpg`
- `aicarousels-landing-hero.jpg`
- `aicarousels-landing-input-box.jpg`
- `aicarousels-generation-loading.jpg`
- `holo-landing-hero.jpg`
- `canva-landing-hero.jpg`

All were taken at an 800×600 viewport on 2026-11-21.

## 1. Path from landing to first result (steps and screens)

### Takeaway
Two patterns exist:
- **Try before you sign up.** aiCarousels lets you type an idea and press Generate on the landing page with no account; Taplio puts a prompt box in its hero.
- **Set up first, create later.** Holo, Taplio's real onboarding and Supergrow make you do setup (connect an account, voice or brand setup, a plan or trial) before the first result.

Holo's sequence is the closest to Kely's: URL → analysis → confirm Brand DNA → goal → create. Holo adds a paywall before any output.

### Cited Findings

**Taplio** (about 8–9 screens to the first draft):
- Onboarding asks two questions [vendor claim]:
  - "what you're there for", with options such as "find ideas for what to post" and "write posts faster with AI";
  - "How did you hear about Taplio?"
- You then install the **Taplio Connect** Chrome extension (not OAuth) and wait for "Extension detected - you're all set!" [vendor claim].
- Taplio shows the LinkedIn profile it found; you click "That's me" or "That's not me" [vendor claim].
- Taplio then sets itself up automatically: it scans your profile and past posts, calibrates the AI to your style, and searches for viral posts in your niche [vendor claim].
- The plans page follows, with "Start 7-day free trial" on Starter, Growth or Pro. The plan starts after 7 days, or sooner if you hit the trial's AI limit [vendor claim].
- All of the above: [Taplio help: How do I connect my account](https://intercom.help/taplio/en/articles/17749453-how-do-i-connect-my-account-to-taplio) ("Updated over a week ago").
- First generation happens in Write & Schedule → Post builder [vendor claim] — [Taplio help: Post builder](https://intercom.help/taplio/en/articles/17749425-post-builder) ("Updated over 3 weeks ago"):
  - choose "From an idea" or "From a URL" (Article or YouTube);
  - fill in "What is your post about?";
  - pick post types and up to 5 tags;
  - click Generate Posts.
- A 2026 review says the first step is connecting LinkedIn, then onboarding asks about industry and goals [review/anecdote] — [search summary of Taplio reviews](https://aitoolsatlas.ai/tools/taplio/tutorial) (March 2026). This conflicts with the help article, which lists only "what you're there for" and "how did you hear".

**Supergrow** (about 4–6 steps before a useful draft; more if you do the voice setup properly):
- The get-started guide has three steps [vendor claim]:
  - connect LinkedIn ("Approve the permissions via OAuth");
  - "Set up your content writing style", with "at least 10 examples of your own writing";
  - optionally add your profile URL for analytics.
- You then create the first post through PostCast, Post Generator or Repurpose [vendor claim].
- Source: [Supergrow help: Get Started Guide for Individual Users](https://help.supergrow.ai/en/articles/13038523-get-started-guide-for-individual-users) (no date shown).
- A separate article recommends "10-15 of your best posts" for the writing style [vendor claim] — [Supergrow help: Content Writing Style](https://help.supergrow.ai/en/articles/13609869-getting-started-with-content-writing-style).
- A G2 reviewer called it about the simplest, cleanest onboarding they'd had [review/anecdote] — [G2 Supergrow reviews](https://www.g2.com/products/supergrow/reviews) (via search snippet).
- Kleo, a competitor, rated onboarding 4.0/5 and called it "intuitive and well-paced" [review/anecdote] — [Kleo Supergrow review](https://kleo.so/blog/supergrow-review) (2026, no exact date).

**aiCarousels** (0 sign-up screens to start; 2 clicks to generation):
- The landing says "No sign-up needed to start. Just an idea." [observed] — [aicarousels.com](https://www.aicarousels.com).
- The hero CTA "Create a carousel for free" scrolls to an input box. I clicked the sample "Build a personal brand", then Generate [observed].
- The button changed to "Opening the editor…" and a Cloudflare "Verify you are human" widget appeared [observed].
- The app then opened at `/app/#/home` with a generation card running and a second "Quick check: are you human?" modal [observed]. I stopped there.
- The app sidebar shows "Make your first carousel free, no account needed" with a Sign up button [observed].
- Downloading or posting requires Pro [vendor claim] — [aicarousels.com](https://www.aicarousels.com).

**Holo** (paywall, then about 5 onboarding screens, then creation):
- Both landing CTAs ("Try Now", "Try Holo") lead to the pricing page [vendor claim / page structure] — [tryholo.ai](https://tryholo.ai).
- No free plan or trial; a 14-day money-back guarantee [review/anecdote] — [Unite.AI Holo review](https://www.unite.ai/holo-ai-review/) (Janine Heinrichs, 16 June 2026).
- Onboarding steps, per the docs [vendor claim] — [Holo docs: Onboarding](https://docs.tryholo.ai/getting-started/onboarding.md):
  1. "Add your website URL", or "Don't have a website" to enter details by hand.
  2. "Let Holo analyze your brand" ("Give Holo a moment to scan your website").
  3. "Confirm your Brand DNA".
  4. "Choose where you want to grow": Ads, Socials or SEO.
  5. An optional invite-teammates step ("Skip for now").
  6. "All done! … time to start creating!"
- The landing "How it works" lists: 1. Enter your website, 2. Set your goal, 3. Audit + strategy, 4. Launch autopilot, 5. Every month beats the last [observed] — [tryholo.ai](https://tryholo.ai).
- Holo claims it "starts drafting minutes after you paste your URL" [vendor claim] — [tryholo.ai](https://tryholo.ai).

**Canva AI** (requires login; the first result comes from one prompt):
- Logged out, `canva.com/ai/` redirects to "Log in or sign up in seconds" [observed] — [canva.com/ai](https://www.canva.com/ai/).
- After login [vendor claim] — [Canva Help: Generate unique designs instantly with AI](https://www.canva.com/help/using-magic-design/):
  - open Canva AI in the side navigation;
  - describe the design;
  - optionally pick a design type, speak the prompt, or use "+": Upload, Add from Canva, Apply brand, Connect;
  - press Submit.

### Inferences
- [inference] Kely's path is: sign up → URL → brand built (1–3 min) → review brand → idea → 3 questions → 3 variants → pick → edit → slides → export. That is longer than any single analogue. It is closest to Holo's onboarding plus Supergrow's PostCast stuck together.
- [inference] aiCarousels and Taplio both put the input box in the hero. That cuts "landing → first value" to one action. Kely could do the same with a URL field: start the brand build before or while the user signs up.
- [inference] Holo shows a paywall before any output. Its Trustpilot complaints about charges (section 7) suggest this costs trust. Kely should not copy it.

### Gaps
- I could not see any in-app screen past sign-up for Taplio, Supergrow, Holo or Canva, because I created no accounts and the Mobbin connector was paywalled. Screen counts are rebuilt from help articles, not observed.
- I did not review YouTube walkthroughs, so there are no video timestamps.

## 2. What they ask up front vs. what they infer

### Takeaway
- The writers infer voice from existing material: Taplio from your LinkedIn posts, Supergrow from 10+ pasted samples.
- The brand tools infer everything from a website URL (Holo, Canva) and then ask you to confirm it.
- Almost nobody asks about tone or goals as free-form questions. Goals are a single-choice screen (Taplio "what you're there for", Holo "where you want to grow").
- Per post, Supergrow and Taplio ask for structured inputs (topic, key points, angle, CTA, post type, tags). Supergrow's PostCast instead asks adaptive interview questions, which is Kely's three-question idea at greater length.

### Cited Findings
- **Taplio** asks for the goal and the referral source. It infers voice and niche from your LinkedIn profile and past posts through the extension [vendor claim] — [Taplio help: connect account](https://intercom.help/taplio/en/articles/17749453-how-do-i-connect-my-account-to-taplio). Ask Taplio drafts from your past posts and analytics plus the "My Profile" settings; "if results feel off, update your My Profile" [vendor claim] — [Taplio help: Ask Taplio](https://intercom.help/taplio/en/articles/17173288-ask-taplio-formerly-chat-assist).
- **Taplio Post builder** asks for [vendor claim] — [Taplio help: Post builder](https://intercom.help/taplio/en/articles/17749425-post-builder):
  - a topic;
  - one or more post types: Actionable, Storytelling, Thought-provoking, Promotional;
  - up to 5 tags across Format (e.g. Listicles, Concise), Tone (e.g. Assertive, Humorous) and Angle (e.g. Contrarian, Story);
  - an optional "Save tags for future posts".
- **Supergrow** asks up front for LinkedIn OAuth and at least 10 writing samples [vendor claim] — [Supergrow help: Get Started](https://help.supergrow.ai/en/articles/13038523-get-started-guide-for-individual-users).
  - New posters can instead describe how they write or paste a few samples into "Content DNA" (vocabulary, tone, opinions, topics) [vendor claim] — [supergrow.ai](https://www.supergrow.ai).
  - Content DNA is shown "as concentric circles" in Settings [vendor claim] — [Supergrow help: Content DNA](https://help.supergrow.ai/en/articles/13610676-getting-started-with-content-dna).
- **Supergrow Post Generator "from scratch"** asks for a topic, key points, an angle or perspective, and a call to action, then "Activate Content DNA". The audio, YouTube, PDF and article templates ask for takeaways, perspective or target audience [vendor claim] — [Supergrow help: Post Generator](https://help.supergrow.ai/en/articles/13609833-getting-started-with-post-generator).
- **Supergrow PostCast** is an interview with "Alex", an AI interviewer who "asks thoughtful questions" that adapt in real time [vendor claim] — [supergrow.ai/individuals](https://www.supergrow.ai/individuals):
  - session types: topic discussion, follow-up session, or talking through your own writing;
  - length: "10-15 minute conversation" on /individuals and "15-minute AI interview" → "3-5 posts" on the homepage [vendor claim] — [supergrow.ai](https://www.supergrow.ai);
  - Kleo describes a "30-minute AI interview" [review/anecdote] — [Kleo](https://kleo.so/blog/supergrow-review). The sources conflict on length.
  - A Kleo con: "Voice learning captures how you write, not what you know" [review/anecdote] — [Kleo](https://kleo.so/blog/supergrow-review).
- **Holo** asks only for a website URL. It infers Brand DNA in three areas [vendor claim] — [Holo docs: Brand DNA overview](https://docs.tryholo.ai/v2/brand-dna/overview):
  - Brand Identity: name, website, description, language, what the brand does and stands for;
  - Visual identity: colours, logo, font;
  - Voice & audience: tone, communication style, ideal customer, target audience.
- A reviewer says Holo extracts tone, audience pain points, value propositions and colour hex codes [review/anecdote] — [Unite.AI](https://www.unite.ai/holo-ai-review/) (16 June 2026).
- **Canva AI** can take a website URL inside the prompt. It "looks for brand elements like colors, fonts, logos, and imagery", or you apply an existing Brand Kit [vendor claim] — [Canva Help: Generate on-brand designs](https://www.canva.com/help/create-on-brand-designs/).
- **aiCarousels** asks only for an idea. The format chips (Do this, not that; Rookie mistakes; Step by step; Case study; Hot take; More formats) and "Auto writer / Auto theme / Auto length" defaults are visible but optional; the platform defaults to "LinkedIn 4:5" [observed] — [aicarousels.com](https://www.aicarousels.com). Sources (link, PDF, YouTube, text) are Pro [vendor claim] — same page.

### Inferences
- [inference] No analogue builds a full brand (voice, facts, colours, logo, images) from a URL and also asks per-post questions. Holo and Canva extract brand data but don't interview; Supergrow interviews but takes voice from samples, not from a site. This combination is where Kely differs.
- [inference] Supergrow's structured fields (key points, angle, CTA) and Taplio's angle and type tags are the "facts the AI lacks" that Kely's three questions try to get. The analogues get them through form fields or a long interview. A short, targeted set of questions sits between the two.

### Gaps
- I could not find the exact fields of Taplio's "My Profile" screen, or the copy of Supergrow's in-app onboarding screens.

## 3. How they show long generation

### Takeaway
- Most text generation in this category is fast (5–15 s) and documented only as "wait a few seconds", so there are no special loading designs.
- The one rich pattern I observed is aiCarousels for a 30–60 s job: a named task card, skeleton slides, three named stages, a time estimate, a Stop button and "You can keep this tab in the background". It maps directly onto Kely's 1–3 minute steps.
- Supergrow uses a friendly line for the PostCast wait. Holo just says "Give Holo a moment" for the website scan.

### Cited Findings
- **aiCarousels** [observed] — [aicarousels.com app](https://www.aicarousels.com/app/#/home), screenshot `aicarousels-generation-loading.jpg`, 2026-11-21:
  - after Generate, the button reads "Opening the editor…";
  - the app home shows a card titled "Writing your carousel", subtitled "Your ghostwriter is writing for LinkedIn · 4:5", with a **Stop** button;
  - seven numbered placeholder slides (1–7) sit in a row;
  - a stage list reads "Planning the slides / Writing / Laying out";
  - the footer says "Usually 30–60 seconds. You can keep this tab in the background.";
  - the card sits under the greeting "Good evening. What do you want to post?", so the home page stays usable during generation.
- **Taplio Post builder**: "wait a few seconds" [vendor claim] — [Taplio help: Post builder](https://intercom.help/taplio/en/articles/17749425-post-builder). One review measured "roughly 10–15 seconds" per draft [review/anecdote] — [AuthoredUp Taplio review](https://authoredup.com/blog/taplio-review) (published 29 Apr 2026, updated 19 Nov 2026; AuthoredUp is a competitor).
- **Supergrow Post Generator**: "wait 5-10 seconds"; no loading indicator described [vendor claim] — [Supergrow help: Post Generator](https://help.supergrow.ai/en/articles/13609833-getting-started-with-post-generator). The PostCast loading screen reads "Grab a coffee. Your PostCast session is loading." [review/anecdote] — [Kleo](https://kleo.so/blog/supergrow-review).
- **Holo**:
  - website scan: "Give Holo a moment to scan your website"; you are redirected when it finishes; no progress UI described [vendor claim] — [Holo docs: Onboarding](https://docs.tryholo.ai/getting-started/onboarding.md);
  - a reviewer says it "spend[s] a few minutes scanning" [review/anecdote] — [Unite.AI](https://www.unite.ai/holo-ai-review/);
  - the same reviewer says it "can repeat itself or slow down on complex prompts" [review/anecdote] — same source.
- **Canva AI**, on-brand flow: the AI first generates an **outline in the side panel**. You expand and collapse sections to review it, then select Generate [vendor claim] — [Canva Help: on-brand designs](https://www.canva.com/help/create-on-brand-designs/). This is a two-phase pattern: show a cheap plan, then do the expensive render.

### Inferences
- [inference] Kely's 1–3 minute steps are 2–6× longer than the longest wait I saw (aiCarousels, 30–60 s). The aiCarousels pattern is the best template: name the job, show the stages, show skeletons shaped like the output (3 variant cards, N slides), give an honest time range, let the user leave the tab, and offer Stop.
- [inference] Canva's outline-then-generate split could apply to Kely's slides step: show the slide plan (titles per slide) quickly before the slow render. Users then wait for a result they have already approved.

### Gaps
- I could not observe Canva's or Holo's actual loading screens, or whether any product sends a notification or email when a long job finishes.

## 4. How alternatives are presented, and how editing works

### Takeaway
- Variant count is either user-driven (Taplio: one variant per selected post type) or batch-driven (Holo: 6 images, swiped like cards; Canva: up to 8 templates).
- Editing has converged on three tools:
  - a normal editor for direct changes;
  - a chat or "ask AI" box for revisions (Holo's chat editor, aiCarousels' "Ask AI to change anything" with a before/after preview);
  - per-part regenerate or rewrite.
- No analogue I found shows exactly three labelled text variants side by side.

### Cited Findings
- **Taplio Post builder**: "one variation per selected type", so selecting 4 types gives 4 variations. Each variation combines a type, format, tone and angle. Posts are plain text and can be edited, saved as drafts, posted, scheduled or copied [vendor claim] — [Taplio help: Post builder](https://intercom.help/taplio/en/articles/17749425-post-builder). The layout (list or cards) is not documented.
- A separate Taplio hook generator returns 5–10 opening lines (Growth and Pro only) [review/anecdote] — [AuthoredUp](https://authoredup.com/blog/taplio-review).
- **Supergrow**:
  - Post Generator returns "a formatted post" with a "Regenerate" option to "get alternative versions to compare or combine" [vendor claim] — [Supergrow help: Post Generator](https://help.supergrow.ai/en/articles/13609833-getting-started-with-post-generator);
  - PostCast yields 3–5 drafts per session [vendor claim] — [supergrow.ai](https://www.supergrow.ai);
  - "Post Score" rates each draft for performance and authenticity, suggests fixes for the weakest lines, and offers a rewrite [vendor claim] — same page;
  - drafts move across a Kanban board (draft → review → approved → scheduled) [vendor claim] — same page.
- **aiCarousels**:
  - the result opens in an editor where you can change anything [vendor claim] — [aicarousels.com](https://www.aicarousels.com);
  - AI tools: rewrite and shorten text; captions with refine options (stronger hook, question, translation); "Ask AI to change anything" per slide "with a before-and-after preview"; smart text fit [vendor claim] — same page;
  - 19 "ghostwriters" that "show a before and after on every rewrite, and you can switch writers in one click" [observed] — [aicarousels.com app home](https://www.aicarousels.com/app/#/home).
- **Holo**:
  - "Create Swipes": the reviewer asked for a batch of 6 images (1 credit each). You swipe left to discard and right to save to the library [review/anecdote] — [Unite.AI](https://www.unite.ai/holo-ai-review/) (16 June 2026);
  - editing goes through More Options → Edit, a "Conversational Chat Editor" (e.g. "Make the headline punchier") [review/anecdote] — same source;
  - to fix one bad effect in a video, the reviewer had to regenerate the whole video [review/anecdote] — same source;
  - the landing promises "approve, edit, or regenerate with 1 click" and "Nothing ships without your yes" [vendor claim] — [tryholo.ai](https://tryholo.ai).
- **Canva AI**:
  - "You will see up to eight templates in the results"; you can Edit in the editor, Download, or enter another prompt [vendor claim] — [Canva Help: Generate unique designs](https://www.canva.com/help/using-magic-design/);
  - on the homepage you can preview a result via the more icon ("Preview this template" → "Customize this template") [vendor claim] — same page.
- **Predis.ai** (now an ad generator) claims inline edits where you "swap a hook or regenerate specific parts, then keep the versions you like" [vendor claim] — [predis.ai](https://predis.ai).

### Inferences
- [inference] Taplio ties each variant to a named angle (Actionable, Storytelling and so on). That makes a choice between variants a choice of intent rather than of wording. Kely's three variants should carry a short label for how each differs, so picking one is quick.
- [inference] The before/after preview on AI rewrites (aiCarousels) handles the "did the AI wreck my text?" worry. It is worth copying in Kely's edit step.
- [inference] Holo's "regenerate the whole video to fix one effect" complaint argues for per-slide regenerate and edit in Kely's slides step, not a full rerun.

### Gaps
- Whether Taplio shows variants as a list or as cards; Supergrow's variant count per generation; Canva's results-grid layout. I saw none of these without an account.

## 5. Brand and visual style handling, and review of generated visuals

### Takeaway
- Brand kits (colours, fonts, logo) are standard but usually paid (aiCarousels Pro, Supergrow teams).
- Only Holo and Canva extract a brand from a URL. Both warn that extraction is "best effort" and ask the user to review it.
- Canva states the key risk plainly: website images are often not extracted, so designs fall back to AI or stock images and feel off-brand. Holo's users report the same failure with product images.

### Cited Findings
- **Holo**:
  - Brand DNA covers Brand Identity, Visual identity (colours, logo, font) and Voice & audience; users can "add or edit your brand colors" and upload or replace the logo [vendor claim] — [Holo docs: Brand DNA overview](https://docs.tryholo.ai/v2/brand-dna/overview);
  - imported info "may be incomplete, outdated, or interpreted incorrectly", so review it [vendor claim] — same source;
  - a reviewer found it "remarkably accurate" on language but advises adjusting colour palettes and fonts by hand [review/anecdote] — [Unite.AI](https://www.unite.ai/holo-ai-review/);
  - you can save up to 10 brand profiles [review/anecdote] — same source.
- **Holo user complaints** [review/anecdote] — [Trustpilot: tryholo.ai](https://www.trustpilot.com/review/tryholo.ai) (4.4 from 1,312 reviews):
  - it "changes the product images, or ads items that you don't actually sell" (17 Nov 2026);
  - it sometimes creates its own images instead of using the brand's (11 Nov 2026).
  - In the Unite.AI test, generated images showed the wrong product flavour (Crisp Apple instead of the requested Raspberry Sherbet) [review/anecdote] — [Unite.AI](https://www.unite.ai/holo-ai-review/).
- **Canva AI** [vendor claim] — [Canva Help: Generate on-brand designs](https://www.canva.com/help/create-on-brand-designs/):
  - URL extraction looks for colours, fonts, logos and imagery, "on a best-effort basis";
  - it fails on sites behind sign-in or anti-bot protection;
  - some custom fonts get replaced with a similar font;
  - "some images from your website may not be extracted or used… generated designs may use AI-generated or stock images instead. This can particularly affect visual and product-led brands";
  - if the URL matches an existing Brand Kit, Canva redirects you to that kit;
  - Brand Templates (layouts plus locks) give the most consistent results, and Canva AI is "gradually rolling out and isn't currently available for personal Brand Kits".
- **aiCarousels** [vendor claim] — [aicarousels.com](https://www.aicarousels.com):
  - brand kits save colours, fonts, logo and writer voice (Pro);
  - a slide signature carries your avatar and name;
  - 95 themes, 304 layouts, 20+ formats;
  - AI pictures "in your theme's style" (Pro).
  - The app sidebar groups "Your style": Brand kits, Themes, Ghostwriters, Characters [observed] — [aicarousels.com app](https://www.aicarousels.com/app/#/home).
- **Supergrow carousels**:
  - template library with bold typographic, clean professional and tweet-style layouts [review/anecdote] — [Kleo](https://kleo.so/blog/supergrow-review);
  - team accounts get a brand kit (colours, logo, fonts) applied automatically [review/anecdote] — same source;
  - Kleo notes heavily custom design may still need Canva [review/anecdote] — same source.
- **Taplio** has no dedicated carousel maker on the landing; it mentions carousel ideas and scheduling carousels [vendor claim] — [taplio.com](https://taplio.com). Trustpilot reviews don't mention carousels [review/anecdote] — [Trustpilot: taplio.com](https://www.trustpilot.com/review/taplio.com).
- A 3-year-old aiCarousels Product Hunt review: after subscribing, "the branded style of my carousel was saved, but the text was lost" [review/anecdote] — [Product Hunt: aiCarousels reviews](https://www.producthunt.com/products/aicarousels-com/reviews). The material is old; v4.0 launched 12 Nov 2025 — [Product Hunt launches](https://www.producthunt.com/products/aicarousels-com/launches).

### Inferences
- [inference] Kely's brand review screen is justified by both Holo and Canva, the two products that do URL extraction. The review should cover images most of all: let the user see the extracted images and reject or replace them, because image swaps are the most visible failure.
- [inference] For Kely's "with pictures" option, Holo's "invented products" complaint suggests real site images should be preferred over generated ones. The UI should mark any generated image as generated.

### Gaps
- I did not observe the Holo Brand DNA screen or Canva's extracted-brand preview ("Review the extracted brand elements before generating" is mentioned, but the UI isn't shown).

## 6. What the landing's first screen shows

### Takeaway
- The LinkedIn writers lead with an outcome headline and a "your voice" promise.
- The two best-converting-looking heroes put a working input box above the fold: Taplio's prompt box with suggestion chips, and aiCarousels' idea box with format chips and "Free, no sign-up".
- Holo sells autopilot with a 3D illustration and metric chips; its CTA leads to pricing.
- Canva leads with a generic "What will you design today?" and an icon collage.
- Free trials are 7 days (Taplio, Supergrow). aiCarousels offers a free try; Holo has none.

### Cited Findings
- **Taplio** [observed] — [taplio.com](https://taplio.com), `taplio-landing-hero.jpg`:
  - headline: "Let AI help you write your next viral LinkedIn post with Taplio";
  - sub-headline: "Describe you'd like to say. Taplio's AI, trained on 3 million+ posts, helps you turn it into a scroll-stopping post in your voice, ready to schedule." (typo as shown);
  - visual: a prompt box ("Write a post", "Image" button, send arrow) with chips: "Turn my newsletter into a post", "Write a contrarian hook about sales", "A story about my biggest failure";
  - nav CTA "Start free trial"; banner "Ask Taplio is now live. See how it works".
  - A text fetch the same day returned a different headline, "Let AI create your next viral LinkedIn post with Taplio", which may be an A/B variant or a cached copy [observed].
  - Trial terms: "7-day free trial • Cancel anytime • 30 day money-back"; no price on the landing [vendor claim].
- **Supergrow** [observed] — [supergrow.ai](https://www.supergrow.ai), `supergrow-landing-hero.jpg`:
  - headline: "Turn expertise into influence on LinkedIn®";
  - sub-headline: "AI-powered content that captures your real voice, whether you're growing your own personal brand or building your team's.";
  - visual: no product shot above the fold. Two audience cards, "FOR INDIVIDUALS · Build your personal brand" (CTA "Start 7-day free trial") and "FOR TEAMS · Get your team posting" (CTA "Book a demo"), plus "Best for" chips (Founders, Consultants, Sales leaders, Creators);
  - nav CTA "Get started free"; a BFCM banner (50% off annual, code BF50, ends 5 Dec).
  - Pricing: Pro $39/mo ($31 annual), Teams $199/mo [vendor claim].
- **aiCarousels** [observed] — [aicarousels.com](https://www.aicarousels.com), `aicarousels-landing-hero.jpg` and `aicarousels-landing-input-box.jpg`:
  - eyebrow: "Carousel Maker & Generator for LinkedIn, Instagram & TikTok";
  - headline: "The fastest way to create social media carousels.";
  - side text: "Turn anything into a carousel in seconds: an idea, a link, a PDF or a YouTube video. An AI ghostwriter writes every slide in your voice, and the design is done for you.";
  - CTAs "Create a carousel for free" and "See how it works"; microcopy "No sign-up needed to start. Just an idea."; a Forbes "must-try AI tool" badge;
  - visual: a fan of real example carousel covers above a live input box ("Enter your idea", "+ Add source [Pro]", "Free, no sign-up", format chips, "LinkedIn 4:5", "Generate", "Try an idea" chips).
  - Pricing: Pro $10/mo, Team $39/mo, Lifetime $99 using your own OpenAI key [vendor claim].
- **Holo** [observed] — [tryholo.ai](https://tryholo.ai), `holo-landing-hero.jpg`:
  - rating chip: "4.6/5 from 4,268 customers";
  - headline: "Your Marketing Department. One Hire.";
  - sub-headline: "Paste your website - Holo plans, writes, and publishes your ads, socials, emails, and SEO every day. You just tap approve.";
  - CTA "Try Holo" (nav "Try Now"); trust lines "Private and secure / Your data stays yours" and "24/7 support / A real human, anytime";
  - visual: a dark 3D illustration of robots at a conveyor "factory", with stat chips "Socials 30+ posts a month", "Ads 3.2× average ROAS", "Emails 38% open rates", "SEO +156% organic clicks";
  - on load, a "BLACK FRIDAY SPECIAL / You've Got a Surprise! / Scratch Here" scratch-card popup and a cookie banner.
  - The pricing page shows a "founding-member price" with no figures on the landing [vendor claim]. Third-party price claims conflict ($12/mo on [Slashdot](https://slashdot.org/software/p/Holo/) vs $39/mo on [websites2know](https://websites2know.com/holo-ai-review/)).
  - Holo is no longer a social-post tool. It now positions as an autopilot marketing department (ads, social, email, SEO).
- **Canva** [observed] — [canva.com](https://www.canva.com/), `canva-landing-hero.jpg`:
  - headline: "What will you design today?";
  - sub-headline: "Make AI-powered social posts, videos, presentations, and more with Canva.";
  - CTA "Start designing"; nav Sign up / Log in;
  - visual: a purple-to-cyan gradient with floating feature icons (text, photo, heart, audio, colour, code). No product shot or output example above the fold.
- **Predis.ai** (checked, not torn down) has pivoted to ads [observed via text fetch] — [predis.ai](https://predis.ai):
  - headline "The AI Ad Generator for Video Ads, UGC, & Image Ads";
  - CTA "Create Your First Ad for Free";
  - "Loved by 6.4M+ Users"; from $19/mo.

### Inferences
- [inference] The heroes that show the input (Taplio, aiCarousels) state the job in the box itself. For Kely, a hero with "Paste your website" as a working field, plus a fan of real exported slides from real brands, would combine the two strongest patterns seen here. Holo has the right copy ("Paste your website") but a CTA that goes to pricing.
- [inference] "In your voice" or "your real voice" appears in the Taplio, Supergrow and aiCarousels hero copy, so it no longer sets anyone apart. Kely's specificity claim ("from your website, with your facts") is the differentiator.

### Gaps
- Pricing pages were not opened one by one. Prices above come from the landing text or third parties and should be rechecked.

## 7. What works and what to avoid (user evidence)

### Takeaway
- **The most common complaint across the category is generic output that needs heavy editing.** It shows up for Taplio and Holo, and Kleo flags a related limit in Supergrow.
- **Second: trials and billing.** Users report surprise renewals (Taplio) and a charge on a free plan (Holo).
- **What users praise:** simple onboarding (Supergrow, Holo), fast drafts, a polished editor (aiCarousels), and the interview format (Supergrow's PostCast scores highest in Kleo's test).
- **On-brand visuals often break through image substitution.**

### Cited Findings
- **Taplio Trustpilot**: 3.8 from 22 reviews, split 45% five-star and 45% one-star [review/anecdote] — [Trustpilot: taplio.com](https://www.trustpilot.com/review/taplio.com):
  - "I could not get relevant posts." (14 Apr 2025);
  - "The UI is unintuitive and full of glitches." (23 Sep 2025);
  - on billing, "they just rebill your card" (27 Mar 2026) and "That is quite sneaky." (18 Jun 2026);
  - praise: "the body is usually spot on" (6 Nov 2026) and support "is amazing" (2 Oct 2026).
- **Taplio output and pricing** [review/anecdote] — [AuthoredUp](https://authoredup.com/blog/taplio-review) (competitor; updated 19 Nov 2026):
  - output "requires significant editing to sound authentic";
  - voice training "reduces but doesn't eliminate the generic quality";
  - the $39 Starter has no AI writing, so the effective entry price is $69/mo.
- **Category-wide** [review/anecdote, competitor source] — [ContentIn: Taplio reviews](https://contentin.io/blog/taplio-reviews/) (21 Apr 2026): users report spending 15–30 minutes editing each AI post.
- **Holo Trustpilot**: 4.4 from 1,312 reviews [review/anecdote] — [Trustpilot: tryholo.ai](https://www.trustpilot.com/review/tryholo.ai):
  - "Very poor content quality, I get better results with ChatGPT." (19 Nov 2026);
  - "Very generic." (20 Nov 2026);
  - "Charged $248.88 with no warning" while on a free plan (16 Nov 2026);
  - credits run out fast, and testing spends credits, which affects refund eligibility;
  - praise: "easy set up and good quality content being created" (19 Nov 2026).
  - Caveats: Trustpilot notes Holo invites reviews; many 5-star reviews are short and generic with templated replies.
  - Refund rule: within 14 days and under 35 content pieces [review/anecdote] — [blocksentient](https://blocksentient.com/review/holo-ai).
- **Holo cons from hands-on testing**: inconsistent output that needs editing; limited design control and "no fully editable design files"; overwhelming feature count [review/anecdote] — [Unite.AI](https://www.unite.ai/holo-ai-review/) (16 June 2026; Unite.AI discloses affiliate compensation).
- **Supergrow**:
  - Kleo scores: PostCast 4.6, AI generation 4.2, Carousel maker 4.0, Onboarding 4.0, Analytics 2.5 [review/anecdote] — [Kleo](https://kleo.so/blog/supergrow-review) (competitor);
  - pros: PostCast turns a conversation into a week of content; a 7-day trial with no card;
  - cons: thin analytics, LinkedIn only, the Starter plan caps PostCast at 2 sessions.
- **aiCarousels**: 5.0 from 11 reviews on Product Hunt, mostly about 3 years old [review/anecdote] — [Product Hunt](https://www.producthunt.com/products/aicarousels-com/reviews):
  - "The editor is so slick and sophisticated.";
  - a user asked for "generate from content" with their own text, which the maker says may "slightly modify wording";
  - G2 has 4 reviews at 5.0 ("easy to create decent-looking carousel posts without needing any design skills") — [G2](https://www.g2.com/products/aicarousles-ab-aicarousels/reviews);
  - Trustpilot shows 4.0 from 41 reviews — [Trustpilot DE](https://de.trustpilot.com/review/aicarousels.com).
- **Reddit**: I found no first-hand threads. A second-hand roundup says Reddit commenters spot formulaic openers as AI, and treat Taplio as worth it only for daily posters [review/anecdote, secondary] — [wildandfreetools roundup](https://wildandfreetools.com/blog/reddit-best-ai-linkedin-post-generator-2026/).

### Inferences
- [inference] **Worth copying:**
  - a live input above the fold;
  - fast first value without an account (aiCarousels);
  - an interview-style intake that pulls out the user's facts, not just their style (Supergrow PostCast; Kleo's "how you write, not what you know" critique is exactly what Kely's questions answer);
  - stage-based loading with a time range and permission to leave (aiCarousels);
  - before/after on AI rewrites;
  - per-part regenerate;
  - variants labelled by angle (Taplio).
- [inference] **To avoid:**
  - a paywall before any output (Holo);
  - trials that rebill without a clear warning (Taplio, Holo);
  - credit systems that charge for exploring;
  - generated images that replace the brand's real products (Holo, Canva's own warning);
  - generic "in your voice" claims the output can't back up.

### Gaps
- No first-hand Reddit threads were found.
- G2 pages were seen only through search snippets.
- Review counts for Supergrow on Product Hunt (1) and aiCarousels on G2 (4) are too small to rely on.
- Typefully, Buffer AI Assistant, Contentdrips and PostNitro were not torn down in this pass.
