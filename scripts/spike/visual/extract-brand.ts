import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const sites: Record<string, string> = {
  girex: "https://girex.io/",
  chocolatin: "https://www.chocolatinlabs.com/en",
  house: "https://www.houseofsmile.de/de/",
};

const outDir = path.resolve("output/spike/visual/brand-extract");

// Passed as a string: tsx rewrites inline functions with helpers that do not exist inside the page.
const probe = `(() => {
  const pick = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const s = getComputedStyle(el);
    return { font: s.fontFamily, weight: s.fontWeight, size: s.fontSize, color: s.color, bg: s.backgroundColor, text: (el.textContent || "").trim().slice(0, 60) };
  };
  const counts = {};
  for (const el of Array.from(document.querySelectorAll("body *")).slice(0, 800)) {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (s.backgroundColor !== "rgba(0, 0, 0, 0)") counts["bg " + s.backgroundColor] = (counts["bg " + s.backgroundColor] || 0) + r.width * r.height;
    counts["fg " + s.color] = (counts["fg " + s.color] || 0) + 1;
  }
  const logos = Array.from(document.querySelectorAll("header img, header svg, img[alt*='logo' i], img[src*='logo' i], [class*='logo' i] img, [class*='logo' i] svg, a[href='/'] img, a[href='/'] svg"))
    .slice(0, 8)
    .map((el) => el.tagName.toLowerCase() === "img"
      ? { tag: "img", src: el.currentSrc || el.src, alt: el.alt, w: el.naturalWidth, h: el.naturalHeight }
      : { tag: "svg", w: el.getBoundingClientRect().width, html: el.outerHTML.slice(0, 6000) });
  return {
    title: document.title,
    body: pick("body"), h1: pick("h1"), h2: pick("h2"), button: pick("button, .btn, a[class*='button' i]"),
    colors: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 16),
    logos,
    icons: Array.from(document.querySelectorAll("link[rel*='icon']")).map((l) => l.href),
  };
})()`;

async function main() {
  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    for (const [name, url] of Object.entries(sites)) {
      if (process.argv[2] && process.argv[2] !== name) continue;
      const page = await context.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForTimeout(4000);
      const data = await page.evaluate(probe);
      await writeFile(path.join(outDir, `${name}.json`), JSON.stringify(data, null, 2));
      console.log(name, "ok");
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
