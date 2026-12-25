import assert from "node:assert/strict";
import { test } from "node:test";
import { paletteFromProbe, primaryFamily } from "../src/server/studio/brand/kit";
import { SafeFetcher } from "../src/server/studio/brand/net";
import { lookOf, readStaticLook, solidColour } from "../src/server/studio/brand/static-look";

const base = new URL("https://acme.example.com/");
const page = (body: string, head = "") => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;

test("colours and fonts come from the styles that reach the page, not from a framework's unused ones", () => {
  const css = `
    :root { --brand: oklch(0.577 0.245 27.325); --ink: #123; }
    body { background: #fff8f0; color: var(--ink); font-family: "Work Sans", sans-serif }
    h1 { font-family: Playfair\\ Display, serif }
    .btn-primary { background: #0d6efd } .btn-danger { background-color: #dc3545 }
    @media (prefers-color-scheme: dark) { body { background: #000 } }
    @media (max-width: 600px) { .cta { background: #00ff00 } }
    .cta { background-color: var(--missing, var(--brand)); color: white; &:hover { background: #0000ff } }
    .cta:hover { background: #00f }`;
  const { probe } = lookOf(page(`<header><a href="/" class="cta">Book a visit</a></header><main><h1>Teeth without fear</h1><p>${"We treat families with patience. ".repeat(5)}</p></main>`), [css], base, "Acme");
  const { fromSite, ...colours } = paletteFromProbe(probe);
  assert.deepEqual([fromSite, colours.background, colours.text, colours.accent], [true, "#FFF8F0", "#112233", "#E7000B"]);
  assert.deepEqual([primaryFamily(probe!.heading!.font), primaryFamily(probe!.body!.font)], ["Playfair Display", "Work Sans"]);
});

test("colour notations are read, and see-through ones are not a brand colour", () => {
  assert.deepEqual(["#fff", "rgb(37 99 235 / 1)", "hsl(0, 100%, 50%)", "222 47% 11%", "rgba(0,0,0,.4)", "#0000", "constructor", "nonsense"].map(solidColour),
    ["rgb(255, 255, 255)", "rgb(37, 99, 235)", "rgb(255, 0, 0)", "rgb(15, 23, 41)", null, null, null, null]);
});

test("the logo is the header's own mark, with the colours its styles give it, before the home-screen icon", () => {
  const html = page(`<header><a href="/" class="logo"><svg viewBox="0 0 90 20"><path class="ink" d="M0 0h90v20z"/></svg></a><a href="https://instagram.com/acme"><img src="/instagram.svg" alt="Instagram"></a></header>
    <section class="clients"><img src="/clients/globex-logo.svg" alt="Globex logo"></section>`, `<link rel="apple-touch-icon" href="/touch.png">`);
  const { logos } = lookOf(html, [".ink{fill:#e7000b}"], base, "Acme");
  assert.equal(logos.length, 2);
  assert.match(logos[0].kind === "svg" ? logos[0].svg : "", /viewBox="0 0 90 20".*fill="rgb\(231, 0, 11\)"/u);
  assert.deepEqual(logos[1], { kind: "img", src: "https://acme.example.com/touch.png" });
});

test("a page without styles says nothing about colours", () => {
  assert.equal(lookOf(page("<p>Only words here, and no styles at all.</p>"), [], base, "Acme").probe, null);
});

test("stylesheets go through the same address check as the page", async () => {
  const asked: string[] = [];
  const fetcher = new SafeFetcher(async hostname => { asked.push(hostname); return [{ address: "10.0.0.7", family: 4 }]; });
  const { probe } = await readStaticLook(fetcher, page("<p>Hello there</p>", `<link rel="stylesheet" href="https://169.254.169.254/a.css"><link rel="stylesheet" href="https://styles.example.net/a.css"><link rel="stylesheet" href="file:///etc/passwd">`), base, "Acme");
  assert.equal(probe, null);
  assert.ok(!asked.includes("169.254.169.254"));
});

test("hostile pages and styles are read in bounded time", () => {
  const started = Date.now();
  const many = (text: string, bytes = 1_000_000) => text.repeat(Math.ceil(bytes / text.length));
  for (const html of [many("<a "), many('<a ="'), many("<div>"), many("<script>"), many("</p>"), many('<p class="a b c" style="color:red">x')]) lookOf(html, ["*{color:red}"], base, "Acme");
  const body = page(many("<div class=a><p class=a>x", 100_000));
  for (const css of [many("{"), many("a{"), many("*{color:red}"), many(".a .a .a .a .b{color:red}"), many("/*"), many("@media("), many("a["), many("\\"), `*{${many("--a:var(--a);")}}`, `:root{--a:var(--b) var(--b);--b:var(--a) var(--a)}*{color:var(--a)}`]) lookOf(body, [css], base, "Acme");
  assert.ok(Date.now() - started < 10_000, `${Date.now() - started} ms`);
});
