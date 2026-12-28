import assert from "node:assert/strict";
import { test } from "node:test";
import type { CurrentThing, PageSource } from "../src/shared/studio";
import { SafeFetcher, type Fetched } from "../src/server/studio/brand/net";
import { changesSince, checkedThings, dayOf, rankPages, rulesLinks } from "../src/server/studio/brand/pages";
import { pictureCandidates } from "../src/server/studio/brand/pictures";
import { openDocument, pageLinks, sitemapPages, structuredData } from "../src/server/studio/brand/site";
import { looksLikeBanner } from "../src/server/studio/brand/vision";

const page = (body: string, head = "") => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;

class SavedSite extends SafeFetcher {
  constructor(private saved: Record<string, string | { to: string }>) { super(); }
  override async once(url: URL): Promise<Fetched> {
    const found = this.saved[url.href];
    const answer = (status: number, contentType: string, body: string, location: string | null = null) => ({ url, status, contentType, charset: "utf-8", location, bytes: Buffer.from(body) });
    if (found === undefined) return answer(404, "text/html", "gone");
    if (typeof found !== "string") return answer(301, "text/html", "", found.to);
    return answer(200, found.startsWith("<?xml") ? "application/xml" : "text/html", found);
  }
}

const thing = (over: Partial<CurrentThing>): CurrentThing => ({ kind: "price", claim: "Haircut 35 €", quote: "Haircut 35 €", quoted: true, starts: null, ends: null, ...over });

test("a printed year is never moved to the current one, and a range over New Year keeps its end", () => {
  assert.equal(dayOf("2026-12-31", "20% off glazes until 31 December 2025"), "2025-12-31");
  assert.equal(dayOf("2026-12-31", "-20% bis 31.12.2025"), "2025-12-31");
  assert.equal(dayOf("2027-01-05", "from 5 December 2026 to 5 January", "2026-12-05"), "2027-01-05");
  assert.equal(dayOf("2026-02-30", "until 30 February"), null);
});

test("a salon's short prices are kept as printed; what the page does not say is dropped", () => {
  const text = "Our prices Women's cut 45 € Men's cut 35 € Colour from 1 200,00 UAH Gift card 135 €";
  const found = (claim: string, quote: string) => ({ kind: "price" as const, claim, quote, starts: "", ends: "" });
  const kept = checkedThings([
    found("Men's cut: 35 €", "Men's cut 35 €"), found("Colour from 1200 UAH", "Colour from 1 200,00 UAH"),
    found("Women's cut 40 €", "Women's cut 45 €"), found("Card 35 €", "35 € Gift card"), found("Beard trim 20 €", "Beard trim 20 €"),
  ], text);
  assert.deepEqual(kept.map(item => item.claim), ["Men's cut: 35 €", "Colour from 1200 UAH"]);
  assert.deepEqual(checkedThings([found("Beard trim 20 €", "Beard trim 20 €")], null).map(item => item.quoted), [false]);
});

test("a second check names a new price, an ended offer and a page that is gone, and stays silent about new wording", () => {
  const source = (things: CurrentThing[], opened = true): PageSource => ({ id: "7e3f1c1e-6a53-4b8e-9a0e-0d1b8a1f2c3d", brandId: "7e3f1c1e-6a53-4b8e-9a0e-0d1b8a1f2c3e", postId: null, url: "https://salon.example.com/prices", title: "Prices", opened, things, checkedAt: "2026-12-20T10:00:00.000Z" });
  const changes = (before: CurrentThing[], after: CurrentThing[], text: string) => changesSince(source(before), { source: source(after), text }, "2026-12-27");
  assert.deepEqual(changes([thing({})], [thing({ claim: "Haircut 39 €", quote: "Haircut 39 €" })], "Haircut 39 €"), ['It said "Haircut 35 €"; now it says "Haircut 39 €".']);
  assert.deepEqual(changes([thing({})], [thing({ claim: "Haircut: 35 EUR" })], "Haircut now only 35 EUR"), []);
  assert.deepEqual(changes([thing({})], [], "Our salon: Haircut 35 € and more"), []);
  assert.deepEqual(changes([thing({ kind: "offer", claim: "20% off colour", ends: "2026-12-24" })], [], "20% off colour"), ['"20% off colour" ended on 2026-12-24.']);
  assert.match(changesSince(source([thing({})]), { source: source([], false), text: "" }, "2026-12-27")[0], /no longer opens/u);
});

