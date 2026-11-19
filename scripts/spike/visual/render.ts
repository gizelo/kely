import { chromium, type Page } from "@playwright/test";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { slideBody, validateSlots, type SlotIssue } from "./archetypes";
import { contrast, parseColor, toneCss } from "./color";
import { looks } from "./looks";
import type { LookId, PostSpec } from "./types";

const root = path.dirname(new URL(import.meta.url).pathname);
const repo = path.resolve(root, "../../..");
const outRoot = path.join(repo, "output/spike/visual");
const allLooks = Object.keys(looks) as LookId[];

const fontFaces: [string, string, string][] = [
  ["Inter", "inter/Inter.ttf", "100 900"],
  ["Source Serif 4", "source-serif-4/SourceSerif4.ttf", "200 900"],
  ["Unbounded", "unbounded/Unbounded.ttf", "200 900"],
  ["IBM Plex Mono", "ibm-plex-mono/IBMPlexMono-Regular.ttf", "400"],
  ["IBM Plex Mono", "ibm-plex-mono/IBMPlexMono-Medium.ttf", "500"],
  ["Golos Text", "golos-text/GolosText.ttf", "400 900"],
  ["Manrope", "manrope/Manrope.ttf", "200 800"],
  ["Montserrat", "montserrat/Montserrat.ttf", "100 900"],
];

const fontCss = fontFaces
  .map(([family, file, weight]) => `@font-face{font-family:"${family}";src:url("${pathToFileURL(path.join(root, "fonts", file)).href}") format("truetype");font-weight:${weight};font-style:normal;font-display:block;}`)
  .join("\n");

interface SlideReport {
  slide: number;
  archetype: string;
  file: string;
  slotLimitIssues: SlotIssue[];
  slots: unknown[];
  regionOverflowPx: number;
  safeMarginViolations: unknown[];
  contrast: { element: string; ratio: number; required: number; pass: boolean }[];
  problems: string[];
  notes: string[];
}

async function logoHtml(spec: PostSpec, specDir: string, tone: string): Promise<string> {
  const { logo, name } = spec.brand;
  const wordmark = `<span class="wordmark" data-safe>${logo.wordmark || name}</span>`;
  if (!logo.src) return wordmark;
  if (logo.lightOnly && (tone === "inverse" || tone === "accent")) return wordmark;
  const file = path.resolve(specDir, logo.src);
  const style = logo.heightPx ? ` style="height:${logo.heightPx}px"` : "";
  if (file.endsWith(".svg")) {
    const svg = (await readFile(file, "utf8")).replace(/<\?xml[^>]*>/, "");
    return `<div class="logo" data-safe${style}>${svg}</div>`;
  }
  return `<div class="logo" data-safe${style}><img src="${pathToFileURL(file).href}" alt="${name}"></div>`;
}

async function buildHtml(spec: PostSpec, look: LookId, specDir: string): Promise<string> {
  const total = spec.slides.length;
  const slides = await Promise.all(
    spec.slides.map(async (slide, i) => {
      const tone = looks[look].tones[slide.archetype];
      const image = slide.image ? pathToFileURL(path.resolve(specDir, slide.image.src)).href : undefined;
      const kind = slide.archetype === "quote" && slide.slots.attribution ? "quote" : "statement";
      const next = i < total - 1 ? `<span class="next" aria-hidden="true">→</span>` : "";
      return `<section class="slide look-${look}" data-archetype="${slide.archetype}" data-kind="${kind}" data-tone="${tone}" lang="${spec.lang}">
  <header class="chrome top">${await logoHtml(spec, specDir, tone)}<span class="pager" data-safe>${looks[look].pager(i + 1, total)}</span></header>
  <main class="body">${slideBody(slide, image)}</main>
  <footer class="chrome bottom"><span class="handle" data-safe>${spec.brand.handle}</span>${next}</footer>
</section>`;
    }),
  );
  const brandVars = `:root{--font-heading:"${spec.brand.headingFont}",sans-serif;--font-body:"${spec.brand.bodyFont}",sans-serif;--brand-bg:${spec.brand.background};--brand-surface:${spec.brand.surface};--brand-text:${spec.brand.text};--brand-accent:${spec.brand.accent};}`;
  const css = await readFile(path.join(root, "templates/slides.css"), "utf8");
  return `<!doctype html><html lang="${spec.lang}"><head><meta charset="utf-8"><style>${fontCss}\n${brandVars}\n${toneCss(spec.brand)}\n${css}</style></head><body>${slides.join("\n")}</body></html>`;
}

