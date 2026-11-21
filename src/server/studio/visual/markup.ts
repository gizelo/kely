import { ARCHETYPE_SLOTS, SLIDE_MOTIFS, type BrandKit, type Language, type LookId, type SlideMotif, type SlideSpec } from "../../../shared/studio";
import { isLightTone, toneCss } from "./color";
import { FONT_FACES, type ResolvedFont } from "./fonts";
import { chartFor, fallbackMotif, hashSeed, iconSvg, type ChartData } from "./graphics";
import { LOOKS } from "./looks";

export const RENDER_ORIGIN = "https://kely.render";

export type RenderLogo = { mode: "mask" | "image"; aspect: number; lightOnly: boolean };

export type RenderBrand = {
  colors: BrandKit["colors"];
  heading: ResolvedFont;
  body: ResolvedFont;
  handle: string;
  wordmark: string;
  logo: RenderLogo | null;
};

export type RenderJob = {
  slides: SlideSpec[];
  look: LookId;
  language: Language;
  brand: RenderBrand;
  /** Stable id (the post id) that seeds the graphics. */
  seed?: string;
  /** Post text and brand names a chart's figures must be grounded in; without it no chart is drawn. */
  grounding?: { text: string; names: string[] };
};

export type SlideArt = { motif: SlideMotif; seed: number; chart: ChartData | null };

/** Text for the page, keyed by data-slot; it is applied with textContent inside the page, never parsed as markup. */
export type FillData = {
  handle: string;
  wordmark: string;
  slides: { slots: Record<string, string>; pager: string; alt?: string; focus?: string; art: SlideArt }[];
};

const LOGO_MAX_WIDTH = 360;
const LOGO_HEIGHT: Record<LookId, number> = { editorial: 34, index: 30, block: 34 };
const FOCUS = /^(\d{1,3}(\.\d+)?% \d{1,3}(\.\d+)?%|(center|top|bottom|left|right)( (center|top|bottom|left|right))?)$/u;

function present(slide: SlideSpec, name: string) {
  const value = slide.slots[name];
  return typeof value === "string" && value.trim() !== "";
}

function slot(slide: SlideSpec, name: string, tag = "div", group?: string, index?: number): string {
  const rule = ARCHETYPE_SLOTS[slide.archetype][name];
  if (!rule) return "";
  if (index === undefined ? !present(slide, name) : !(slide.slots[name] as string[])[index]?.trim()) return "";
  const id = index === undefined ? name : `${name}[${index}]`;
  return `<${tag} class="slot s-${name}" data-slot="${id}" data-lines="${rule.maxLines}"${group ? ` data-group="${group}"` : ""} data-safe></${tag}>`;
}

function listIcons(slide: SlideSpec, count: number) {
  const icons = slide.art?.icons ?? [];
  return icons.length === count ? icons : null;
}

function slideBody(slide: SlideSpec, chart: ChartData | null): string {
  switch (slide.archetype) {
    case "cover":
      return `${slot(slide, "eyebrow")}<div class="stack"><div class="art-space" aria-hidden="true"></div>${slot(slide, "headline", "h1")}${slot(slide, "sub", "p")}</div>`;
    case "number": {
      const stat = (suffix: "" | "2") => present(slide, `value${suffix}`)
        ? `<div class="stat"><div class="figure">${slot(slide, `value${suffix}`, "div", "value")}${slot(slide, `context${suffix}`, "div", "context")}</div>${slot(slide, `label${suffix}`, "div", "label")}</div>`
        : "";
      const figure = chart ? `<div class="chart" data-chart="${chart.type}" aria-hidden="true"></div>` : "";
      return `${slot(slide, "eyebrow")}<div class="stats" data-count="${present(slide, "value2") ? 2 : 1}">${stat("")}${stat("2")}</div>${figure}${slot(slide, "body", "p")}`;
    }
    case "quote":
      return `${slot(slide, "eyebrow")}<figure class="stack">${slot(slide, "quote", "blockquote")}${slot(slide, "attribution", "figcaption")}</figure>`;
    case "list": {
      const items = Array.isArray(slide.slots.items) ? slide.slots.items : [];
      const icons = listIcons(slide, items.length);
      const rows = items.map((_, index) => {
        const marker = icons ? `<span class="marker" data-icon aria-hidden="true">${iconSvg(icons[index])}</span>` : `<span class="marker" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>`;
        return `<li class="item">${marker}${slot(slide, "items", "div", "items", index)}</li>`;
      }).join("");
      return `<div class="group">${slot(slide, "title", "h2")}<ol class="items" data-count="${items.length}"${icons ? " data-icons" : ""}>${rows}</ol></div>`;
    }
    case "cta":
      return `${slot(slide, "eyebrow")}<div class="stack">${slot(slide, "headline", "h2")}${slot(slide, "body", "p")}<div class="action-row"><span class="action">${slot(slide, "action", "span")}</span></div></div>`;
    case "image":
      const img = slide.image ? `<img src="${RENDER_ORIGIN}/image/${slide.image.assetId}" alt="">` : "";
      const frame = slide.image?.treatment === "screenshot"
        ? `<div class="frame" data-treatment="screenshot"><div class="window"><div class="window-bar" aria-hidden="true"><i></i><i></i><i></i></div><div class="window-view">${img}</div></div></div>`
        : `<div class="frame" data-treatment="photo">${img}</div>`;
      return `${slot(slide, "eyebrow")}${slot(slide, "headline", "h2")}${frame}${slot(slide, "caption", "p")}`;
  }
}