test("a shop's structured data gives prices, dates and pictures; a consultant's page without any gives none", () => {
  const html = page("<h1>Phone</h1>", `<script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Phone 17 Blue","image":["/p/17-blue.jpg"],"offers":{"@type":"Offer","price":"999.00","priceCurrency":"EUR","availability":"https://schema.org/InStock","priceValidUntil":"2027-12-31"}},{"@type":"Event","name":"Launch night","startDate":"2027-01-10","endDate":"2027-01-10"}]}</script>`);
  const { lines, images } = structuredData(html, new URL("https://shop.example.com/phones/17"));
  assert.deepEqual(lines, ["Phone 17 Blue: price 999.00 EUR; InStock; price listed until 2027-12-31", "Launch night: from 2027-01-10; until 2027-01-10"]);
  assert.deepEqual(images, [{ src: "https://shop.example.com/p/17-blue.jpg", label: "Phone 17 Blue" }]);
  assert.deepEqual(structuredData(page("<h1>I help founders hire</h1>"), new URL("https://founder.example.com/")), { lines: [], images: [] });
});

test("pictures are found behind late loading, sets and links, without menu marks and thumbnails", () => {
  const blank = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
  const found = pictureCandidates(page(`<nav><img src="/menu.jpg"></nav><h2>Blue bowl</h2>
    <img src="${blank}" data-src="/bowl.jpg"><img src="${blank}" data-srcset="/vase-400.jpg 400w, /vase-1600.jpg 1600w" alt="Vase">
    <a href="/big/cup.jpg"><img src="/small/cup.jpg" alt="Cup"></a><img src="/tiny.jpg" width="80"><img src="/logo.png">`), new URL("https://potter.example.com/work"));
  assert.deepEqual(found.map(({ srcs, label }) => [srcs[0], label]), [["https://potter.example.com/bowl.jpg", "Blue bowl"], ["https://potter.example.com/vase-1600.jpg", "Vase"], ["https://potter.example.com/big/cup.jpg", "Cup"]]);
});

test("the sitemap and the links of a site answer a question, also when it is spelled in another script", async () => {
  const home = new URL("https://potter.example.com/");
  const fetcher = new SavedSite({
    "https://potter.example.com/sitemap.xml": "<?xml version='1.0'?><sitemapindex><sitemap><loc>https://potter.example.com/pages.xml</loc></sitemap><sitemap><loc>https://elsewhere.example.org/x.xml</loc></sitemap></sitemapindex>",
    "https://potter.example.com/pages.xml": "<?xml version='1.0'?><urlset><url><loc>https://potter.example.com/keramika-dlya-domu</loc></url><url><loc>https://potter.example.com/offers</loc></url><url><loc>https://potter.example.com/about</loc></url></urlset>",
  });
  const listed = (await sitemapPages(fetcher, home)).map(url => ({ url, title: "" }));
  const best = (query: string) => rankPages(query, listed, home, "Potter")[0]?.url.pathname;
  assert.equal(best("кераміка для дому"), "/keramika-dlya-domu");
  assert.equal(best("Christmas discount"), "/offers");
  assert.equal(best("opening hours"), undefined);
});

test("a page that only leads home is gone, and an offer's own conditions are followed but not the site's legal pages", async () => {
  const offer = "https://shop.example.com/offers/winter";
  const fetcher = new SavedSite({
    "https://shop.example.com/": page("Home"), "https://shop.example.com/old": { to: "/" },
    [offer]: page(`<main><p>Win a trip</p><a href="/files/contest.pdf">Official rules</a><a href="/privacy">Privacy terms</a></main><footer><a href="/terms">Terms of use</a></footer>`),
  });
  assert.equal(await openDocument(fetcher, new URL("https://shop.example.com/old")), null);
  const opened = await openDocument(fetcher, new URL(offer));
  assert.equal(opened?.kind, "page");
  assert.deepEqual(rulesLinks(pageLinks(opened.kind === "page" ? opened.html : "", new URL(offer)), new URL(offer)).map(String), ["https://shop.example.com/files/contest.pdf"]);
});

test("a site picture that advertises an offer or a season is told from a product photo by its address or words", () => {
  assert.deepEqual([["https://a.example.com/img/black-friday-2026.jpg", ""], ["https://a.example.com/1.jpg", "Christmas sale"], ["https://a.example.com/wholesale/bowl.jpg", "Blue bowl"]].map(([src, label]) => looksLikeBanner(src, label)), [true, true, false]);
});
