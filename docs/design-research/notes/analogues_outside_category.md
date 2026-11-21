# Analogues outside the social-post category: calm creation flows for Kely

Scope: products outside social posting that handle "short input → AI asks or plans → long generation → choose and refine → export" calmly. I covered four in depth and one more briefly:

- **Gamma**: outline check before a long generation, theme chosen up front, edits per card.
- **Midjourney web**: several variants side by side, then vary, remix or upscale.
- **Granola**: calm AI that builds on the user's own input and marks what the AI wrote.
- **Perplexity**: sources and visible steps for AI text.
- **ChatGPT Canvas** (brief): inline AI editing of a selection.
- Krea's landing appears once, as an example of what to avoid.

Method and limits:
- The Mobbin connector (search_flows/search_screens) returned "Mobbin MCP requires a paid plan", so no Mobbin screen IDs are cited.
- Landing pages were observed directly in a headless Chrome session, with no login or sign-up. Screenshots are saved to `/Users/robertgizelo/Documents/projects/kely/output/design-research/analogues/`: `gamma-landing.png`, `granola-landing.png`, `perplexity-landing.png`, `krea-landing.png`, `midjourney-explore.png`.
- In-app flows behind login could not be observed. They come from vendor docs, vendor guides, third-party teardowns and one YouTube tutorial (via a timestamped transcript summary).
- Labels: [observed] = seen by me on 2026-11-21; [vendor claim]; [review/anecdote]; [inference].

## Gamma: plan (outline) check before long generation, theme up front, card-level iteration

### Takeaway
Gamma splits generation into a cheap, editable outline and an expensive designed deck, and asks for the visual direction before the expensive step. That is the clearest public model for Kely's "three questions → variants → slides" sequence. Its landing, by contrast, is loud and promotional (deep blue gradient, floating jellyfish), not calm. Borrow the flow, not the marketing.

