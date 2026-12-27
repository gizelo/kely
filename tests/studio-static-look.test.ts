import assert from "node:assert/strict";
import { test } from "node:test";
import { paletteFromProbe, primaryFamily } from "../src/server/studio/brand/kit";
import { SafeFetcher } from "../src/server/studio/brand/net";
import { pageText } from "../src/server/studio/brand/site";
import { lookOf, readStaticLook, solidColour, withoutNotices } from "../src/server/studio/brand/static-look";

const base = new URL("https://acme.example.com/");
const page = (body: string, head = "") => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;

test("colours and fonts come from the styles that reach the page, not from a framework's unused ones", async () => {
  const css = `
    :root { --brand: oklch(0.577 0.245 27.325); --ink: #123; }
    body { background: #fff8f0; color: var(--ink); font-family: "Work Sans", sans-serif }
    h1 { font-family: Playfair\\ Display, serif }
    .btn-primary { background: #0d6efd } .btn-danger { background-color: #dc3545 }
    @media (prefers-color-scheme: dark) { body { background: #000 } }
    @media (max-width: 600px) { .cta { background: #00ff00 } }
    .cta { background-color: var(--missing, var(--brand)); color: white; &:hover { background: #0000ff } }
    .cta:hover { background: #00f }`;
  const { probe } = await lookOf(page(`<header><a href="/" class="cta">Book a visit</a></header><main><h1>Teeth without fear</h1><p>${"We treat families with patience. ".repeat(5)}</p></main>`), [css], base, "Acme");
  const { fromSite, ...colours } = paletteFromProbe(probe);
  assert.deepEqual([fromSite, colours.background, colours.text, colours.accent], [true, "#FFF8F0", "#112233", "#E7000B"]);
  assert.deepEqual([primaryFamily(probe!.heading!.font), primaryFamily(probe!.body!.font)], ["Playfair Display", "Work Sans"]);
});

test("colour notations are read, and see-through ones are not a brand colour", () => {
  assert.deepEqual(["#fff", "rgb(37 99 235 / 1)", "hsl(0, 100%, 50%)", "222 47% 11%", "rgba(0,0,0,.4)", "#0000", "constructor", "nonsense"].map(solidColour),
    ["rgb(255, 255, 255)", "rgb(37, 99, 235)", "rgb(255, 0, 0)", "rgb(15, 23, 41)", null, null, null, null]);
});

test("the logo is the header's own mark, with the colours its styles give it, before the home-screen icon", async () => {
  const html = page(`<header><a href="/" class="logo"><svg viewBox="0 0 90 20"><path class="ink" d="M0 0h90v20z"/></svg></a><a href="https://instagram.com/acme"><img src="/instagram.svg" alt="Instagram"></a></header>
    <section class="clients"><img src="/clients/globex-logo.svg" alt="Globex logo"></section>`, `<link rel="apple-touch-icon" href="/touch.png">`);
  const { logos } = await lookOf(html, [".ink{fill:#e7000b}"], base, "Acme");
  assert.equal(logos.length, 2);
  assert.match(logos[0].kind === "svg" ? logos[0].svg : "", /viewBox="0 0 90 20".*fill="rgb\(231, 0, 11\)"/u);
  assert.deepEqual(logos[1], { kind: "img", src: "https://acme.example.com/touch.png" });
});

test("a lazy picture gives its real address, and an empty placeholder is no logo", async () => {
  const empty = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 210 140'%3E%3C/svg%3E";
  const logos = async (image: string, head = "") => (await lookOf(page(`<header><a href="/" class="logo">${image}</a></header>`, head), [], new URL("/en/", base), "Acme")).logos;
  assert.deepEqual(await logos(`<img src="${empty}" data-src="/logo.png" alt="Acme">`), [{ kind: "img", src: "https://acme.example.com/logo.png", alt: "Acme" }]);
  assert.deepEqual(await logos(`<img src="${empty}" alt="Acme">`), []);
  assert.deepEqual(await logos(`<img src="img/logo.png" alt="Acme">`, `<base href="http://acme.example.com/">`), [{ kind: "img", src: "https://acme.example.com/img/logo.png", alt: "Acme" }]);
});

test("backgrounds follow the browser's order: layers, see-through rules and conditions of other devices", async () => {
  const background = async (css: string, body = "<p>Some words to read</p>") => paletteFromProbe((await lookOf(page(body), [css], base, "Acme")).probe).background;
  assert.equal(await background("body{background:#fffaf0}@layer reset{html body{background:#000}}"), "#FFFAF0");
  assert.equal(await background("body{background:#fffaf0}@media (max-device-width:480px){body{background:#000}}@media (hover:none){body{background:#f00}}"), "#FFFAF0");
  assert.equal(await background("body{background:#fffaf0}.hero{background:#000}.x{background:rgba(255,255,255,0)}", `<div class="hero x">Some words to read</div>`), "#FFFAF0");
  assert.equal(await background("p{color:#123456;background:#eeeeee}", `<div class="no-cookie-banner"><p>Some words to read</p></div>`), "#EEEEEE");
});

