import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Browser, Page } from "@playwright/test";
import sharp from "sharp";
import { slotIssues, type SlideCheck } from "../../../shared/studio";
import { AppError } from "../../errors";
import { OFFLINE_CHROMIUM_ARGS } from "../brand/net";
import { chromiumEnv, studioRenderNoSandbox } from "../env";
import { contrast } from "../media/color";
import { parseColor } from "./color";
import { FONT_FACES } from "./fonts";
import { LOOKS } from "./looks";
import { buildPage, RENDER_ORIGIN, type RenderJob } from "./markup";

export const SLIDE_WIDTH = 1080;
export const SLIDE_HEIGHT = 1350;

// Read from the source tree at run time: the webpack bundle of the route has no stable location for these files.
const VISUAL_ROOT = path.join(process.cwd(), "src/server/studio/visual");
const IDLE_CLOSE_MS = 60_000;
const RENDER_DEADLINE_MS = 90_000;
const UNWIND_MS = 5_000;

export type Resource = { body: Buffer; contentType: string };

type BrowserState = { browser: Promise<Browser> | null; timer: NodeJS.Timeout | null; queue: Promise<unknown> };
// Kept on globalThis so a dev-server hot reload reuses the browser instead of leaking a new one per reload.
const state: BrowserState = ((globalThis as { __kelyStudioRenderer?: BrowserState }).__kelyStudioRenderer ??= { browser: null, timer: null, queue: Promise.resolve() });

function launch(): Promise<Browser> {
  const pending: Promise<Browser> = (async () => {
    // A plain dynamic import would be bundled by webpack; Playwright must load from node_modules at run time.
    const { chromium } = (await import(/* webpackIgnore: true */ "@playwright/test")) as typeof import("@playwright/test");
    const unsandboxed = studioRenderNoSandbox();
    // Without the sandbox there is nothing for the zygote and a separate GPU process to isolate; dropping them saves memory.
    const lean = unsandboxed ? ["--no-zygote", "--in-process-gpu"] : [];
    const browser = await chromium.launch({ headless: true, chromiumSandbox: !unsandboxed, env: chromiumEnv(), args: [...OFFLINE_CHROMIUM_ARGS, "--disable-gpu", "--font-render-hinting=none", ...lean] });
    browser.on("disconnected", () => { if (state.browser === pending) state.browser = null; });
    return browser;
  })();
  return pending;
}

function scheduleIdleClose() {
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    const pending = state.browser;
    state.browser = null;
    state.timer = null;
    void pending?.then(browser => browser.close()).catch(() => undefined);
  }, IDLE_CLOSE_MS);
  state.timer.unref();
}

export async function closeRenderer() {
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  const pending = state.browser;
  state.browser = null;
  await pending?.then(browser => browser.close()).catch(() => undefined);
}

/**
 * Renders run one at a time in one shared browser, which bounds memory to a single page. A render that outlives the
 * deadline closes the browser, so its pending calls fail and the next render launches a fresh one.
 */
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = state.queue.then(() => withDeadline(work));
  state.queue = run.catch(() => undefined);
  return run;
}

async function withDeadline<T>(work: () => Promise<T>): Promise<T> {
  const job = work();
  let timer: NodeJS.Timeout | undefined;
  const expired = Symbol("expired");
  const deadline = new Promise<typeof expired>(resolve => { timer = setTimeout(() => resolve(expired), RENDER_DEADLINE_MS); });
  try {
    const first = await Promise.race([job, deadline]);
    if (first !== expired) return first;
  } finally {
    clearTimeout(timer);
  }
  await closeRenderer();
  await Promise.race([job.catch(() => undefined), new Promise(resolve => setTimeout(resolve, UNWIND_MS))]);
  throw new AppError("render_timeout", "Drawing the slides took too long. Try again.", 504);
}

/**
 * Opens a page in a fresh context where every request is answered from `resources` (keyed by path on the
 * render origin) or aborted. `blocked` collects every URL that was refused, so callers can assert none occurred.
 */
