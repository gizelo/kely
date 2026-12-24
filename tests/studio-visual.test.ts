import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Asset, BrandKit, PostStyle, SlideSpec } from "../src/shared/studio";
import { illustrationPrompt } from "../src/server/studio/visual/illustration";
import { chartFor } from "../src/server/studio/visual/graphics";
import { buildPage, type RenderBrand } from "../src/server/studio/visual/markup";
import { motifForClaim, planSlides, pictureProblems, awaitsIllustration, photosFrom, planIssues, type PlanContext, type PlanOutput } from "../src/server/studio/visual/plan";
import { closeRenderer, renderSlideSet, withSandboxedPage } from "../src/server/studio/visual/renderer";

after(() => closeRenderer());

const finalText = "Kely had 24,000 lines of code and guarded a $10 API budget.\n\nIt had nothing to say.";
const context: PlanContext = {
  finalText,
  platform: "linkedin",
  brand: { name: "Kely", language: "en", website: "https://kely.example", kit: null },
  photos: [],
  pictures: false,
};

const brand: RenderBrand = {
  colors: { background: "#FAF9F5", surface: "#ECE7FF", text: "#19191D", accent: "#6146ED" },
  heading: { family: "Manrope", requested: "Manrope", substituted: false },
  body: { family: "Inter", requested: "Inter", substituted: false },
  handle: "kely.example",
  wordmark: "Kely",
  logo: null,
};

test("a slide plan over a slot limit or with a number the text does not contain is rejected, not clipped", () => {
  const plan: PlanOutput = {
    format: "carousel",
    motif: "grid",
    slides: [
      { archetype: "cover", eyebrow: "", headline: "Kely had 24,000 lines of code and guarded a ten dollar API budget very carefully", sub: "" },
      { archetype: "number", eyebrow: "", value: "38k", context: "", label: "lines of code", value2: "", context2: "", label2: "", body: "" },
      { archetype: "cta", eyebrow: "", headline: "It had nothing to say.", body: "", action: "Follow for more" },
    ],
  };
  const issues = planIssues(plan, context);
  assert.ok(issues.some(issue => issue.includes("slide 1 (cover) headline") && issue.includes("limit 72")), issues.join("\n"));
  assert.ok(issues.some(issue => issue.includes("slide 2 (number) value") && issue.includes("not in the post text")), issues.join("\n"));
  assert.ok(issues.some(issue => issue.includes("slide 3 (cta) action")), issues.join("\n"));

  const fixed: PlanOutput = {
    format: "carousel",
    motif: "grid",
    slides: [
      { archetype: "cover", eyebrow: "", headline: "Kely guarded a $10 API budget", sub: "" },
      { archetype: "number", eyebrow: "", value: "24k", context: "", label: "lines of code", value2: "", context2: "", label2: "", body: "" },
      { archetype: "cta", eyebrow: "", headline: "It had nothing to say.", body: "", action: "kely.example" },
    ],
  };
  assert.deepEqual(planIssues(fixed, context), []);
});

test("text containing HTML is rendered as text and loads nothing", async () => {
  const hostile = `<img src="https://evil.example/x.png"><b>Bold</b> & "quoted"`;
  const result = await renderSlideSet(
    { slides: [{ archetype: "cover", slots: { headline: hostile } }], look: "index", language: "en", brand: { ...brand, handle: "<script>alert(1)</script>" } },
    { logo: null, images: new Map() },
  );
  assert.equal(result.pngs.length, 1);
  assert.equal(result.measures[0].text.headline, hostile);
  assert.deepEqual(result.blocked, []);
});

test("the render page cannot reach the network even when its own policy would allow it", async () => {
  const page = Buffer.from("<!doctype html><title>t</title>", "utf8");
  const outcome = await withSandboxedPage(new Map([["/t.html", { body: page, contentType: "text/html" }]]), async (tab, blocked) => {
    await tab.goto("https://kely.render/t.html");
    const fetched = await tab.evaluate(() => fetch("https://example.com/").then(() => "loaded", () => "failed"));
    return { fetched, blocked: [...blocked] };
  });
  assert.equal(outcome.fetched, "failed");
  assert.deepEqual(outcome.blocked, ["https://example.com/"]);
});

test("a chart is drawn only for figures the post text contains", () => {
  const grounding = { text: "64% of customers finish setup. Tickets fell from 420 to 180.", names: ["kely.example"] };
  const number = (slots: Record<string, string>): SlideSpec => ({ archetype: "number", slots: { label: "x", ...slots } });
  assert.deepEqual(chartFor(number({ value: "64%" }), grounding), { type: "share", values: [64] });
  assert.deepEqual(chartFor(number({ value: "420", value2: "180" }), grounding), { type: "compare", values: [420, 180], max: 420 });
  assert.equal(chartFor(number({ value: "72%" }), grounding), null);
  assert.equal(chartFor(number({ value: "64%" }), undefined), null);
});