### Cited Findings
**1. Path from landing to first result**
- Sign-up, then onboarding questions about purpose (personal, professional or educational), type of work, intended tasks and how you heard about Gamma. The reviewer found this longer than expected [review/anecdote]. Source: [Techpoint Africa, "I tested Gamma AI for 10 days", 2025-08-25](https://techpoint.africa/guide/i-tested-gamma-ai-for-10-days/).
- The entry choices are "Paste in text", "Generate" and "Import file or URL". Next come the content type (Presentation / Webpage / Document / Social), slide count and language, a short prompt, then "Generate Outline". You edit the outline, set theme and content, then click "Generate" [review/anecdote]. Source: same review.
- Gamma frames three ways in: "Generate from a short prompt when you're starting fresh, Paste when you have existing text or notes to reorganize, and Import when you have a full source file — a Word doc, PDF, spreadsheet, existing slide deck, or even a URL" [vendor claim]. Source: [Gamma guide, "How to Get the Most Out of Gamma's AI Workflow", undated, accessed 2026-11-21](https://gamma.app/explore/content/guides/how-to-get-the-most-out-of-gammas-ai-workflow).
- Outline-screen controls in a walkthrough video [review/anecdote], from [Toolysto, "Gamma App Tutorial for Beginners 2025" (YouTube)](https://www.youtube.com/watch?v=GZqvBCr9Snk) via the [ReadRay transcript summary, accessed 2026-11-21](https://readray.ai/en/notes/gamma-ai-20251101/gamma-app-tutorial-beginners-2025):
  - card count set to 7 [03:13–03:19], and the outline then matches that count [06:01];
  - format: presentation, web page, document or social [02:52–03:00];
  - "the amount of text per card", where the presenter recommends "brief" [08:05–08:24];
  - image source, default "AI images", plus stock, web, illustrations, GIFs and placeholders [08:24–08:54];
  - theme picker via "view more" then "select theme" [07:40–07:57].
- The API exposes the same knobs. `textOptions.amount` takes brief / medium / detailed / extensive (default medium), and one `\n---\n` equals one card break [vendor claim]. Source: [Gamma developer docs, "Generate API parameters explained", accessed 2026-11-21](https://developers.gamma.app/docs/generate-api-parameters-explained).
- Audience, tone, amount of text, image source and art style apply to the whole deck [vendor claim]. Source: [Gamma Help, "What are cards in Gamma and how do they work", accessed 2026-11-21](https://help.gamma.app/en/articles/11016396-what-are-cards-in-gamma-and-how-do-they-work).

**2. How long generation is shown**
- Vendor framing of the outline step: "Treat the outline as the most important step… it's far easier to reorder or rewrite an outline than to rework six finished slides later." The Gamma Agent can "restructure sections, expand a thin point, or simplify" the outline [vendor claim]. Source: [Gamma guide, accessed 2026-11-21](https://gamma.app/explore/content/guides/how-to-get-the-most-out-of-gammas-ai-workflow).
- In the tutorial, the outline phase shows "building the outlines" [06:01] and the deck phase shows "it is now generating" with a loading state [09:44–09:52]. The summary does not say whether cards stream in [review/anecdote]. Source: [ReadRay/Toolysto](https://readray.ai/en/notes/gamma-ai-20251101/gamma-app-tutorial-beginners-2025).
- Timing:
  - Outline "within seconds or under a minute"; full deck about 40 seconds [review/anecdote]. Source: [Techpoint Africa, 2025-08-25](https://techpoint.africa/guide/i-tested-gamma-ai-for-10-days/).
  - Gamma itself claims "around 30 to 60 seconds" for a full deck [vendor claim]. Source: [Gamma guides index, accessed 2026-11-21](https://gamma.app/explore/content/guides/gamma-ai-instant-presentations).
- Editing the outline before generation costs no credits [review/anecdote, third-party]. Source: [MindStudio blog, accessed 2026-11-21](https://www.mindstudio.ai/blog/how-to-build-professional-presentation-gamma-under-5-minutes-step-by-step).

**3. Alternatives and editing**
- Gamma's vendor guidance is to iterate per card rather than regenerate the whole deck: "click into that card directly and regenerate just its content, or point the Gamma Agent at it specifically — 'only update slide 6'". It also says "You can lock in messaging that's working while you keep experimenting with a slide that isn't" [vendor claim]. Source: [Gamma guide](https://gamma.app/explore/content/guides/how-to-get-the-most-out-of-gammas-ai-workflow).
- Editing tools seen in the tutorial [review/anecdote]. Source: [ReadRay/Toolysto](https://readray.ai/en/notes/gamma-ai-20251101/gamma-app-tutorial-beginners-2025).
  - "edit with AI" on highlighted text, with options like "more condensed text" and "more engaging" [21:15–21:30].
  - "try more layouts" [26:06].
  - "add card with AI", which costs 5 credits [25:24–25:52].
  - Undo after a bad AI edit [20:17–21:09, 24:04–24:30].
- "Shuffle Theme" gives a one-click redesign. Export goes to PDF, PNG or PowerPoint, or you can "Present" [review/anecdote]. Source: [Techpoint Africa](https://techpoint.africa/guide/i-tested-gamma-ai-for-10-days/).
- When the agent changes things, "Gamma shows you the diff first" [review/anecdote, third-party]. Source: [MindStudio blog](https://www.mindstudio.ai/blog/how-to-build-professional-presentation-gamma-under-5-minutes-step-by-step).

**4. Sources and trust**
- I found nothing on source attribution in generated decks. Trust rests on the outline review and the diff/undo controls above. See Gaps.

**5. Landing first screen [observed 2026-11-21, `gamma-landing.png`, https://gamma.app]**
- H1: "Visual storytelling without limits."
- Subhead: "Gamma is the visual communication platform for presentations, documents, and more, with an expert AI agent that knows your goals."
- CTA: "Start for free", once in the hero and once in the nav. The nav also has Products / Solutions / About / Pricing / Login.
- Visual: a saturated blue night-sky gradient with stars and two 3D jellyfish. Below the fold line sits a row of four real-looking output cards:
  - "Being Present is a power move." with a chameleon photo;
  - "73% of Sorbet members…";
  - "Combined Ratio Trend", a chart;
  - an "Iris" product card.
- Section H2s: "We rebuilt how Gamma thinks, designs, and edits."; "One idea, every format, all in your brand style."; "Join our community of 100+ million users".
- A cookie banner ("Reject All" / "ACCEPT") covers the lower-left output cards on first load.

**6. Visual language [observed]**
- H1 is a custom geometric sans ("ESBuild"), 72px, white on a deep blue gradient. Pill-shaped CTA buttons.
- The output samples are diverse and editorial: serif, script and big-number layouts. They prove range, not calm.
- Tone of copy is aspirational ("without limits", "creative partner").

### Inferences
- [inference] The outline step maps onto Kely's post flow. Kely's "three questions" play the role of Gamma's prompt-plus-settings. Kely could add a cheap "plan" checkpoint before the 1–3 minute variant generation: angle, hook, the three key points, slide count. The user edits it in seconds, so the long wait lands on something they already agreed to.
- [inference] Ask for the visual direction before the expensive render, not after. Gamma sets theme, text density and image source before generating. For Kely the brand is already set, so slide count and text density per slide are the questions that belong before the slides render.
- [inference] Iteration should be per slide and per paragraph ("only update slide 3"), not a full regenerate. A full regenerate loses what the user liked.
- [inference] Avoid: Gamma's long onboarding questionnaire, which a reviewer called longer than expected. Also avoid its loud marketing gradient. A calm Kely landing should show real output cards (Gamma's below-the-fold row) without the spectacle.

### Gaps
- I could not confirm from a primary or timestamped source whether Gamma streams cards into view one by one during deck generation, or whether it shows a progress count or a stop button. The tutorial summary mentions only a loading state. Verifying needs a logged-in session, which was out of scope.
- No official help-center article on the outline screen was found. The help.gamma.app article I tried covered export instead.
- Whether you can leave during generation, and whether Gamma notifies you when it finishes, is not documented in any source found.

## Midjourney web (variants grid) — with Krea as a contrast

### Takeaway
Midjourney's web app treats generation as a **creation feed**: you "watch your images generate in real-time". Every result keeps its prompt beside it. Each image carries a few verbs: Vary Subtle/Strong, Remix, Upscale, Editor. Its public front door is a gallery of output, not marketing. Krea, in the same category, opens with a countdown discount modal: the opposite of calm.

### Cited Findings
**1. Path to first result**
- No marketing hero. Visiting midjourney.com/explore lands on an "Explore" gallery titled "Top month" with Images / Videos tabs. The prompt bar at the top reads "Log in to start creating…". The left nav lists Explore, Create, Edit, Organize; "AESTHETICS": Personalize, Moodboards; "COMMUNITY": Surveys; then Help, Updates, Light mode, Log in, Sign up [observed 2026-11-21, `midjourney-explore.png`, https://www.midjourney.com/explore].
- Prompting: "The Imagine bar is where you type your prompts. Hit the send button or press enter…". "Hold Ctrl (or Cmd on Mac) and hit Enter. This runs your prompt and keeps the text in the Imagine bar". Defaults such as aspect ratio, model, stylize, weirdness and variety live in a settings menu, not in the main input [vendor claim]. Source: [Midjourney Docs, "Creating on Web", accessed 2026-11-21](https://docs.midjourney.com/hc/en-us/articles/33390732264589-Creating-on-Web).

**2. How generation is shown**
- "the Create page is where you can watch your images come to life right in front of your eyes". In the creation feed "you can watch your images generate in real-time and revisit all your finished creations" [vendor claim]. Source: [Midjourney Docs, "Creating on Web"](https://docs.midjourney.com/hc/en-us/articles/33390732264589-Creating-on-Web).
- The Explore page loaded with plain grey skeleton tiles in a 4-column grid before images arrived [observed, `midjourney-explore.png`].
- The feed keeps history: generation is a running log you return to, not a blocking modal [vendor claim, same source].

**3. Alternatives and editing**
- Hovering an image shows shortcuts to "trash", "like", "create subtle or strong variations", or "create a video". "To the right of the images, you'll see the prompt text, parameters, and reference images that were used" [vendor claim]. Source: [Creating on Web](https://docs.midjourney.com/hc/en-us/articles/33390732264589-Creating-on-Web).
- Prompt-side shortcuts: "rerun the same prompt immediately", "use the prompt text and images for a new creation", "Run batch as HD" [vendor claim]. Source: same.
- Variations come in two named strengths [vendor claim]. Source: [Midjourney Docs, "Variations", accessed 2026-11-21](https://docs.midjourney.com/hc/en-us/articles/32692978437005-Variations).
  - "Subtle variations make small, detailed changes… perfect when you like the overall image but want to tweak small areas".
  - "Strong variations more significantly change your image while keeping the main theme intact".
- Remix also comes as Subtle or Strong. It puts the original prompt back in the Imagine bar with a "Remix" label, and a "Reset Prompt" button reverts the prompt. "Editor" bundles Pan, Zoom Out, Remix and Vary Region [vendor claim]. Source: [Midjourney Docs, "Remix", accessed 2026-11-21](https://docs.midjourney.com/hc/en-us/articles/32799074515213-Remix).

**4. Sources and trust**
- Not applicable to image output. The trust device is provenance of the prompt: the exact prompt, parameters and references are shown next to every result [vendor claim, Creating on Web].

**5. Landing first screen**
- Midjourney: see 1. The gallery of community output is the landing [observed].
- Krea, as contrast [observed 2026-11-21, `krea-landing.png`, https://www.krea.ai]:
  - Page background rgb(16,16,16).
  - A full-screen modal reads "LIMITED TIME OFFER / The best Seedance 2.5 price on the market / Plus up to 70% off yearly plans… / UP TO 75% OFF on Seedance 2.5 / Ends in 16 HOURS 18 MINUTES 15 SECONDS / Claim offer".
  - A banner repeats "70% OFF… EXPIRES 16 HRS 18 MINS".
  - Section headings behind the modal include "Introducing Krea 3", "Krea Agent", "Product Photoshoot".

**6. Visual language [observed]**
- Midjourney: light theme, near-white background, a single warm-red accent on the active nav item and "Sign up". Sans-serif UI, large tiles, little chrome.
- Krea: dark, neon, a timer countdown. A scarcity-pressure pattern.

### Inferences
- [inference] Kely's three text variants are the analogue of the grid. Midjourney's lesson is that each variant needs a few precise verbs: "keep this, change a little" (Subtle) or "same idea, new take" (Strong). A single "regenerate" is not enough. For Kely: "Tighter", "Different angle", plus edit-by-hand. The source prompt (the user's idea plus their answers to the three questions) should stay visible beside the variants.
- [inference] A creation feed or history beats a blocking spinner for multi-minute jobs. Results land in a list the user can leave and return to. That fits Kely's 1–3 minute steps.
- [inference] Plain skeleton tiles in the final grid shape are calmer than animated spinners. For Kely that means three column-shaped placeholders for the variants, or six 4:5 placeholders for the slides.
- [inference] Avoid: Krea's countdown modal and discount banners on first visit. Also avoid parameter-heavy settings (stylize/weird/chaos) in the main path. Midjourney hides them behind a settings icon, and Kely should hide any equivalent too.

### Gaps
- Midjourney's current default batch size per prompt on web (historically 4 images) is not stated in the docs pages I read, so I don't claim a number.
- The real-time render style (progressive denoise preview vs percentage) is described only as "watch your images generate in real-time", with no detail.

## Granola: calm AI that builds on the user's own notes and marks AI text

### Takeaway
Granola is the strongest reference for calm. The user's own rough input stays primary, and the AI "enhances" it. The UI states visually which text is the user's and which is the AI's. Each AI line links back to its evidence. The team hides powerful features on purpose and measures design against "calm". Its landing shows the product itself, with editorial serif type on white.

### Cited Findings
**1. Path to first result**
- Landing CTA "Download for free ↓" with "Available for macOS, Windows, iOS, Android" [observed 2026-11-21, `granola-landing.png`, https://www.granola.ai].
- "In Granola, the point of writing notes is to point the AI at what's important… First off, you don't need to write a thing" [vendor claim]. Source: [Granola blog, "Introducing Granola", 2024-05-22](https://granola.ai/blog/announcement).
- When the call ends or transcription stops, "it automatically generates summarized notes for your meeting" [vendor claim]. Source: [Granola Docs, "AI-enhanced notes", accessed 2026-11-21](https://docs.granola.ai/help-center/taking-notes/ai-enhanced-notes).

**2. How generation and waiting are shown**
- Real-time transcription lets Granola "generate notes as soon as the meeting ends", so users don't wait for processing. The team considered hiding the transcript but kept it, partly because it is "very comforting to see the transcript come in real-time" [vendor claim, co-founder Sam Stephenson]. Source: [The Cognitive Revolution, "Calm AI for Crazy Days", 2026-04-08](https://www.cognitiverevolution.ai/calm-ai-for-crazy-days-inside-granola-s-design-philosophy-with-co-founder-sam-stephenson/).
- Attention budget: during a meeting users have about "2% of your attention", so the UI must stay out of the way. In chat they have more attention, so the team can "afford to throw more stuff at you" [vendor claim]. Source: same.
- Hero mock: a notes window titled "Q3 GTM sync", with "Today" and "4" (attendees) chips. The user's typed lines read "confirm ICP alignment", "Deal stalls - sales input", "Q3 messagin|" (live cursor). A single "Transcribing" pill with an audio-level icon is the only progress signal [observed, `granola-landing.png`].

**3. Alternatives and editing**
- Regeneration is quiet: "Switch to a different template that better fits the meeting" or "Regenerate with the same template using the 🔁 button in the template picker". Edits to one note "apply only to that note" [vendor claim]. Source: [Granola Docs, "AI-enhanced notes"](https://docs.granola.ai/help-center/taking-notes/ai-enhanced-notes).
- Templates are "way too hidden", deliberately: "Most users shouldn't have to think about it." Additions to the core notepad must "pass a really high bar" [vendor claim]. Source: [Cognitive Revolution, 2026-04-08](https://www.cognitiverevolution.ai/calm-ai-for-crazy-days-inside-granola-s-design-philosophy-with-co-founder-sam-stephenson/).

**4. Sources and trust**
- Granola's 2024 launch post says "everything from you is in black, everything else is in gray", so users can tell what the AI added [vendor claim]. Source: [Granola blog, 2024-05-22](https://granola.ai/blog/announcement).
  - Conflict: the current docs say only "Points tied to your own private notes appear highlighted in black" and don't mention grey. The exact colour scheme may have changed since launch. Source: [Granola Docs, accessed 2026-11-21](https://docs.granola.ai/help-center/taking-notes/ai-enhanced-notes).
- Evidence link per line: "Click the magnifying glass beside a line to jump to the matching spot in the transcript or your private notes" [vendor claim]. Source: same docs.
- "Granola defaults to private for everything" [vendor claim]. Source: [Cognitive Revolution](https://www.cognitiverevolution.ai/calm-ai-for-crazy-days-inside-granola-s-design-philosophy-with-co-founder-sam-stephenson/).

**5. Landing first screen [observed 2026-11-21, https://www.granola.ai]**
- Announcement pill: "New · Voice typing by Granola →".
- H1: "The AI notepad for back-to-back meetings".
- Subhead: "Notes, actions and memory. Without a meeting bot."
- CTA: one dark olive pill "Download for free ↓". The nav has "Talk to sales" and "Download".
- Visual: the actual product window (the notepad mock above) with a small video-call tile, layered over a halftone and lime-green collage.
- Lower section headings: "Effortless notes, enhanced instantly." / "Humans in the room, not bots" / "Post-meeting admin, done" / "Unlimited meeting notes for free" [observed via fetch]. Source: [granola.ai, accessed 2026-11-21](https://www.granola.ai).

**6. Visual language**
- [observed] H1 is a serif ("quadrant"), 86px, weight 400 (regular, not bold), colour rgb(41,41,41) on white. Body type is "melange" (a grotesk) at 20px in near-black. Colour is sparse: near-black text, one olive CTA, one lime accent. Lots of white space.
- [vendor claim] The PUSH UX 2026 keynote "Designing for Calm" by product designer Paavan Buddhdev (2026-10-23) describes "an AI notepad that disappears until you need it". Its topics include deliberately hiding powerful AI features, "limited brand expression" inside the product, and testing in live builds rather than Figma. Source: [PUSH conference talk page, accessed 2026-11-21](https://push-conference.com/2026/designing-for-calm).
- [vendor claim] Calm inspiration from a kitchen-tool brand (OXO) that designs for "the most extreme kind of user". The product aims at "keeping things very calm in Zen" even if features ship slower [vendor claim]. Source: [Cognitive Revolution](https://www.cognitiverevolution.ai/calm-ai-for-crazy-days-inside-granola-s-design-philosophy-with-co-founder-sam-stephenson/).
- Microcopy is short and declarative, with light wordplay ("Post-meeting admin, done") [observed].

### Inferences
- [inference] Kely's inputs (the website, the short idea, the answers to the three questions) are the user's own notes. The variants should visibly carry them: show which phrases, facts or numbers came from the user or their site and which the AI composed. That could be a two-tone treatment or a small "from your site" marker, with a link back to the source page or answer, like Granola's magnifying glass.
- [inference] "Disappears until you need it": hide format knobs (template, tone sliders) behind one quiet control. Regenerate should be one icon, not a toolbar.
- [inference] Show live evidence of work during waits, the way Granola shows the transcript coming in. For Kely's 1–3 minutes that could be the plan or text appearing, not an abstract spinner.
- [inference] Landing: serif headline in regular weight, white space, one CTA, and a real product window showing a real input becoming a real output. This is the closest model for a calm Kely landing.
- [inference] Avoid copying the meeting-specific framing. Granola's core input is captured passively, while Kely's has to be asked for, so the three questions must stay very short.

### Gaps
- No timing data for how long enhancement takes, or whether a progress state is shown after the meeting ends.
- Typography names are taken from computed CSS (`quadrant`, `melange`). I did not confirm the commercial typeface names from Granola itself. Third-party "DESIGN.md" write-ups disagree with each other, so I did not cite them.

## Perplexity: sources and visible steps for AI text

### Takeaway
Perplexity's landing is the product: one question and one input. Its answers carry citations at the claim level (domain chips with counts), a sources row and side panel, and a collapsible record of the steps it took. It is the reference for making AI text checkable without cluttering it.

### Cited Findings
**1. Path to first result**
- No sign-up wall. The landing is the app: an H1 that rotates between "What do you want to know?" and "What should we work on?", and a single input with the placeholder "Ask anything…" [observed 2026-11-21, `perplexity-landing.png`, https://www.perplexity.ai].
- Around the input: "+" (add files), a "Search" / "Computer" toggle, "Model", dictation and voice. Below it sit two cards: "Search anything — Get fast and accurate answers from the most trusted sources." and "Get work done with Computer NEW — Hand off your projects to get polished, reliable deliverables around the clock." [observed].
- Left sidebar: New, Automations, Artifacts, Plugins, Teammates ("Hire your first teammate — Persistent agents that work for you."), Projects ("No projects"), Sessions ("No recent sessions"), View plans, Sign In [observed].

**2. How generation is shown**
- A collapsed row reads "Completed 2 steps". Expanded, it shows steps such as "Searching the web" and "Checking current predictions" [review/anecdote, third-party teardown]. Source: [AI UX Playground, Perplexity citations teardown, updated 2026-06-15](https://aiuxplayground.com/teardowns/perplexity/citations).

**3. Alternatives and editing**
- The action bar offers share, copy and rewrite. Negative feedback chips: "Wrong sources", "Out of date", "Inaccurate", "Too long", "Too short" [review/anecdote]. Source: same teardown.

**4. Sources and trust**
- Claims end with publisher-domain chips with counts, e.g. "northjersey +3". Clicking a chip opens a popover with favicon, domain, headline, excerpt and "1/2"-style paging [review/anecdote]. Source: [AI UX Playground](https://aiuxplayground.com/teardowns/perplexity/citations).
- The action bar has a favicon stack plus "10 sources". Clicking it opens a right panel listing every source while the answer stays visible. A "Links" tab sits beside "Answer" and "Images". Highlighting a passage offers "Check sources" [review/anecdote]. Source: same.
- Conflicting placement: a 2026 troubleshooting guide says to click a collapsed Sources tab above the answer. Layout may vary by platform or version. Source: [AIQnAHub, accessed 2026-11-21](https://www.aiqnahub.com/perplexity-not-showing-sources/).
- Caveat on trust: a Columbia Journalism Review Tow Center test found 37% of Perplexity responses incorrect, so a citation does not prove the claim is supported [review/anecdote, reported second-hand in search results]. I did not open the Tow Center report directly. See Gaps.

**5. Landing first screen**: see 1 [observed].

**6. Visual language [observed]**
- Background rgb(251,251,251), not pure white. Custom sans "pplxSans". One centred question. A large rounded input with a soft border. Near-monochrome palette, with a dark round voice button as the single strong mark.
- A cookie card at the bottom right offers "Got it" / "Decline optional".

### Inferences
- [inference] Kely's brand step reads the user's website, so the variants can cite it. A claim such as "since 2019" or "40 clinics" can carry a small "from yoursite.com/about" chip that opens the excerpt. That is cheap to build and directly addresses fears of made-up facts. The domain-chip pattern is quieter than numbered footnotes.
- [inference] A collapsed line like "Read 4 pages of your site · Drafted 3 angles" is a calm way to show the work Kely did during its 1–3 minutes, and it can be expanded after the fact.
- [inference] Structured "what's wrong" feedback ("Too long", "Not my voice", "Wrong fact") beats a thumbs-down. It also gives Kely training signal.
- [inference] Avoid: Perplexity's crowded sidebar for a first-time user (Automations, Teammates, Plugins and Artifacts before a single question). Kely's first screen should have one job.

### Gaps
- I did not observe a Perplexity answer page directly. Asking a question without login was possible but not attempted, to keep to the no-interaction scope. The citation and step details therefore rest on a third-party teardown dated 2026-06-15.
- The Perplexity help-center article "How does Perplexity work" returned 404 at the URL in search results, so there is no primary vendor description of the citation UI.
- The CJR Tow Center 37% figure was reported via a search summary. I did not verify the primary report.

## ChatGPT Canvas (brief): inline AI editing of a selection

### Takeaway
Canvas sets the baseline for "edit with AI" on a draft. You select text and ask, or use one-tap shortcuts for length, level and polish. "Suggest edits" puts feedback inline, and there is a back button to restore versions. Gamma's "edit with AI" on highlighted text follows the same pattern.

### Cited Findings
- "You can highlight specific sections to indicate exactly what you want ChatGPT to focus on." [vendor claim]. Source: [OpenAI, "Introducing canvas", 2024-10-03](https://openai.com/index/introducing-canvas/).
- The writing shortcuts are listed verbatim [vendor claim]. Source: [OpenAI, 2024-10-03](https://openai.com/index/introducing-canvas/).
  - "Suggest edits: ChatGPT offers inline suggestions and feedback."
  - "Adjust the length: Edits the document length to be shorter or longer."
  - "Change reading level"
  - "Add final polish: Checks for grammar, clarity, and consistency."
  - "Add emojis"
- "You can also restore previous versions of your work by using the back button in canvas." [vendor claim]. Source: same.
- Highlighting text also brings up formatting options, and the shortcut menu sits bottom-right [vendor claim, via search summary]. Source: [OpenAI Help, "What is the canvas feature in ChatGPT", accessed 2026-11-21](https://help.openai.com/en/articles/9930697-what-is-the-canvas-feature-in-chatgpt).
- Gamma's equivalent is "edit with AI" on highlighted text, with "more condensed text" and "more engaging" [21:15–21:30] [review/anecdote]. Source: [ReadRay/Toolysto](https://readray.ai/en/notes/gamma-ai-20251101/gamma-app-tutorial-beginners-2025).

### Inferences
- [inference] For Kely's edit step, put a small selection menu on the chosen variant: "Shorter", "Sharper hook", "More like me", "Ask…". Add version back and forward, because the tutorial shows AI edits often get undone (Gamma [20:17–21:09], [24:04–24:30]). Undo must be one keystroke.
- [inference] Avoid novelty shortcuts like "Add emojis" in the main set. For founders on LinkedIn they cheapen the output.

### Gaps
- The Canvas UI may have changed since the 2024 launch post. I did not observe a current Canvas session.

## Cross-cutting: what Kely should borrow and avoid

### Takeaway
The calm pattern across these products:
1. Ask little and ask early, with the visual direction set before the expensive step.
2. Put a cheap, editable plan before the long generation.
3. Show the real artefact taking shape, or a quiet step log, instead of a spinner.
4. Give each variant a few precise verbs and keep its source visible.
5. Mark what the AI added and link it to evidence.
6. Iterate on the part, not the whole.
7. Open the landing with real output in a real product window, set in one restrained typeface with one CTA.

### Cited Findings
- Plan before generation: Gamma's outline step and its guidance to "Treat the outline as the most important step" [vendor claim]. Source: [Gamma guide](https://gamma.app/explore/content/guides/how-to-get-the-most-out-of-gammas-ai-workflow).
- Visual direction before generation: "Gamma lets you choose a theme and visual style as part of the generation process, not something you bolt on at the end" [vendor claim]. Source: same.
- Progress as the artefact: Midjourney's "watch your images generate in real-time" [vendor claim]. Source: [Midjourney Docs](https://docs.midjourney.com/hc/en-us/articles/33390732264589-Creating-on-Web). Granola's comforting live transcript [vendor claim]. Source: [Cognitive Revolution](https://www.cognitiverevolution.ai/calm-ai-for-crazy-days-inside-granola-s-design-philosophy-with-co-founder-sam-stephenson/).
- Step log: Perplexity's "Completed 2 steps" [review/anecdote]. Source: [AI UX Playground](https://aiuxplayground.com/teardowns/perplexity/citations).
- Variant verbs: Midjourney's Subtle and Strong variations and remixes [vendor claim]. Source: [Midjourney Docs, Variations](https://docs.midjourney.com/hc/en-us/articles/32692978437005-Variations).
- Provenance marking: Granola's black (you) vs grey (AI) and the magnifying-glass link to evidence [vendor claim]. Sources: [Granola blog 2024-05-22](https://granola.ai/blog/announcement), [Granola Docs](https://docs.granola.ai/help-center/taking-notes/ai-enhanced-notes).
- Part-level iteration: Gamma's "only update slide 6" [vendor claim]. Source: [Gamma guide](https://gamma.app/explore/content/guides/how-to-get-the-most-out-of-gammas-ai-workflow).
- Calm landing: Granola's regular-weight serif H1, one CTA and a product window [observed]. Perplexity's single question and input [observed]. Midjourney's output gallery as the landing [observed].
- Anti-patterns:
  - Krea's countdown discount modal on first visit [observed].
  - Gamma's long onboarding questionnaire [review/anecdote, Techpoint Africa].
  - Perplexity's crowded first-run sidebar [observed].

### Inferences
- [inference] A proposed mapping to Kely's flow, based on the patterns above. It is untested.
  - (a) After the three questions, show a 10-second "plan" card: angle, hook line, 3–6 slide titles. Buttons: "Looks right" and "Change". Only then spend the 1–3 minutes.
  - (b) During variant generation, show three skeletons shaped like post columns and let text appear in them, or at minimum a quiet step line ("Reading your site… Drafting 3 angles…"). Say "You can leave this page; we'll keep it here" only if a real background job and history view exist.
  - (c) Each variant: source chips for facts taken from the site, and verbs "Tighter", "Different angle", "Edit". Keep the original idea and answers visible above.
  - (d) In the editor: select-to-edit with 3–4 founder-relevant shortcuts, plus visible version back.
  - (e) Slides: regenerate a single slide, not the deck.
  - (f) Export: one primary action.
- [inference] Calm visual cues that recur and are cheap:
  - one display serif in regular weight, or one neutral sans;
  - an off-white background (Perplexity's #FBFBFB) rather than gradients;
  - one accent colour, used only on the primary action;
  - plain skeletons rather than animated spinners;
  - short declarative microcopy without exclamation marks.

### Gaps
- No product in this set was observed logged in, so none of the in-app waiting states (streaming text, progress counts, leave-and-notify) were seen first-hand. All of them rest on vendor docs or third-party descriptions.
- Linear, Lex and iA Writer, Notion AI and Claude Artifacts were not covered, to stay within the tool budget. Linear's onboarding would be the next most useful addition for the "first-run craft" question.
- The Mobbin connector was unavailable (paid plan required), so there are no Mobbin screen or flow IDs.
