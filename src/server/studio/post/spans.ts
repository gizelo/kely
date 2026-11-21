import type { CritiqueSpan } from "../../../shared/studio";

export const placeholdersIn = (text: string) => text.match(/\[NEEDS:[^\]]*\]/gu) ?? [];

const SENTENCE_START = /(^|[.!?…]\s+|\n\s*)$/u;

function splice(text: string, span: string, replacement: string): string {
  const at = text.indexOf(span);
  const before = text.slice(0, at);
  let after = text.slice(at + span.length);
  if (replacement === "" && SENTENCE_START.test(before)) {
    // Removing a sentence opener leaves "..., rest" or a lowercase start; tidy the seam.
    after = after.replace(/^[ \t]*[,;:—–-][ \t]*/u, "");
    after = after.replace(/^([ \t]*)(\p{Ll})/u, (_, space: string, letter: string) => space + letter.toUpperCase());
  }
  return before + replacement + after;
}

export function tidy(text: string): string {
  return text
    .split("\n")
    .map(line => line.replace(/[ \t]{2,}/gu, " ").replace(/[ \t]+([.,;:!?…])/gu, "$1").trim())
    .filter(line => !/^[.,;:!?…—–-]+$/u.test(line))
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

/**
 * Applies each replacement once, in order, to the first verbatim occurrence of its span; a span whose
 * text is not present (never was, or an earlier replacement consumed it) is left unapplied.
 */
export function applySpans(post: string, spans: CritiqueSpan[]): { text: string; spans: CritiqueSpan[] } {
  let text = post;
  const result = spans.map(span => {
    if (span.replacement === null || !span.text || !text.includes(span.text)) return { ...span, applied: false };
    text = splice(text, span.text, span.replacement.trim());
    return { ...span, applied: true };
  });
  return { text: tidy(text), spans: result };
}