test("a post re-renders identically, and two slides of one archetype in a row do not look alike", async () => {
  const list = (title: string): SlideSpec => ({ archetype: "list", slots: { title, items: ["One point", "Another point", "A third point"] }, art: { motif: "flow", icons: ["check", "lock", "globe"] } });
  const job = { slides: [{ archetype: "cover", slots: { headline: "A cover" }, art: { motif: "flow" } }, list("First"), list("Second")] satisfies SlideSpec[], look: "block" as const, language: "en" as const, brand, seed: "post-1" };
  const { html } = buildPage(job, "");
  const sections = html.match(/<section [^>]+>/gu) ?? [];
  assert.match(sections[1], /data-tone="base" data-variant="a"/u);
  assert.match(sections[2], /data-tone="inverse" data-variant="b"/u);
  const [first, second] = [await renderSlideSet(job, { logo: null, images: new Map() }), await renderSlideSet(job, { logo: null, images: new Map() })];
  assert.ok(first.pngs.every((png, index) => png.equals(second.pngs[index])));
});

test("the planner is offered the post's own images, then only brand images whose label matches the post, each label once", () => {
  const asset = (id: string, kind: Asset["kind"], meta: Asset["meta"], postId: string | null = null): Asset => ({
    id, postId, brandId: postId ? null : "b", kind, contentType: "image/jpeg", sizeBytes: 1, meta, url: `/api/studio/assets/${id}`, createdAt: "2026-11-19T00:00:00.000Z",
  });
  const brandAssets = [
    asset("send", "image", { label: "Send and request. Like a message", source: "site" }),
    asset("card", "image", { label: "Your card. You're in control.", source: "site" }),
    asset("again", "image", { label: "Your card, you're in control", source: "site" }),
    asset("gone", "image", { label: "Card on a desk", hidden: true }),
    asset("old", "photo", { label: "upload" }),
  ];
  const text = "We launched the Girex card. Fund your cards with crypto.";
  const brand = { name: "Girex", website: "https://girex.io" };
  assert.deepEqual(photosFrom(brandAssets, brand, [], text).map(photo => [photo.assetId, Boolean(photo.related)]), [["card", true]]);
  const own = [asset("shot", "photo", { label: "App screen", treatment: "screenshot" }, "p")];
  assert.deepEqual(photosFrom(brandAssets, brand, own, text).map(photo => [photo.assetId, photo.treatment ?? "photo", Boolean(photo.own)]), [["shot", "screenshot", true], ["card", "photo", false]]);
});

test("with pictures on, a carousel needs one image slide and may ask for at most two new illustrations", () => {
  const on: PlanContext = { ...context, pictures: true };
  const cover = { archetype: "cover" as const, eyebrow: "", headline: "Kely guarded a $10 API budget", sub: "" };
  const quote = { archetype: "quote" as const, eyebrow: "", quote: "It had nothing to say.", attribution: "" };
  const picture = (headline: string) => ({ archetype: "image" as const, photo: "NEW", picture: "a small lamp on an empty desk", eyebrow: "", headline, caption: "" });
  const without: PlanOutput = { format: "carousel", motif: "grid", slides: [cover, quote, { ...quote, quote: "Kely had very little to say." }] };
  assert.ok(planIssues(without, on).some(issue => issue.includes("no image slide")));
  assert.deepEqual(planIssues(without, context), []);
  const one: PlanOutput = { format: "carousel", motif: "grid", slides: [cover, picture("It had nothing to say."), quote] };
  assert.deepEqual(planIssues(one, on), []);
  const three: PlanOutput = { format: "carousel", motif: "grid", slides: [cover, picture("One"), picture("Two"), picture("Three")] };
  assert.ok(planIssues(three, on).some(issue => issue.includes("at most 2")));

  const listedOnly: PlanContext = { ...on, newPictures: false };
  assert.ok(planIssues(one, listedOnly).some(issue => issue.includes("not available")));
  assert.deepEqual(planIssues(without, listedOnly), []);
});

test("every font an owner can pick is bundled, so the slides never substitute it", async () => {
  const { STUDIO_FONTS } = await import("../src/server/studio/brand/kit");
  const { resolveFont } = await import("../src/server/studio/visual/fonts");
  assert.deepEqual(STUDIO_FONTS.filter(family => resolveFont(family, "heading").substituted), []);
});

test("a picture line with a double-meaning or undrawable word is sent back for one rewrite", () => {
  assert.deepEqual(pictureProblems("two orange prize rosettes on a cream ribbon"), []);
  const on: PlanContext = { ...context, pictures: true };
  const cover = { archetype: "cover" as const, eyebrow: "", headline: "Kely guarded a $10 API budget", sub: "" };
  const quote = { archetype: "quote" as const, eyebrow: "", quote: "It had nothing to say.", attribution: "" };
  const plan: PlanOutput = { format: "carousel", motif: "grid", slides: [cover, { archetype: "image", photo: "NEW", picture: "A card beside a phone with a simple balance symbol", eyebrow: "", headline: "It had nothing to say.", caption: "" }, quote] };
  assert.ok(planIssues(plan, on).some(issue => issue.includes('"balance"') && issue.includes('"symbol"')), planIssues(plan, on).join("\n"));
});

