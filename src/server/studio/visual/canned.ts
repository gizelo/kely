import type { DesignBrief, DesignOutput, RevisionOutput } from "./design";
import { NEW_PICTURE, type PlanOutput } from "./plan";
import { FALLBACK_KIT } from "./tokens";

export const CANNED = "[Canned]";

/** Cuts at a word boundary and marks the cut, so canned slides stay inside their limits without hiding that they were cut. */
export function shorten(text: string, max: number): string {
  const chars = [...text.replace(/\s+/gu, " ").trim()];
  if (chars.length <= max) return chars.join("");
  const head = chars.slice(0, max - 1).join("");
  const space = head.lastIndexOf(" ");
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s,.;:–—-]+$/u, "")}…`;
}

export const sentences = (paragraph: string) => paragraph.match(/[^.!?…]+[.!?…]*/gu)?.map(sentence => sentence.trim()).filter(Boolean) ?? [];

/**
 * Stands in for the slide-plan model when live calls are off: slides cut from the final text in order and labelled
 * as canned. It never adds words beyond the label, so it passes the same grounding checks as a real plan.
 */
export function cannedPlanOutput(finalText: string, handle: string, pictures = false, reuse?: string): PlanOutput {
  const paragraphs = finalText.split(/\n\s*\n/u).map(paragraph => paragraph.trim()).filter(Boolean);
  const lines = paragraphs.flatMap(sentences).filter(line => !/\[needs\b/iu.test(line));
  const eyebrow = `${CANNED} not a model plan`;
  const cover = { archetype: "cover" as const, eyebrow, headline: shorten(lines[0] ?? finalText, 72), sub: lines[1] ? shorten(lines[1], 110) : "" };
  if (lines.length < 6) return { format: "single", motif: "grid", slides: [cover] };
  const items = lines.slice(2, -1).slice(0, 4).map(line => shorten(line, 70));
  const last = lines[lines.length - 1];
  const close = handle && [...handle].length <= 28
    ? { archetype: "cta" as const, eyebrow: CANNED, headline: shorten(last, 70), body: "", action: handle }
    : { archetype: "quote" as const, eyebrow: CANNED, quote: shorten(last, 150), attribution: "" };
  const picture = { archetype: "image" as const, photo: reuse ?? NEW_PICTURE, picture: reuse ? "" : `${CANNED} soft tiles in the brand colours`, eyebrow: "", headline: `${CANNED} picture slide`, caption: "" };
  const list = { archetype: "list" as const, title: `${CANNED} lines from the text`, items, icons: [] };
  return { format: "carousel", motif: "grid", slides: pictures ? [cover, picture, list, close] : [cover, list, close] };
}

const escape = (text: string) => text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");

/** Stands in for the design call: slides cut from the caption, in the brand's colours, each labelled as canned. */
export function cannedDesign({ brand, post, caption, images }: DesignBrief): DesignOutput {
  const { colors, fonts } = brand.kit ?? FALLBACK_KIT;
  const lines = (caption ?? post.idea).split(/\n+/u).flatMap(sentences).filter(line => !/\[needs\b/iu.test(line));
  const label = `<p class="canned">${CANNED} no model designed this</p>`;
  const logo = images.find(image => image.name.startsWith("logo."));
  const photo = images.find(image => image !== logo);
  const headline = (text: string) => `<h1>${escape(shorten(text, 80))}</h1>`;
  const slides = [`<div class="plain">${label}${headline(lines[0] ?? post.idea)}</div>`];
  if (photo) slides.push(`<div class="photo"><img src="assets/${photo.name}" alt=""><div>${label}${headline(lines[1] ?? brand.name)}</div></div>`);
  if (lines.length > 2) slides.push(`<div class="accent">${label}<ol>${lines.slice(2, 5).map(line => `<li>${escape(shorten(line, 80))}</li>`).join("")}</ol></div>`);
  slides.push(`<div class="plain">${label}${logo ? `<div class="mark"><img src="assets/${logo.name}" alt="${escape(brand.name)}"></div>` : headline(brand.name)}</div>`);
  const css = [
    `.slide{font-family:"${fonts.body}",Inter,sans-serif;background:${colors.background};color:${colors.text}}`,
    ".plain,.accent{height:100%;padding:90px 80px;display:flex;flex-direction:column;justify-content:space-between}",
    `h1{font-family:"${fonts.heading}",Manrope,sans-serif;font-size:96px;line-height:1.06;font-weight:700}`,
    `.canned{font-size:30px;font-weight:600;align-self:flex-start;padding:14px 24px;border:3px solid currentColor;border-radius:999px;display:inline-block}`,
    `.accent{background:${colors.surface}}.accent li{font-size:52px;line-height:1.25;margin:0 0 40px 60px}`,
    `.photo img{width:1080px;height:675px;object-fit:cover}.photo>div{padding:60px 80px}.photo h1{font-size:84px;margin-top:40px}`,
    ".mark{background:#777;padding:60px;border-radius:40px}.mark img{width:600px;max-height:400px;object-fit:contain}",
  ].join("");
  return { story: `${CANNED} no story`, css, slides: slides.map(html => ({ html })) };
}

export const cannedRevision = (): RevisionOutput => ({ problems: [], extra_css: "", replaced: [] });

/** Stands in for a change in the owner's words: the request is written on the requested slide, so the change can be seen. */
export function cannedWordEdit(slides: string[], request: string, index = 0, photos: string[] = []): RevisionOutput {
  const note = `<p class="canned" style="position:absolute;left:80px;top:190px;max-width:900px">${CANNED} asked: ${escape(shorten(request, 90))}</p>`;
  const width = 920 / photos.length;
  const picture = photos.map((photo, at) => `<img src="assets/${photo}" alt="" style="position:absolute;left:${80 + at * width}px;bottom:80px;width:${width}px;height:760px;object-fit:cover">`).join("");
  return { problems: [], extra_css: "", replaced: [{ slide: index + 1, html: `${slides[index]}${picture}${note}` }] };
}