export async function withSandboxedPage<T>(resources: Map<string, Resource>, work: (page: Page, blocked: string[]) => Promise<T>): Promise<T> {
  return exclusive(async () => {
    if (state.timer) clearTimeout(state.timer);
    const pending = (state.browser ??= launch());
    let browser: Browser;
    try {
      browser = await pending;
    } catch (error) {
      if (state.browser === pending) state.browser = null;
      throw error;
    }
    const context = await browser.newContext({ viewport: { width: SLIDE_WIDTH, height: SLIDE_HEIGHT }, deviceScaleFactor: 1, serviceWorkers: "block", acceptDownloads: false });
    const blocked: string[] = [];
    try {
      await context.route("**/*", route => {
        const url = new URL(route.request().url());
        const resource = url.origin === RENDER_ORIGIN ? resources.get(url.pathname) : undefined;
        if (!resource) {
          blocked.push(url.href.slice(0, 300));
          return route.abort("blockedbyclient");
        }
        return route.fulfill({ status: 200, body: resource.body, contentType: resource.contentType, headers: { "cache-control": "no-store" } });
      });
      await context.routeWebSocket(/.*/u, socket => {
        blocked.push(socket.url().slice(0, 300));
        void socket.close();
      });
      const page = await context.newPage();
      return await work(page, blocked);
    } finally {
      await context.close().catch(() => undefined);
      if (state.browser === pending) scheduleIdleClose();
    }
  });
}

type SlotMeasure = { slot: string; atMin: boolean; overflowLines: boolean; overflowWidthPx: number; lines: number; maxLines: number; size: number; min: number };
type TextBox = { element: string; color: string; fontSize: number; fontWeight: number; graphic?: boolean; rects: { x: number; y: number; w: number; h: number }[] };
export type SlideMeasure = {
  slots: SlotMeasure[];
  regionOverflowPx: number;
  safe: { element: string }[];
  texts: TextBox[];
  text: Record<string, string>;
  elements: number;
};

function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

/** Contrast of each text colour against the pixels actually under it, from a render with all text made transparent. */
async function sampleContrast(png: Buffer, texts: TextBox[]) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  return texts.flatMap(t => {
    const fg = parseColor(t.color);
    const ratios: number[] = [];
    for (const r of t.rects) {
      for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(info.height, r.y + r.h); y += 3) {
        for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(info.width, r.x + r.w); x += 3) {
          const o = (y * info.width + x) * info.channels;
          ratios.push(contrast(fg, [data[o], data[o + 1], data[o + 2]]));
        }
      }
    }
    if (!ratios.length) return [];
    const large = t.graphic || t.fontSize >= 24 || (t.fontSize >= 18.66 && t.fontWeight >= 700);
    const required = large ? 3 : 4.5;
    const ratio = Math.round(percentile(ratios, 0.05) * 100) / 100;
    return [{ element: t.element, ratio, required }];
  });
}

let staticFiles: Promise<{ css: string; script: string; fonts: Map<string, Resource> }> | null = null;
function loadStatic() {
  staticFiles ??= (async () => {
    const [css, art, page] = await Promise.all(["slides.css", "art.js", "page.js"].map(file => readFile(path.join(VISUAL_ROOT, "templates", file), "utf8")));
    const script = `${art}\n${page}`;
    const fonts = new Map<string, Resource>();
    for (const face of FONT_FACES) fonts.set(`/fonts/${face.file}`, { body: await readFile(path.join(VISUAL_ROOT, "fonts", face.file)), contentType: "font/ttf" });
    return { css, script, fonts };
  })().catch(error => { staticFiles = null; throw error; });
  return staticFiles;
}

export type RenderAssets = { logo: Resource | null; images: Map<string, Resource> };
export type RenderResult = { pngs: Buffer[]; checks: SlideCheck[][]; measures: SlideMeasure[]; blocked: string[]; milliseconds: number };

