import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Asset, SlideSpec } from "../src/shared/studio";
import { chartFor } from "../src/server/studio/visual/graphics";
import { buildPage, type RenderBrand } from "../src/server/studio/visual/markup";
import { photosFrom, planIssues, type PlanContext, type PlanOutput } from "../src/server/studio/visual/plan";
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
});
