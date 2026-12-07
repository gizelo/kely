// Headless guest walkthrough: landing site field → brand check → idea → three questions → versions → edit → render → export.
// Usage: node walkthrough.mjs <baseUrl> <site> <stateFile>          full flow, saves cookies and export URLs to stateFile
//        node walkthrough.mjs <baseUrl> --recheck <stateFile>        after a restart: downloads the saved exports again
import { chromium } from "/Users/robertgizelo/Documents/projects/kely/node_modules/@playwright/test/index.mjs";
import { readFileSync, writeFileSync } from "node:fs";

const [base, site, stateFile] = process.argv.slice(2);
const log = (...args) => console.log(new Date().toISOString().slice(11, 19), ...args);
const proxied = process.env.WALK_RESOLVE; // e.g. "MAP kely.test:443 127.0.0.1:8443" to reach the container through the TLS front
const browser = await chromium.launch(proxied ? { args: [`--host-resolver-rules=${proxied}`] } : {});
const contextOptions = proxied ? { ignoreHTTPSErrors: true } : {};

// Downloads run inside the page so they use the browser's resolver rules and cookies.
async function fetchExports(page, urls) {
  for (const url of urls) {
    const { status, type, size } = await page.evaluate(async href => {
      const response = await fetch(href, { credentials: "same-origin" });
      return { status: response.status, type: response.headers.get("content-type"), size: (await response.arrayBuffer()).byteLength };
    }, url);
    log("download", url, status, type, `${size} bytes`);
    if (status !== 200 || size === 0) throw new Error(`Export ${url} failed`);
  }
}

try {
  if (site === "--recheck") {
    const saved = JSON.parse(readFileSync(stateFile, "utf8"));
    const context = await browser.newContext({ ...contextOptions, storageState: saved.storage });
    const page = await context.newPage();
    await page.goto(new URL(saved.postPath, base).href);
    await page.getByRole("button", { name: /Download for/ }).waitFor({ timeout: 120_000 });
    log("post page after restart:", page.url());
    await fetchExports(page, saved.exports);
    log("RECHECK OK");
  } else {
    const context = await browser.newContext({ ...contextOptions, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    await page.goto(base + "/");
    log("landing:", await page.title());
    const form = page.locator("form.l-siteform").first();
    await form.getByPlaceholder("yourproduct.com").fill(site);
    await form.getByRole("button", { name: "Read my site" }).click();
    await page.waitForURL(/\/studio\/brand\/[0-9a-f-]+/, { timeout: 120_000 });
    log("brand page:", page.url());

    const confirm = page.getByRole("button", { name: "Looks right, write my first post" });
    await confirm.waitFor({ timeout: 300_000 });
    for (const yes of ["That's right", "Sounds like us"]) {
      for (const button of await page.getByRole("button", { name: yes }).all()) await button.click();
    }
    log("brand check:", (await page.locator(".k-actionbar-text").first().textContent())?.trim());
    await confirm.click();
    await page.waitForURL(/\/studio\/?$/);

    await page.getByPlaceholder(/We launched auto-tagging/).fill("We shipped a faster export: a six-slide carousel now downloads as one PDF in a few seconds.");
    await page.getByRole("button", { name: "Ask me the questions" }).click();
    await page.waitForURL(/\/studio\/post\/[0-9a-f-]+/);
    const postPath = new URL(page.url()).pathname;
    log("post page:", postPath);

    const answers = [
      "Three customers asked for it in October; one of them exported 40 carousels last month by hand.",
      "Export went from about 25 seconds to 4 seconds on a six-slide post.",
      "Try it on your next post and tell us which format you use most.",
    ];
    for (const [index, answer] of answers.entries()) {
      const field = page.locator("textarea.k-textarea");
      await field.waitFor({ timeout: 120_000 });
      await field.fill(answer);
      const last = index === answers.length - 1;
      await page.getByRole("button", { name: last ? /Write three/ : "Next question" }).click();
      log("answered question", index + 1);
      if (!last) await page.waitForTimeout(500);
    }

    const use = page.locator(".k-actionbar-buttons .k-btn-primary");
    await page.getByRole("radiogroup", { name: "Versions" }).waitFor({ timeout: 300_000 });
    log("versions shown; choosing:", (await use.textContent())?.trim());
    await use.click();

    const download = page.getByRole("button", { name: /Download for/ });
    const barText = () => page.locator(".k-actionbar-text").first().textContent();
    await page.locator("#post-text").waitFor({ timeout: 120_000 });
    await page.waitForFunction(() => /^(Ready for|Fill in or leave out)/.test(document.querySelector(".k-actionbar-text")?.textContent ?? ""), null, { timeout: 400_000, polling: 1000 });
    log("first render done:", (await barText())?.trim());

    const editor = page.locator("#post-text");
    const edited = (await editor.inputValue()).replace(/\[NEEDS:[^\]]*\]/gu, "a customer in Leipzig now exports every Friday") + "\n\nEdited in the walkthrough.";
    await editor.fill(edited);
    await page.getByRole("button", { name: "Save and redraw the slides" }).click();
    log("text edited, redrawing");
    await page.waitForFunction(() => document.querySelector(".k-actionbar-text")?.textContent?.startsWith("Redrawing"), null, { timeout: 60_000, polling: 200 }).catch(() => log("redraw state not observed (fast render)"));
    await page.waitForFunction(() => document.querySelector(".k-actionbar-text")?.textContent?.startsWith("Ready for"), null, { timeout: 400_000, polling: 1000 });
    log("redraw done:", (await barText())?.trim());

    await download.click();
    await page.getByRole("region", { name: "Download" }).waitFor();
    const exports = await page.locator("section[aria-label=Download] a[download]").evaluateAll(links => links.map(link => link.getAttribute("href")));
    log("export links:", exports.join(" "));
    await fetchExports(page, exports);
    writeFileSync(stateFile, JSON.stringify({ storage: await context.storageState(), postPath, exports }));
    log("WALKTHROUGH OK");
  }
} finally {
  await browser.close();
}