function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

async function sampleContrast(png: Buffer, texts: { element: string; color: string; fontSize: number; fontWeight: number; rects: { x: number; y: number; w: number; h: number }[] }[]) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  return texts.flatMap((t) => {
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
    const large = t.fontSize >= 24 || (t.fontSize >= 18.66 && t.fontWeight >= 700);
    const required = large ? 3 : 4.5;
    const ratio = Math.round(percentile(ratios, 0.05) * 100) / 100;
    return [{ element: t.element, ratio, required, pass: ratio >= required }];
  });
}

async function renderLook(page: Page, spec: PostSpec, look: LookId, specDir: string, outDir: string): Promise<SlideReport[]> {
  await mkdir(outDir, { recursive: true });
  const htmlPath = path.join(outDir, "slides.html");
  await writeFile(htmlPath, await buildHtml(spec, look, specDir));
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  await page.evaluate("document.fonts.ready");
  await page.addScriptTag({ path: path.join(root, "templates/page.js") });
  const families = [spec.brand.bodyFont, ...looks[look].extraFonts, ...(look === "editorial" ? [] : [spec.brand.headingFont])];
  const fonts = (await page.evaluate(`window.__kelyFontsReport(${JSON.stringify(families)})`)) as { family: string; loaded: boolean }[];
  const measures = (await page.evaluate("window.__kelyMeasure()")) as {
    slots: { slot: string; atMin: boolean; overflowLines: boolean; overflowWidthPx: number; widow: string | null; hyphenated: string[]; lines: number; maxLines: number; size: number }[];
    regionOverflowPx: number;
    safe: unknown[];
    texts: Parameters<typeof sampleContrast>[1];
  }[];
  const slides = page.locator(".slide");
  const reports: SlideReport[] = [];
  for (let i = 0; i < measures.length; i++) {
    const file = path.join(outDir, `slide-${i + 1}.png`);
    await slides.nth(i).screenshot({ path: file });
  }
  await page.evaluate("document.documentElement.classList.add('measure-bg')");
  for (let i = 0; i < measures.length; i++) {
    const m = measures[i];
    const background = await slides.nth(i).screenshot();
    const contrastResults = await sampleContrast(background, m.texts);
    const slotLimitIssues = validateSlots(spec.slides[i]);
    const problems: string[] = [];
    const notes: string[] = [];
    for (const issue of slotLimitIssues) problems.push(`limit: ${issue.slot} ${issue.problem}`);
    for (const s of m.slots) {
      if (s.overflowLines) problems.push(`overflow: ${s.slot} ${s.lines}/${s.maxLines} lines at ${s.size}px`);
      if (s.overflowWidthPx > 1) problems.push(`overflow: ${s.slot} ${s.overflowWidthPx}px too wide (unbreakable word)`);
      if (s.atMin) notes.push(`min size: ${s.slot} hit floor ${s.size}px`);
      if (s.widow) notes.push(`widow: ${s.slot} ends on lone "${s.widow}"`);
      if (s.hyphenated.length) notes.push(`hyphenated: ${s.slot} ${s.hyphenated.join(", ")}`);
    }
    if (m.regionOverflowPx > 1) problems.push(`overflow: content region ${m.regionOverflowPx}px taller than its box`);
    for (const v of m.safe as { element: string }[]) problems.push(`safe margin: ${v.element}`);
    for (const c of contrastResults) if (!c.pass) problems.push(`contrast: ${c.element} ${c.ratio}:1 < ${c.required}:1`);
    for (const f of fonts) if (!f.loaded) problems.push(`font not loaded: ${f.family}`);
    reports.push({
      slide: i + 1,
      archetype: spec.slides[i].archetype,
      file: path.relative(repo, path.join(outDir, `slide-${i + 1}.png`)),
      slotLimitIssues,
      slots: m.slots,
      regionOverflowPx: m.regionOverflowPx,
      safeMarginViolations: m.safe,
      contrast: contrastResults,
      problems,
      notes,
    });
  }
  return reports;
}

