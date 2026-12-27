import assert from "node:assert/strict";
import { test } from "node:test";
import { linesToFacts, sentenceLines, type Brand, type BrandBrief, type BrandKit, type PostTraits } from "../src/shared/studio";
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

test("a company described in prose becomes one fact per sentence", () => {
  const claims = (text: string) => linesToFacts(sentenceLines(text), []).facts.map(fact => fact.claim);
  assert.deepEqual(claims("We repair watches in Lisbon. Every repair has a 2.5-year guarantee! Dr. Costa runs it, e.g. The shop."), ["We repair watches in Lisbon.", "Every repair has a 2.5-year guarantee!", "Dr. Costa runs it, e.g. The shop."]);
  assert.equal(claims("We build chatbots with AI. Small shops rely on us. We ship across the EU. Setup is free.").length, 4);
  assert.deepEqual(claims("Prof. Weber founded it. We treat approx. 500 patients a year."), ["Prof. Weber founded it.", "We treat approx. 500 patients a year."]);
  assert.deepEqual(claims("Ми ремонтуємо годинники. Гарантія два роки.\nПрацюємо з 2015."), ["Ми ремонтуємо годинники.", "Гарантія два роки.", "Працюємо з 2015."]);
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

test("a picture's description replaces the page-text label, hides what is not the brand's, and never overrides the owner", async () => {
  const { describedMeta, needsDescription } = await import("../src/server/studio/brand/vision");
  const site = (role?: "photo") => ({ id: "a", postId: null, brandId: "b", kind: "image" as const, contentType: "image/jpeg" as const, sizeBytes: 1, url: "/api/studio/assets/a", createdAt: "", meta: { source: "site" as const, label: "x", ...(role ? { role } : {}) } });
  assert.deepEqual([needsDescription(site()), needsDescription(site("photo"))], [true, false]);
  const answer = (usable: boolean) => ({ id: "M1", description: "Two dark blue Girex payment cards", role: "product" as const, usable, reason: "Another company's badge.", same_as: "" });
  assert.deepEqual(describedMeta({ label: "Your card. You're in control.", labelBy: "site", context: "Your card. You're in control." }, answer(true)), { role: "product", label: "Two dark blue Girex payment cards", labelBy: "model" });
  assert.equal(describedMeta({ label: "x", labelBy: "site" }, answer(false))?.hiddenBy, "model");
  const owners = describedMeta({ label: "x", labelBy: "owner", hidden: false, hiddenBy: "owner" }, answer(false));
  assert.deepEqual([owners?.hidden, owners?.label], [undefined, undefined]);
  assert.equal(describedMeta({ label: "x" }, undefined), null);
});

test("a site's inline SVG with a bare percent sign is drawn; one that nests layers to exhaust the server is refused", async () => {
  const { fetchImage } = await import("../src/server/studio/brand/site");
  const { SafeFetcher } = await import("../src/server/studio/brand/net");
  const svg = (inner: string) => `<svg xmlns='http://www.w3.org/2000/svg' width='6000' height='6000'>${inner}</svg>`;
  const fetcher = new SafeFetcher();
  const bytes = await fetchImage(fetcher, `data:image/svg+xml;charset=utf-8,${svg("<rect width='50%' height='100%' fill='red'/>")}`);
  fetcher.close();
  const drawn = await prepareImage(bytes!, "site");
  assert.deepEqual([drawn.contentType, drawn.width], ["image/webp", 1600]);
  const nested = svg(`${"<g opacity='.9'>".repeat(20)}<rect width='6000' height='6000'/>${"</g>".repeat(20)}`);
  await assert.rejects(prepareImage(Buffer.from(nested), "site"), { code: "invalid_image" });
});

test("a subject on a flat ground is cut out with its inside intact; a busy or full picture is left alone", async () => {
  const { cutOut } = await import("../src/server/studio/media/cutout");
  const draw = (svg: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">${svg}</svg>`)).jpeg({ quality: 92 }).toBuffer();
  const cut = await cutOut(await draw('<rect width="400" height="300" fill="#f4f4f4"/><circle cx="200" cy="150" r="90" fill="#1a3fd0"/><circle cx="200" cy="150" r="30" fill="#f4f4f4"/>'));
  assert.ok(cut);
  assert.ok(Math.abs(cut.width - 180) <= 6 && Math.abs(cut.height - 180) <= 6, `${cut.width}x${cut.height}`);
  const { data, info } = await sharp(cut.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
  assert.deepEqual([alpha(2, 2), alpha(info.width >> 1, info.height >> 1)], [0, 255]);
  assert.equal(await cutOut(await draw('<rect width="200" height="300" fill="#f4f4f4"/><rect x="200" width="200" height="300" fill="#204020"/>')), null);
});

test("a consent class on <html> does not hide the page, and the site's graphics are collected beside its pictures", async () => {
  const { PROBE } = await import("../src/server/studio/brand/site");
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.setContent(`<html class="has-consent-banner"><body style="background:#ffffff"><main><section style="background:#123456;height:400px"><h1>Acme</h1>
      <svg width="240" height="240" viewBox="0 0 24 24"><path d="M0 0h24v24z" fill="#b4ff39"/><path d="M2 2h8v8z"/><path d="M4 4h9v9z"/><path d="M1 1h3v3z"/></svg></section></main>
      <div class="cookie-banner"><svg width="200" height="200" viewBox="0 0 24 24"><path d="M0 0h24v24z" fill="#ff0000"/><path d="M2 2h8v8z"/><path d="M4 4h9v9z"/><path d="M1 1h3v3z"/></svg></div></body></html>`);
    const seen = await page.evaluate(`${PROBE}("Acme")`) as { probe: { backgrounds: unknown[] }; images: { srcs: string[]; graphic?: boolean }[] };
    assert.ok(seen.probe.backgrounds.length > 0);
    assert.deepEqual(seen.images.map(image => [image.graphic, /b4ff39|180, 255, 57/iu.test(decodeURIComponent(image.srcs[0]))]), [[true, true]]);
  } finally {
    await browser.close();
  }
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

test("a brand's language and name come from its site, unless the owner set them", async () => {
  const { identityOrigin, resolveIdentity, siteLanguage, siteName } = await import("../src/server/studio/brand/identity");
  const german = "Willkommen in unserer Praxis. Wir sind für Sie da und nehmen uns Zeit für die Beratung und die Behandlung. ".repeat(6);
  const french = "Bienvenue dans notre cabinet. Nous prenons le temps de vous conseiller et de vous soigner avec attention. ".repeat(6);
  assert.equal(siteLanguage({ lang: "en" }, german), "de");
  assert.equal(siteLanguage({ lang: "fr" }, french), "fr");
  const ukrainian = "Ми навчаємо розробників і тімлідів. Програма триває п’ять тижнів, а заняття відбуваються онлайн для команд, що працюють з AI. ".repeat(6);
  assert.equal(siteLanguage({ lang: "en" }, ukrainian), "uk");

  const identity = { lang: "de", siteName: "", title: "Zahnarzt Heidelberg | House of Smile", companies: [] };
  assert.equal(siteName(identity, "https://houseofsmile.de/de/"), "House of Smile");
  assert.equal(siteName({ ...identity, siteName: "Wir sind Ihre Zahnarztpraxis in Heidelberg." }, "https://houseofsmile.de/de/"), "House of Smile");
  const kavarnia = { lang: "uk-UA", siteName: "", title: "Свіжообсмажена кава з доставкою додому та в офіс", companies: [] };
  assert.equal(siteName(kavarnia, "https://kavarnia.example/", "Каварня обсмажує зерно щотижня. Спробуйте Каварня Еспресо. Партнер: Visa."), "Каварня");
  assert.equal(siteName(kavarnia, "https://kavarnia.example/", ""), "Kavarnia");
  assert.equal(siteName({ ...kavarnia, title: "IT Магістратура в Neoversity — сучасна освіта" }, "https://neoversity.example/"), "Neoversity");
  const shop = { lang: "uk", siteName: "Інтернет-магазин Лимон", title: "Лимон - інтернет-магазин гаджетів та аксесуарів в Києві | Лимон", companies: ["Лимон — гаджети та аксесуари"] };
  assert.equal(siteName(shop, "https://www.lymon.example/"), "Лимон");

  const reading = { home: "https://houseofsmile.de/de/", identity, pages: [{ text: german }] };
  const fresh = { name: "Houseofsmile", website: "https://houseofsmile.de/de/", language: "en" as const, kit: null, brief: null };
  assert.deepEqual(await resolveIdentity("owner", { ...fresh, id: "brand" }, reading), { name: "House of Smile", language: "de" });
  assert.deepEqual(identityOrigin({ ...fresh, name: "Acme Dental" }), { name: "user", language: "site" });
  const analysed = { ...fresh, brief: {} as BrandBrief, kit: { origin: { colors: "site" } } as unknown as BrandKit };
  assert.deepEqual(identityOrigin(analysed), { name: "user", language: "user" });
});

test("a PATCH makes a changed name the owner's, and an owner's name stays theirs whatever kit a stale tab sends", async () => {
  const { ownedIdentity } = await import("../src/server/studio/brand/handlers");
  const kit = { colors: { background: "#FFFFFF", surface: "#EEEEEE", text: "#111111", accent: "#0758FF" }, fonts: { heading: "Inter", body: "Inter" }, logo: { assetId: null, wordmark: "Kely", lightOnly: false }, handle: "", look: "editorial", origin: { colors: "site", fonts: "site", logo: "none", siteFonts: { heading: "", body: "" }, name: "site", language: "site" } } as BrandKit;
  const brand = { name: "House of Smile", website: "https://houseofsmile.de/", language: "de", brief: {}, kit } as unknown as Brand;
  assert.equal(ownedIdentity(brand, { name: "Praxis House of Smile" })?.origin?.name, "user");
  assert.equal(ownedIdentity(brand, { name: "House of Smile" }), null);
  const owned = { ...brand, kit: { ...kit, origin: { ...kit.origin!, name: "user" as const } } };
  assert.equal(ownedIdentity(owned, { kit })?.origin?.name, "user");
});

test("the voice sample is a full sentence from the brand's own copy, never a heading", async () => {
  const { voiceSample } = await import("../src/server/studio/brand/analyze");
  const site = ["Smile Design", "Bei uns nehmen wir uns Zeit für jede Beratung, bevor wir behandeln."];
  assert.equal(voiceSample("Smile Design", site), null);
  assert.equal(voiceSample("„Bei uns nehmen wir uns Zeit für jede Beratung, bevor wir behandeln.“", site), "Bei uns nehmen wir uns Zeit für jede Beratung, bevor wir behandeln.");
  assert.equal(voiceSample("Wir behandeln Angstpatienten mit viel Geduld und Ruhe.", site), null);
});