test("the page's own pictures are offered, without icons, small ones and a wall of alike", async () => {
  const { images } = await lookOf(page(`<nav><img src="/menu.jpg"></nav><section><h2>Our <em>roastery</em></h2><img src="/a-400.jpg" srcset="/a-400.jpg 400w, /a-1600.jpg 1600w, /a-4000.jpg 4000w"><img src="/small.jpg" width="80"><img src="/icon-cup.png"><img src="/cup.svg"></section>
    <section>${[1, 2, 3, 4, 5].map(index => `<img src="/team/${index}.jpg" alt="Roaster ${index}">`).join("")}</section>`), [], base, "Acme");
  assert.deepEqual(images[0], { srcs: ["https://acme.example.com/a-1600.jpg", "https://acme.example.com/a-400.jpg"], label: "Our roastery", via: "img" });
  assert.deepEqual(images.slice(1).map(image => image.label), ["Roaster 1", "Roaster 2", "Roaster 3"]);
});

test("a cookie notice is left out of the page's text, and a bakery's cookies stay", () => {
  const words = "Our cookies are baked every morning in the old mill by the river. ".repeat(4);
  const text = pageText(withoutNotices(page(`<div id="notice" role="dialog"><h2>To make our website work, we save some essential small files.</h2><button>Accept</button></div><section class="cookie-banner"><p>Oat cookies with salted butter</p></section><p>${words}</p>`))).text;
  assert.equal(text, `Oat cookies with salted butter ${words.trim()}`);
  const wrapped = page(`<div class="has-cookie-banner"><p>${words} Accept no substitutes.</p></div>`);
  assert.equal(withoutNotices(wrapped), wrapped);
});

test("a page without styles says nothing about colours", async () => {
  assert.equal((await lookOf(page("<p>Only words here, and no styles at all.</p>"), [], base, "Acme")).probe, null);
});

test("stylesheets go through the same address check as the page", async () => {
  const asked: string[] = [];
  const fetcher = new SafeFetcher(async hostname => { asked.push(hostname); return [{ address: "10.0.0.7", family: 4 }]; });
  const { probe } = await readStaticLook(fetcher, page("<p>Hello there</p>", `<link rel="stylesheet" href="https://169.254.169.254/a.css"><link rel="stylesheet" href="https://styles.example.net/a.css"><link rel="stylesheet" href="file:///etc/passwd">`), base, "Acme");
  assert.equal(probe, null);
  assert.ok(!asked.includes("169.254.169.254"));
});

test("hostile pages and styles are read in bounded time", async () => {
  const started = Date.now();
  const many = (text: string, bytes = 1_000_000) => text.repeat(Math.ceil(bytes / text.length));
  for (const html of [many("<a "), many('<a ="'), many("<div>"), many("<script>"), many("</p>"), many('<p class="a b c" style="color:red">x')]) await lookOf(html, ["*{color:red}"], base, "Acme");
  const body = page(many("<div class=a><p class=a>x", 100_000));
  for (const css of [many("{"), many("a{"), many("*{color:red}"), many(".a .a .a .a .b{color:red}"), many("/*"), many("@media("), many("a["), many("\\"), `*{${many("--a:var(--a);")}}`, `:root{--a:var(--b) var(--b);--b:var(--a) var(--a)}*{color:var(--a)}`]) await lookOf(body, [css], base, "Acme");
  await lookOf(page("<p>x</p>"), [`${many("*,", 2_000)}*{${many(`background:${many("a ", 960)};`)}}`], base, "Acme");
  await lookOf(page(many("<p>x", 100_000)), [`*{${Array.from({ length: 2_000 }, (_, index) => `--v${index}:x`).join(";")}}`, `${many("*,", 2_000)}*{${many("--a:bcdefghijklmnopq!important;", 60_000)}}`], base, "Acme");
  for (const html of [many(`<div class="notice">x`), many(`<div class="notice">cookie accept</div>`), many("<dialog>cookie "), "<dialog>".repeat(100) + many("x ") + "</dialog>".repeat(100)]) withoutNotices(html);
  await readStaticLook(new SafeFetcher(async () => []), many("<style>") + "</style>", base, "Acme");
  assert.ok(Date.now() - started < 10_000, `${Date.now() - started} ms`);
});
