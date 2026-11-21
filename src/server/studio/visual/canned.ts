import { NEW_PICTURE, type PlanOutput } from "./plan";

export const CANNED = "[Canned]";

/** Cuts at a word boundary and marks the cut, so canned slides stay inside their limits without hiding that they were cut. */
function shorten(text: string, max: number): string {
  const chars = [...text.replace(/\s+/gu, " ").trim()];
  if (chars.length <= max) return chars.join("");
  const head = chars.slice(0, max - 1).join("");
  const space = head.lastIndexOf(" ");
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s,.;:–—-]+$/u, "")}…`;
}

const sentences = (paragraph: string) => paragraph.match(/[^.!?…]+[.!?…]*/gu)?.map(sentence => sentence.trim()).filter(Boolean) ?? [];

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
