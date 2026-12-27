// Headless guest walkthrough: landing sentence → brand check → new post → what only the owner knows (0 to 3 questions) → versions → slides → a change by request → text edit → export.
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

    await button("Looks right").waitFor({ timeout: 300_000 });
    log("brand check:", (await page.locator("h1").textContent())?.trim());
    await shot("brand");
    await button("Looks right").click();
    await page.waitForURL(/\/studio\/?(?:\?.*)?$/);

    const idea = page.getByRole("textbox", { name: "What the post says" });
    await idea.waitFor();
    await shot("home");
    await idea.fill("a six-slide carousel now downloads as one PDF in a few seconds");
    await button("Start the post").click();
    await page.waitForURL(/\/studio\/post\/[0-9a-f-]+/);
    const postPath = new URL(page.url()).pathname;
    log("post page:", postPath);

    const answers = [
      "three customers asked for it in October, and one of them exported 40 carousels by hand last month",
      "export went from about 25 seconds to 4 seconds on a six-slide post",
    ];
    // Kely asks 0 to 3 questions: the first two are answered, a third is left out, and with none the writing starts by itself.
    const block = page.locator("section[aria-label^='Detail ']");
    await block.or(button("Use this post")).or(page.getByText("Writing your post")).first().waitFor({ timeout: 120_000 });
    const asked = await block.count() ? Number((await block.getAttribute("aria-label")).split(" of ")[1]) : 0;
    log("questions asked:", asked);
    for (let index = 0; index < asked; index++) {
      await page.locator(`section[aria-label="Detail ${index + 1} of ${asked}"]`).waitFor({ timeout: 120_000 });
      if (answers[index]) await page.locator("textarea.k-big").fill(answers[index]);
      await shot(`question-${index + 1}`);
      const skip = button("Skip");
      await (answers[index] || !await skip.count() ? button(index === asked - 1 ? "Write the post" : "Next") : skip).click();
      log(answers[index] ? "answered" : "left out", index + 1);
    }

    await button("Use this post").waitFor({ timeout: 300_000 });
    await shot("version");
    await page.getByText("More options", { exact: true }).click();
    await button("Write it").click();
    await page.getByText("I'm writing another version").waitFor({ timeout: 10_000 }).catch(() => log("writing state not observed (fast)"));
    await page.getByRole("article", { name: "Version 2" }).waitFor({ timeout: 300_000 });
    await button("Take this one").first().waitFor();
    await shot("versions");
    log("versions shown:", await page.getByRole("article").count());
    await page.getByRole("article", { name: "Version 2" }).getByRole("button", { name: "Take this one" }).click();

    const editor = page.locator("#post-text");
    const download = page.getByRole("link", { name: /^Download/ }).first();
    await editor.waitFor({ timeout: 120_000 });
    // Slides are drawn once the text has no gaps left, so a post with one waits for the owner here.
    await page.waitForFunction(() => document.querySelector("a.k-btn[download], input[id^=gap-]"), null, { timeout: 400_000, polling: 500 });
    if (await page.locator("input[id^=gap-]").count()) {
      await shot("gap");
      while (await page.locator("input[id^=gap-]").count()) {
        await page.locator("input[id^=gap-]").first().fill("a customer in Leipzig now exports every Friday");
        await button("Put it in").first().click();
      }
      await button(/^Save and /).click();
      await page.waitForTimeout(700);
      await shot("drawing");
      await download.waitFor({ timeout: 400_000 });
    }
    log("slides drawn:", await button(/^Change slide/).count());
    await shot("result");

    const slideOne = () => page.locator(".k-car img").first().getAttribute("src");
    const before = await slideOne();
    await page.getByRole("textbox", { name: "What to change on the slide" }).fill("make the headline shorter");
    await button("Change it").click();
    await page.waitForFunction(src => document.querySelector("a.k-btn[download]") && document.querySelector(".k-car img")?.getAttribute("src") !== src, before, { timeout: 400_000, polling: 500 });
    log("slide changed by request");

    await button(/^Change slide 1 of/).click();
    await page.getByRole("heading", { name: "Words on this slide" }).waitFor();
    await shot("slide");
    await button("Back to the post").click();

    await editor.fill((await editor.inputValue()) + "\n\nEdited in the walkthrough.");
    await button("Save and redraw the slides").click();
    await download.waitFor({ state: "detached", timeout: 10_000 }).catch(() => log("redraw state not observed (fast render)"));
    await download.waitFor({ timeout: 400_000 });
    log("text edited, slides redrawn");

    await page.getByText("Other formats").click();
    const exports = await page.locator("a[download]").evaluateAll(links => links.map(link => link.getAttribute("href")));
    log("export links:", exports.join(" "));
    await fetchExports(page, exports);
    await page.goto(base + "/studio");
    await page.getByRole("navigation", { name: "Your posts" }).waitFor();
    await shot("home-posts");
    await page.getByRole("navigation", { name: "Main" }).locator("summary").click();
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Brand/ }).click();
    await page.getByText(/facts? I can quote/).waitFor();
    await page.waitForLoadState("networkidle");
    await shot("brand-page");
    writeFileSync(stateFile, JSON.stringify({ storage: await context.storageState(), postPath, exports }));
    log("WALKTHROUGH OK");
  }
} finally {
  await browser.close();
}
