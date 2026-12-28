import type { CritiqueSpan } from "../../../shared/studio";
import { wordCount } from "./style";

export const placeholdersIn = (text: string) => text.match(/\[NEEDS:[^\]]*\]/gu) ?? [];

/** Drops every sentence that still waits for a detail: a finished post is written around what nobody has given. */
export function withoutGaps(text: string): string {
  if (!placeholdersIn(text).length) return text;
  const lines = text.split("\n").map(line => (placeholdersIn(line).length ? (line.match(/(?:\[NEEDS:[^\]]*\]|[^.!?…]|[.!?…](?!\s|$))+[.!?…]*\s*/gu) ?? []).filter(sentence => !sentence.includes("[NEEDS:")).join("") : line));
  return tidy(lines.join("\n"));
}

const SENTENCE_START = /(^|[.!?…]\s+|\n\s*)$/u;
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const MIN_REPEAT_WORDS = 3;
const MAX_REPEAT_OFFSET = 2;

/**
 * A rewrite sometimes returns a replacement that already carries the words right after the span, slightly changed
 * ("into my life with Labradors" before " in my life with Labradors"). Returns how much of `after` to drop: up to the
 * end of the repeated run, when the replacement's last three or more words reappear within the first words of `after`.
 */
export function repeatedLead(replacement: string, after: string): number {
  const tail = (replacement.match(WORD) ?? []).map(word => word.toLowerCase());
  const lead = [...after.slice(0, 400).matchAll(WORD)].map(match => ({ word: match[0].toLowerCase(), end: (match.index ?? 0) + match[0].length }));
  if (tail.length < MIN_REPEAT_WORDS || /[.!?…\n]/u.test(after.slice(0, lead[0]?.end ?? 0))) return 0;
  for (let offset = 0; offset <= MAX_REPEAT_OFFSET; offset += 1) {
    for (let size = Math.min(tail.length, lead.length - offset, 12); size >= MIN_REPEAT_WORDS; size -= 1) {
      const run = lead.slice(offset, offset + size);
      if (run.length === size && run.every((item, index) => item.word === tail[tail.length - size + index])) return run[size - 1].end;
    }
  }
  return 0;
}

function splice(text: string, span: string, replacement: string): string {
  const at = text.indexOf(span);
  const before = text.slice(0, at);
  let after = text.slice(at + span.length);
  if (replacement) after = after.slice(repeatedLead(replacement, after));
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

/** Leaves out the filler flags whose removal would take a long enough post below `floor` words: a full post beats a trimmed one. The rest is renumbered, because later flags take the next number. */
export function keepingLength(post: string, spans: CritiqueSpan[], floor: number): CritiqueSpan[] {
  let words = wordCount(post);
  if (words < floor) return spans;
  return spans.filter(span => {
    if (span.category !== "filler_exposition" || !span.found_in_draft) return true;
    const left = words - wordCount(span.text);
    if (left < floor) return false;
    words = left;
    return true;
  }).map((span, index) => ({ ...span, id: `S${index + 1}` }));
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