async function contactSheet(page: Page, spec: PostSpec, specDir: string, brandOut: string, rendered: LookId[]) {
  const thumb = 270;
  const row = (label: string, files: string[]) =>
    `<div class="row"><div class="label">${label}</div><div class="cells">${files.map((f) => `<img src="${pathToFileURL(f).href}">`).join("")}</div></div>`;
  const rows = [
    spec.before?.length ? row("Before<br><small>current Kely renderer</small>", spec.before.map((f) => path.resolve(specDir, f))) : "",
    ...rendered.map((look) => row(`${look}<br><small>${looks[look].label}</small>`, spec.slides.map((_, i) => path.join(brandOut, look, `slide-${i + 1}.png`)))),
  ].join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}
body{margin:0;padding:40px;background:#e9e7e3;font-family:Inter;color:#1b1b1b;width:max-content}
h1{font-size:28px;margin:0 0 28px;font-weight:700;letter-spacing:-0.01em}
.row{display:flex;gap:24px;margin-bottom:28px;align-items:flex-start}
.label{width:200px;font-size:20px;font-weight:700;text-transform:capitalize}
.label small{display:block;font-weight:400;font-size:14px;line-height:1.35;color:#555;text-transform:none;margin-top:6px}
.cells{display:flex;gap:14px}
.cells img{width:${thumb}px;height:${(thumb * 1350) / 1080}px;display:block;box-shadow:0 1px 3px rgba(0,0,0,.18)}
</style></head><body><h1>${spec.brand.name}: before and after (${spec.lang})</h1>${rows}</body></html>`;
  const htmlPath = path.join(brandOut, "contact-sheet.html");
  await writeFile(htmlPath, html);
  await page.setViewportSize({ width: 1800, height: 1000 });
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  await page.evaluate("document.fonts.ready");
  await page.screenshot({ path: path.join(brandOut, "contact-sheet.png"), fullPage: true });
  await page.setViewportSize({ width: 1080, height: 1350 });
}

async function main() {
  const args = process.argv.slice(2);
  const lookArg = args.find((a) => a.startsWith("--look="))?.slice(7) ?? "all";
  let files = args.filter((a) => !a.startsWith("--"));
  if (!files.length) {
    const dir = path.join(root, "posts");
    files = (await readdir(dir)).filter((f) => f.endsWith(".json")).map((f) => path.join(dir, f));
  }
  const browser = await chromium.launch();
  const summary: Record<string, Record<string, SlideReport[]>> = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
    for (const file of files) {
      const specPath = path.resolve(file);
      const spec = JSON.parse(await readFile(specPath, "utf8")) as PostSpec;
      const specDir = path.dirname(specPath);
      const selected = lookArg === "all" ? allLooks : lookArg === "spec" ? [spec.look] : [lookArg as LookId];
      const brandOut = path.join(outRoot, spec.id);
      summary[spec.id] = {};
      for (const look of selected) {
        summary[spec.id][look] = await renderLook(page, spec, look, specDir, path.join(brandOut, look));
      }
      await writeFile(path.join(brandOut, "checks.json"), JSON.stringify(summary[spec.id], null, 2));
      await contactSheet(page, spec, specDir, brandOut, selected);
    }
  } finally {
    await browser.close();
  }
  for (const [id, byLook] of Object.entries(summary)) {
    for (const [look, reports] of Object.entries(byLook)) {
      for (const r of reports) {
        const worst = r.contrast.reduce((min, c) => Math.min(min, c.ratio / c.required), Infinity);
        const status = r.problems.length ? "FAIL" : "ok  ";
        console.log(`${status} ${id}/${look}/slide-${r.slide} ${r.archetype.padEnd(7)} contrast-margin ${worst.toFixed(2)}x${r.problems.length ? `  ${r.problems.join("; ")}` : ""}${r.notes.length ? `  [${r.notes.join("; ")}]` : ""}`);
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
