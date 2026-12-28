// Headless guest walkthrough: landing → first screen → idea → chat with 0 to 3 questions → finished post → changes by request and undo → caption edit → export.
// Usage: node walkthrough.mjs <baseUrl> <site> <stateFile>          full flow, saves cookies and export URLs to stateFile
//        node walkthrough.mjs <baseUrl> --recheck <stateFile>        after a restart: downloads the saved exports again
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

// WALK_SHOTS=<path prefix> saves a picture of every step on a desktop and a phone width.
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
    await page.getByRole("link", { name: /^Download/ }).first().waitFor({ timeout: 120_000 });
    log("post page after restart:", page.url());
    await fetchExports(page, saved.exports);
    log("RECHECK OK");
  } else {
    const context = await browser.newContext({ ...contextOptions, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    page.on("pageerror", error => log("PAGE ERROR", error.message));
    page.on("console", message => { if (message.type() === "error") log("CONSOLE", message.text().slice(0, 300)); });
    const shot = async name => {
      if (!process.env.WALK_SHOTS) return;
      for (const [size, width, height] of [["desk", 1280, 800], ["phone", 390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(250);
        const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (spill > 0) log("SIDEWAYS SCROLL", name, size, spill);
        await page.screenshot({ path: `${process.env.WALK_SHOTS}-${name}-${size}.png`, fullPage: true });
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    };
    const button = name => page.getByRole("button", { name });
    // A dev server compiles a route on its first request and then reloads open pages, which would cancel a step under way.
    const unknown = "00000000-0000-4000-8000-000000000000";
    await Promise.all(["/", "/studio", `/studio/post/${unknown}`, `/studio/brand/${unknown}`, "/api/studio/brands", "/api/auth/get-session"].map(path => context.request.get(new URL(path, base).href)));
    await page.goto(base + "/");
    await page.waitForTimeout(3_000);
    await page.goto(base + "/");
    log("landing:", await page.title());
    await shot("landing");
    await page.getByRole("textbox", { name: "Your website" }).fill(site);
    await button("Create my first post").click();
    await page.waitForURL(/\/studio\/brand\/[0-9a-f-]+/, { timeout: 120_000 });
    log("brand page:", page.url());
    await shot("reading");

    const idea = page.getByRole("textbox", { name: "What the post says" });
    await page.locator(".ob-result").waitFor({ timeout: 300_000 });
    log("first screen:", (await page.locator("h1").textContent())?.trim());
    await shot("first");
    const brandPath = new URL(page.url()).pathname;
    await idea.fill("a six-slide carousel now downloads as one PDF in a few seconds");
    await button("Start the post").click();
    await page.waitForURL(/\/studio\/post\/[0-9a-f-]+/, { timeout: 120_000 });
    const postPath = new URL(page.url()).pathname;
    log("post page:", postPath);

    // Kely asks 0 to 3 questions: the first is answered, the rest are left out. A detail missing from the caption is left out too.
    const preview = page.locator(".post-preview");
    const question = page.locator("section[aria-label^='Detail ']");
    const gap = button("Leave it out");
    for (let step = 0; ; step++) {
      await preview.or(question).or(gap).first().waitFor({ timeout: 400_000 });
      if (await preview.count()) break;
      await shot(`chat-${step + 1}`);
      const label = await question.count() ? await question.getAttribute("aria-label") : null;
      if (!label) {
        await gap.click();
        await gap.waitFor({ state: "detached" });
        log("missing detail left out");
        continue;
      }
      if (label.startsWith("Detail 1 ")) {
        await page.getByRole("textbox", { name: "Reply to Kely" }).fill("three customers asked for it in October");
        await page.keyboard.press("Enter");
      } else await button("Skip").click();
      await page.locator(`section[aria-label="${label}"]`).waitFor({ state: "detached", timeout: 120_000 });
      log("answered", label);
    }
    await shot("result");
    log("slides drawn:", await page.locator(".post-dots i").count() || 1);

    const field = page.getByRole("textbox", { name: "Ask for a change" });
    const undo = button("Undo");
    const ask = async (request, reply) => {
      await field.fill(request);
      await button("Change it").click();
      await page.getByText(reply, { exact: true }).waitFor({ timeout: 400_000 });
      await undo.waitFor();
      log("changed:", reply);
    };
    await ask("make the caption shorter", "I changed the caption. The slides are as they were.");
    await ask("make the headline on slide 1 shorter", "I changed slide 1.");
    await page.locator('.post-field input[type="file"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: await page.screenshot() });
    await button("Change it").click();
    await button("Put it on slide 1").click();
    await page.getByText("I put your photo on slide 1.", { exact: true }).waitFor();
    await undo.waitFor();
    log("photo placed after a question");
    await shot("changed");
    await undo.click();
    await page.getByText("Undone. I put back what was there before.").waitFor();
    log("slide change undone");

    await button("Edit caption").click();
    const caption = page.getByRole("textbox", { name: "Caption" });
    await caption.fill(`${await caption.inputValue()}\n\nEdited in the walkthrough.`);
    await button("Save caption only").click();
    await caption.waitFor({ state: "detached" });
    log("caption edited by hand");

    await button("Other formats").click();
    const exports = [...new Set(await page.locator("a[download]").evaluateAll(links => links.map(link => link.getAttribute("href"))))];
    log("export links:", exports.join(" "));
    await fetchExports(page, exports);
    await page.goto(base + "/studio");
    await page.getByRole("navigation", { name: "Your posts" }).waitFor();
    await shot("home-posts");
    await page.goto(base + brandPath);
    await page.getByRole("heading", { name: /^What I know about / }).waitFor();
    await shot("brand-page");
    writeFileSync(stateFile, JSON.stringify({ storage: await context.storageState(), postPath, exports }));
    log("WALKTHROUGH OK");
  }
} finally {
  await browser.close();
}
