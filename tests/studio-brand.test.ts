import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrandKit, PostTraits } from "../src/shared/studio";
import sharp from "sharp";
import { cleanLabel, prepareImage } from "../src/server/studio/media/images";
import { shareImage } from "../src/server/studio/brand/site";
import { browserRequestAllowed, publicAddresses, siteUrl } from "../src/server/studio/brand/net";
import { verifyFacts } from "../src/server/studio/brand/quotes";

test("quote verification keeps quotes found on the page and drops a fabricated one", () => {
  const pages = [
    { url: "https://girex.io/", text: "One app for your\nstablecoins.\nReceive, manage and spend — all in one place.\nGirex is not a bank." },
    { url: "https://girex.io/card", text: "Fund your card with crypto and pay for everyday purchases." },
  ];
  const { kept, dropped } = verifyFacts([
    { claim: "One app for stablecoins.", url: "https://girex.io/", quote: "One app for your stablecoins. [...] Receive, manage and spend — all in one place." },
    { claim: "The card is funded with crypto.", url: "https://girex.io/", quote: "Fund your card with crypto and pay for everyday purchases." },
    { claim: "Girex is regulated.", url: "https://girex.io/", quote: "Girex is a fully licensed and regulated bank." },
  ], pages);
  assert.deepEqual(kept.map(fact => fact.url), ["https://girex.io/", "https://girex.io/card"]);
  assert.deepEqual(dropped.map(fact => fact.claim), ["Girex is regulated."]);
});

test("the site guard refuses private addresses, directly or through DNS", async () => {
  assert.throws(() => siteUrl("https://127.0.0.1/"), { code: "site_blocked" });
  assert.throws(() => siteUrl("http://localhost:3130/studio"), { code: "site_blocked" });
  await assert.rejects(publicAddresses("intranet.brand.com", async () => [{ address: "10.0.0.7", family: 4 }]), { code: "site_blocked" });
  assert.equal(browserRequestAllowed(new URL("https://brand.com/"), { url: "https://169.254.169.254/latest/meta-data", method: "GET", resourceType: "image", mainFrame: false }), false);
  assert.equal(browserRequestAllowed(new URL("https://brand.com/"), { url: "https://api.other.com/text", method: "GET", resourceType: "fetch", mainFrame: false }), false);
});

test("uploads are refused unless they are real images within the limits, and SVGs lose active content", async () => {
  await assert.rejects(prepareImage(Buffer.from("GIF89a not an accepted image"), "photo"), { code: "invalid_image" });
  const truncated = (await sharp({ create: { width: 40, height: 40, channels: 3, background: "#336699" } }).png().toBuffer()).subarray(0, 60);
  await assert.rejects(prepareImage(truncated, "photo"), { code: "invalid_image" });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><image href="https://evil.example/x.png"/><path d="M0 0h10v10z" fill="#123456"/></svg>';
  const cleaned = (await prepareImage(Buffer.from(svg), "logo")).bytes.toString("utf8");
  assert.doesNotMatch(cleaned, /script|onload|image|evil/u);
  assert.match(cleaned, /fill="currentColor"/u);
});

test("site image labels are short plain text, and the share image is found whatever the attribute order", () => {
  assert.equal(cleanLabel("IMG_2041"), "");
  assert.equal(cleanLabel("hero-banner.webp"), "");
  assert.equal(cleanLabel("  Our team\n in\u200b Leipzig "), "Our team in Leipzig");
  assert.ok([...cleanLabel("word ".repeat(60))].length <= 101);
  const html = `<head><meta content="/img/share.jpg?v=2&amp;w=1200" property="og:image"><meta name="twitter:image" content="https://cdn.example.com/t.jpg"></head>`;
  assert.equal(shareImage(html, new URL("https://example.com/de/")), "https://example.com/img/share.jpg?v=2&w=1200");
});

test("a picture's description replaces the page-text label, hides decorative pictures, and never overrides the owner", async () => {
  const { describedMeta, needsDescription } = await import("../src/server/studio/brand/vision");
  const site = (labelBy: "site" | "model" | "owner") => ({ id: "a", postId: null, brandId: "b", kind: "image" as const, contentType: "image/jpeg" as const, sizeBytes: 1, url: "/api/studio/assets/a", createdAt: "", meta: { source: "site" as const, labelBy, label: "x" } });
  assert.deepEqual((["site", "model", "owner"] as const).map(by => needsDescription(site(by))), [true, false, false]);
  const answer = (decorative: boolean) => ({ id: "M1", description: "Two dark blue Girex payment cards", decorative, reason: "Abstract blue gradient." });
  assert.deepEqual(describedMeta({ label: "Your card. You're in control.", labelBy: "site", context: "Your card. You're in control." }, answer(false)), { label: "Two dark blue Girex payment cards", labelBy: "model" });
  assert.equal(describedMeta({ label: "x", labelBy: "site" }, answer(true))?.hiddenBy, "model");
  assert.equal(describedMeta({ label: "x", labelBy: "site", hidden: false, hiddenBy: "owner" }, answer(true))?.hidden, undefined);
  assert.equal(describedMeta({ label: "x" }, undefined), null);
});

test("published-post traits set the look and illustration style; site colours and the owner's own look win", async () => {
  const { applyPostStyle, illustrationStyleLine } = await import("../src/server/studio/brand/post-style");
  const traits: PostTraits = { made_of: "illustration", density: "airy", shapes: "rounded", illustration: "soft_3d", background: "colour_fields", type_weight: "heavy", colors: { background: "#FF5A1F", text: "#FFFFFF", accent: "#1B1B3A" } };
  const siteKit: BrandKit = {
    colors: { background: "#FAF9F5", surface: "#EFECE4", text: "#19191D", accent: "#0758FF" }, fonts: { heading: "Inter", body: "Inter" },
    logo: { assetId: null, wordmark: "Kely", lightOnly: false }, handle: "", look: "editorial",
    origin: { colors: "site", fonts: "site", logo: "none", siteFonts: { heading: "", body: "" } },
  };
  const read = applyPostStyle(siteKit, traits, ["a"], siteKit, "2026-11-21T00:00:00.000Z");
  assert.equal(read.look, "block");
  assert.deepEqual(read.colors, siteKit.colors);
  assert.equal(read.postStyle?.decisions.motifs.join(","), "orbit,flow,spark");
  assert.match(illustrationStyleLine(read, read.look), /soft 3D render/u);
  assert.equal(illustrationStyleLine(siteKit, "editorial").startsWith("quiet editorial"), true);

  const ownerChoseIndex = { ...read, look: "index" as const };
  assert.equal(applyPostStyle(ownerChoseIndex, traits, ["a", "b"], ownerChoseIndex, "2026-11-21T00:00:00.000Z").look, "index");

  const noSiteColours: BrandKit = { ...siteKit, origin: { ...siteKit.origin!, colors: "default" } };
  const fromPosts = applyPostStyle(noSiteColours, traits, ["a"], noSiteColours, "2026-11-21T00:00:00.000Z");
  assert.equal(fromPosts.colors.background, "#FF5A1F");
  assert.equal(fromPosts.origin?.colors, "posts");

  const undone = applyPostStyle(fromPosts, null, [], fromPosts, "2026-11-21T00:00:00.000Z");
  assert.equal(undone.postStyle, undefined);
  assert.equal(undone.origin?.colors, "default");
  assert.notEqual(undone.colors.background, "#FF5A1F");
});
