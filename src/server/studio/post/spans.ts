import type { CritiqueSpan } from "../../../shared/studio";
import type { Fix } from "./prompts";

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
 * A replacement that ends its sentence carries nothing over: what follows is a sentence of its own.
 */
export function repeatedLead(replacement: string, after: string): number {
  if (/[.!?…]["'”’»)]*\s*$/u.test(replacement)) return 0;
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

/**
 * Gives the open spans the writer's fixes. A fix may take in more than the flagged words, so that nothing around them is
 * left hanging: its span then covers the whole passage. A cliché inside a changed passage is settled with it; a claim is
 * settled only by a fix that names it and takes the unproven words out. A fix that does not quote the text, misses its own flag or
 * cuts into an earlier one is ignored. Whatever is not settled stays open.
 */
export function withFixes(text: string, spans: CritiqueSpan[], fixes: Fix[]): CritiqueSpan[] {
  const taken: [number, number][] = [];
  const settled = new Map<string, CritiqueSpan>();
  const gone = new Set<string>();
  const isClaim = (span: CritiqueSpan) => span.type === "unsupported";
  // A left-out condition is added beside the flagged words, so only an unproven statement has to lose them.
  const corrects = (span: CritiqueSpan, passage: string, replacement: string) => replacement !== passage && !(span.category === "unsupported" && replacement.includes(span.text.trim()));
  const open = spans.filter(span => span.found_in_draft && span.replacement === null);
  const read = fixes.map(fix => {
    const passage = fix.passage.trim();
    const replacement = fix.replacement.trim().slice(0, 1000);
    const ids = new Set(fix.span_ids.map(id => id.trim().toUpperCase()));
    return { passage, replacement, named: open.filter(span => ids.has(span.id) && (!isClaim(span) || corrects(span, passage, replacement))) };
  });
  // Claims first: of two fixes for one sentence, the one that corrects a fact has to win.
  for (const { passage, replacement, named } of [...read.filter(fix => fix.named.some(isClaim)), ...read.filter(fix => !fix.named.some(isClaim))]) {
    const waiting = (span: CritiqueSpan) => !settled.has(span.id) && !gone.has(span.id);
    const own = named.filter(waiting);
    const from = text.indexOf(passage);
    const to = from + passage.length;
    if (!passage || passage.length > 1000 || !own.length || from < 0 || !own.every(span => passage.includes(span.text.trim())) || taken.some(([start, end]) => from < end && start < to)) continue;
    taken.push([from, to]);
    const inside = replacement === passage ? [] : open.filter(span => !own.includes(span) && waiting(span) && !isClaim(span) && passage.includes(span.text.trim()));
    const first = own.find(isClaim) ?? own[0];
    settled.set(first.id, { ...first, text: passage, replacement });
    for (const span of [...own, ...inside]) if (span !== first) gone.add(span.id);
  }
  return spans.filter(span => !gone.has(span.id)).map(span => settled.get(span.id) ?? span);
}

/**
 * Applies each replacement once, in order, to the first verbatim occurrence of its span; a span whose
 * text is not present (never was, or an earlier replacement consumed it) is left unapplied, and so is one the writer
 * returned unchanged.
 */
export function applySpans(post: string, spans: CritiqueSpan[]): { text: string; spans: CritiqueSpan[] } {
  let text = post;
  const result = spans.map(span => {
    if (span.replacement === null || span.replacement === span.text || !span.text || !text.includes(span.text)) return { ...span, applied: false };
    text = splice(text, span.text, span.replacement.trim());
    return { ...span, applied: true };
  });
  return { text: tidy(text), spans: result };
}
