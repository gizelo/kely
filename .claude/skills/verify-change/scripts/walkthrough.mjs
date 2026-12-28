// Headless guest walkthrough: landing → first screen → idea → chat → finished post → changes by request and undo → export.
// Usage: node walkthrough.mjs <baseUrl> <site> <stateFile>          full flow, saves cookies and export URLs to stateFile
//        node walkthrough.mjs <baseUrl> --recheck <stateFile>        after a restart: downloads the saved exports again
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

// WALK_SHOTS=<path prefix> saves a picture of every step on a desktop and a phone width.
// WALK_CODE=<personal code> signs in with it, for a server that asks for codes.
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
    if (!proxied) await Promise.all(["/", "/studio", `/studio/post/${unknown}`, `/studio/brand/${unknown}`, "/api/studio/brands", "/api/auth/get-session"].map(path => context.request.get(new URL(path, base).href)));
    await page.goto(base + "/");
    await page.waitForTimeout(3_000);
    await page.goto(base + "/");
    log("landing:", await page.title());
    await shot("landing");
    await page.getByRole("textbox", { name: "Your website" }).fill(site);
    await button("Create my first post").click();
    if (process.env.WALK_CODE) {
      await page.waitForURL(/\/studio\/sign-in/);
      await page.getByRole("textbox").first().fill(process.env.WALK_CODE);
      await page.keyboard.press("Enter");
    }
    await page.waitForURL(/\/studio\/brand\/[0-9a-f-]+/, { timeout: 120_000 });
    log("brand page:", page.url());
    await shot("reading");

    const say = page.getByRole("textbox", { name: "What’s new" });
    await say.waitFor({ timeout: 300_000 });
    log("first screen:", (await page.locator("h1").first().textContent())?.trim());
    await shot("first");
    const brandPath = new URL(page.url()).pathname;
    await say.fill("make the post: a six-slide carousel now downloads as one PDF in a few seconds");
    await button("Send").click();
    await page.waitForURL(/\/studio\/post\/[0-9a-f-]{36}/, { timeout: 120_000 });
    const postPath = new URL(page.url()).pathname;
    const postId = postPath.split("/").at(-1);
    log("post page:", postPath);

    // The page keeps itself up to date; the state is read beside it, so that the script does not depend on wording.
    const until = async (done, what) => {
      for (const start = Date.now(); Date.now() - start < 60_000; await page.waitForTimeout(700)) {
        const { post } = await page.evaluate(async id => (await fetch(`/api/studio/posts/${id}`)).json(), postId);
        if (post.error) throw new Error(`${what}: ${JSON.stringify(post.error)}`);
        if (done(post)) return post;
      }
      throw new Error(`${what}: no result in time`);
    };
    const talked = await until(post => !post.thinking && post.messages.some(message => message.author === "kely"), "the first answer");
    await shot("chat");
    if (talked.status === "draft") await button(/^(Make|Yes, make)/).first().click();
    await until(post => post.status === "ready" && !post.thinking, "making the post");
    log("post ready");
    await shot("result");

    const field = page.getByRole("textbox", { name: "Message to Kely" });
    const undo = button("Undo this change");
    const changes = post => post.messages.filter(message => message.card?.kind === "change").length;
    for (const request of ["Make the caption shorter", "Make the headline on the picture shorter"]) {
      const before = changes(await until(post => !post.thinking, "waiting"));
      await field.fill(request);
      await button("Send").click();
      const { messages } = await until(post => changes(post) > before && post.status === "ready" && !post.thinking, request);
      await page.getByText(messages.at(-1).text, { exact: true }).last().waitFor(); // the page polls, so it can be a step behind
      log("changed:", request);
    }
    await shot("changed");
    await undo.last().click();
    await until(post => post.messages.findLast(message => message.card?.kind === "change").card.undone, "undo");
    log("last change undone");

    const exports = [`/api/studio/posts/${postId}/export`];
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