test("planning again with pictures on reuses an illustration made for the post instead of making a new one", async () => {
  const made = { ref: "P1", assetId: "3f2b8c4e-0000-4000-8000-000000000001", label: "two orange prize rosettes on a cream ribbon", made: true };
  const text = "One.\n\nTwo things happened.\n\nThree.\n\nFour.\n\nFive.\n\nSix lines in all.";
  const planned = await planSlides(null, null, { ...context, finalText: text, photos: [made], pictures: true });
  const image = planned.slides.find(slide => slide.archetype === "image");
  assert.equal(image?.image?.assetId, made.assetId);
  assert.equal(planned.slides.filter(awaitsIllustration).length, 0);
  const plan: PlanOutput = { format: "carousel", motif: "grid", slides: [
    { archetype: "cover", eyebrow: "", headline: "One.", sub: "" },
    { archetype: "image", photo: "NEW", picture: "a stack of coins", eyebrow: "", headline: "Two things happened.", caption: "" },
    { archetype: "quote", eyebrow: "", quote: "Three.", attribution: "" },
  ] };
  assert.ok(planIssues(plan, { ...context, finalText: text, photos: [made], pictures: true }).some(issue => issue.includes("made for this post earlier is unused")));
});

const postStyle = (motifs: PostStyle["decisions"]["motifs"], illustration: PostStyle["decisions"]["illustration"]) => ({ postStyle: { decisions: { motifs, illustration } } }) as unknown as Pick<BrandKit, "postStyle">;
const colors: BrandKit["colors"] = { background: "#FAF9F5", surface: "#EFECE4", text: "#19191D", accent: "#0758FF" };

test("the motif comes from the family read from the brand's past posts, and from all motifs without it", async () => {
  const rounded = { ...context.brand, kit: { colors, ...postStyle(["orbit", "flow", "spark"], "soft_3d") } as BrandKit };
  const narrowed = await planSlides(null, null, { ...context, brand: rounded });
  assert.ok(["orbit", "flow", "spark"].includes(narrowed.slides[0].art!.motif!));
  const plain = await planSlides(null, null, context);
  assert.equal(plain.slides[0].art?.motif, "grid");
});

test("the illustration prompt uses the style read from the brand's posts in place of the look's manner", () => {
  const derived = illustrationPrompt({ colors, ...postStyle(["grid"], "hand_drawn") }, "editorial", "two prize rosettes");
  assert.match(derived, /Style: hand-drawn illustration/u);
  assert.doesNotMatch(derived, /quiet editorial/u);
  assert.match(illustrationPrompt({ colors }, "editorial", "two prize rosettes"), /Style: quiet editorial still life: soft daylight/u);
});

test("a growth-chart motif gives way to a neutral one when the slides claim a figure went down", () => {
  const cover = (headline: string): SlideSpec => ({ archetype: "cover", slots: { headline } });
  const figures = (value: string, value2: string): SlideSpec => ({ archetype: "number", slots: { value, value2, label: "Before", label2: "After" } });
  assert.equal(motifForClaim("rise", [cover("Wir haben die Antwortzeit in zwei Monaten halbiert")]), "grid");
  assert.equal(motifForClaim("rise", [cover("Two months of support"), figures("4 h", "1 h")]), "grid");
  assert.equal(motifForClaim("rise", [cover("Two months of support"), figures("12%", "31%")]), "rise");
  assert.equal(motifForClaim("rise", [cover("Response time fell")], ["orbit", "rise"]), "orbit");
});

test("a site picture is sent back when its description does not match the slide it sits on", () => {
  const text = "On boards you can set up work stages.\n\nIn task cards you assign owners and deadlines.\n\nWe moved support over in August.";
  const site = { ref: "P1", assetId: "3f2b8c4e-0000-4000-8000-000000000002", label: "App window with a line chart and task cards", related: true };
  const on: PlanContext = { ...context, finalText: text, photos: [site], pictures: true };
  const plan = (headline: string, caption = ""): PlanOutput => ({ format: "carousel", motif: "grid", slides: [
    { archetype: "cover", eyebrow: "", headline: "We moved support over in August.", sub: "" },
    { archetype: "image", photo: "P1", picture: "", eyebrow: "", headline, caption },
    { archetype: "quote", eyebrow: "", quote: "On boards you can set up work stages.", attribution: "" },
  ] });
  const mismatch = (headline: string, caption = "") => planIssues(plan(headline, caption), on).some(issue => issue.includes("does not show what this slide's headline says"));
  assert.equal(mismatch("On boards you can set up work stages."), true);
  assert.equal(mismatch("On boards you can set up work stages.", "Working with task cards"), true);
  assert.equal(mismatch("In task cards you assign owners and deadlines."), false);
});