export async function renderSlideSet(job: RenderJob, assets: RenderAssets): Promise<RenderResult> {
  const started = performance.now();
  const { css, script, fonts } = await loadStatic();
  const { html, fill } = buildPage(job, css);
  const resources = new Map(fonts);
  resources.set("/slides.html", { body: Buffer.from(html, "utf8"), contentType: "text/html; charset=utf-8" });
  if (assets.logo) resources.set("/logo", assets.logo);
  for (const [id, image] of assets.images) resources.set(`/image/${id}`, image);

  return withSandboxedPage(resources, async (page, blocked) => {
    await page.goto(`${RENDER_ORIGIN}/slides.html`, { waitUntil: "load" });
    await page.evaluate(script);
    await page.evaluate(data => (window as unknown as { __kelyFill: (value: unknown) => void }).__kelyFill(data), fill);
    await page.evaluate("document.fonts.ready");
    const families = [...new Set([job.brand.body.family, job.brand.heading.family, ...LOOKS[job.look].extraFonts])];
    const fontReport = (await page.evaluate(`window.__kelyFontsReport(${JSON.stringify(families)})`)) as { family: string; loaded: boolean }[];
    const measures = (await page.evaluate("window.__kelyMeasure()")) as SlideMeasure[];
    const slides = page.locator(".slide");
    const pngs: Buffer[] = [];
    for (let i = 0; i < measures.length; i++) pngs.push(await slides.nth(i).screenshot({ type: "png" }));
    await page.evaluate("document.documentElement.classList.add('measure-bg')");
    const checks: SlideCheck[][] = [];
    for (let i = 0; i < measures.length; i++) {
      const background = await slides.nth(i).screenshot({ type: "png" });
      checks.push(slideChecks(job, i, measures[i], await sampleContrast(background, measures[i].texts), fontReport));
    }
    return { pngs, checks, measures, blocked, milliseconds: Math.round(performance.now() - started) };
  });
}

const cut = (text: string) => text.slice(0, 300);

function slideChecks(job: RenderJob, index: number, measure: SlideMeasure, contrasts: { element: string; ratio: number; required: number }[], fonts: { family: string; loaded: boolean }[]): SlideCheck[] {
  const checks: SlideCheck[] = [];
  const add = (check: SlideCheck) => { if (checks.length < 60) checks.push({ ...check, slot: check.slot.slice(0, 40), message: cut(check.message) }); };
  for (const issue of slotIssues(job.slides[index])) add({ kind: "limit", severity: "error", slot: issue.slot, message: `Over the slot limit: ${issue.problem}.` });
  for (const s of measure.slots) {
    if (s.overflowLines) add({ kind: "overflow", severity: "error", slot: s.slot, message: `Runs to ${s.lines} lines where ${s.maxLines} fit, even at ${s.size}px.` });
    if (s.overflowWidthPx > 1) add({ kind: "overflow", severity: "error", slot: s.slot, message: `A word is ${s.overflowWidthPx}px wider than the column.` });
    if (s.atMin) add({ kind: "min_size", severity: "warning", slot: s.slot, message: `Set at the smallest allowed size (${s.size}px); shorter text would read better.` });
  }
  if (measure.regionOverflowPx > 1) add({ kind: "overflow", severity: "error", slot: "", message: `The content is ${measure.regionOverflowPx}px taller than the slide allows.` });
  for (const v of measure.safe) add({ kind: "margin", severity: "error", slot: v.element, message: "Reaches into the outer 56px safe margin." });
  for (const c of contrasts) if (c.ratio < c.required) add({ kind: "contrast", severity: "error", slot: c.element, message: `Contrast ${c.ratio}:1 against the real background; WCAG needs ${c.required}:1.` });
  for (const f of fonts) if (!f.loaded) add({ kind: "font", severity: "error", slot: "", message: `${f.family} did not load.` });
  if (index === 0) {
    const substituted = new Map([job.brand.heading, job.brand.body].filter(font => font.substituted).map(font => [font.requested, font.family]));
    for (const [requested, family] of substituted) add({ kind: "font", severity: "info", slot: "", message: `${requested} is not bundled; set in ${family} instead.` });
  }
  return checks;
}