function logoHtml(brand: RenderBrand, look: LookId, light: boolean): string {
  const { logo } = brand;
  if (!logo || (logo.lightOnly && !light)) return `<span class="wordmark" data-safe></span>`;
  // A square mark at the height of a wide wordmark reads as a speck, so compact logos are set taller.
  const height = logo.aspect < 1.6 ? 60 : logo.aspect < 3.5 ? 46 : LOGO_HEIGHT[look];
  const width = Math.round(Math.min(LOGO_MAX_WIDTH, height * logo.aspect));
  if (logo.mode === "image") return `<div class="logo" data-safe style="height:${height}px"><img src="${RENDER_ORIGIN}/logo" alt=""></div>`;
  return `<div class="logo" data-safe style="height:${height}px"><span class="logo-mask" role="img" style="width:${width}px"></span></div>`;
}

export function buildPage(job: RenderJob, css: string): { html: string; fill: FillData } {
  const total = job.slides.length;
  const look = LOOKS[job.look];
  const variants = job.slides.map((slide, index) => {
    let run = 0;
    for (let before = index - 1; before >= 0 && job.slides[before].archetype === slide.archetype; before--) run++;
    return run % 2 === 1 ? "b" : "a";
  });
  const seed = job.seed ?? "kely";
  const arts: SlideArt[] = job.slides.map((slide, index) => ({
    motif: [slide.art?.motif, ...job.slides.map(other => other.art?.motif)].find(motif => motif && SLIDE_MOTIFS.includes(motif)) ?? fallbackMotif(seed),
    seed: hashSeed(`${seed}:${index}`),
    chart: chartFor(slide, job.grounding),
  }));
  // Cover and closing carry the motif; a quote carries it only when no neighbour already does, so it never repeats back to back.
  const bookend = (slide: SlideSpec | undefined) => slide?.archetype === "cover" || slide?.archetype === "cta";
  const drawsArt = job.slides.map((slide, index) => bookend(slide) || (slide.archetype === "quote" && !bookend(job.slides[index - 1]) && !bookend(job.slides[index + 1])));
  const sections = job.slides.map((slide, index) => {
    const tone = (variants[index] === "b" ? look.altTones : look.tones)[slide.archetype];
    const kind = slide.archetype === "quote" && present(slide, "attribution") ? "quote" : "statement";
    const next = index < total - 1 ? `<span class="next" aria-hidden="true">→</span>` : "";
    const art = drawsArt[index] ? `<div class="art" data-motif="${arts[index].motif}" aria-hidden="true"></div>` : "";
    return `<section class="slide look-${job.look}" data-archetype="${slide.archetype}" data-kind="${kind}" data-tone="${tone}" data-variant="${variants[index]}" data-total="${total}" lang="${job.language}">
  ${art}<header class="chrome top">${logoHtml(job.brand, job.look, isLightTone(job.brand.colors, tone))}<span class="pager" data-safe></span></header>
  <main class="body">${slideBody(slide, arts[index].chart)}</main>
  <footer class="chrome bottom"><span class="handle" data-safe></span>${next}</footer>
</section>`;
  });
  const fontCss = FONT_FACES.map(face => `@font-face{font-family:"${face.family}";src:url("${RENDER_ORIGIN}/fonts/${face.file}") format("truetype");font-weight:${face.weight};font-style:normal;font-display:block;}`).join("\n");
  const brandVars = `:root{--font-heading:"${job.brand.heading.family}",sans-serif;--font-body:"${job.brand.body.family}",sans-serif;}`;
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src ${RENDER_ORIGIN}; img-src ${RENDER_ORIGIN}`;
  const html = `<!doctype html><html lang="${job.language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${fontCss}\n${brandVars}\n${toneCss(job.brand.colors)}\n${css}</style></head><body>${sections.join("\n")}</body></html>`;

  const fill: FillData = {
    handle: job.brand.handle,
    wordmark: job.brand.wordmark,
    slides: job.slides.map((slide, index) => {
      const slots: Record<string, string> = {};
      for (const [name, value] of Object.entries(slide.slots)) {
        if (Array.isArray(value)) value.forEach((item, position) => { slots[`${name}[${position}]`] = item; });
        else slots[name] = value;
      }
      const focus = slide.image?.focus?.trim();
      return { slots, pager: look.pager(index + 1, total), alt: slide.image?.alt, focus: focus && FOCUS.test(focus) ? focus : undefined, art: arts[index] };
    }),
  };
  return { html, fill };
}
