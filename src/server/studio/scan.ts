/**
 * Linear scans over untrusted markup. A lazy pattern such as `<!--[\s\S]*?-->` rereads the rest of the text from every
 * unclosed opening, so a few hundred kilobytes of them would hold the event loop, and with it every visitor, for minutes.
 */

/** Longest part of one tag that is searched for attributes. */
const MAX_TAG = 4_096;

export type Span = { start: number; end: number };

/** Each stretch from an `open` match to the end of the next `close` match, left to right, without overlaps. */
export function* spans(text: string, open: RegExp, close: RegExp): Generator<Span> {
  const opening = new RegExp(open.source, "giu");
  const closing = new RegExp(close.source, "giu");
  for (let match = opening.exec(text); match; match = opening.exec(text)) {
    closing.lastIndex = opening.lastIndex;
    if (!closing.exec(text)) return;
    yield { start: match.index, end: closing.lastIndex };
    opening.lastIndex = closing.lastIndex;
  }
}

export function replaceSpans(text: string, open: RegExp, close: RegExp, replacement: string): string {
  const out: string[] = [];
  let at = 0;
  for (const { start, end } of spans(text, open, close)) {
    out.push(text.slice(at, start), replacement);
    at = end;
  }
  out.push(text.slice(at));
  return out.join("");
}

/** The opening tags of one element, each from its `<` to the first `>`. */
export function* openTags(html: string, name: string): Generator<{ at: number; tag: string }> {
  for (const { start, end } of spans(html, new RegExp(`<${name}\\b`), />/)) yield { at: start, tag: html.slice(start, Math.min(end, start + MAX_TAG)) };
}

/** What stands between the first `<name …>` and the `</name>` after it, or an empty string. */
export function firstContent(html: string, name: string): string {
  const open = spans(html, new RegExp(`<${name}\\b`), />/).next().value;
  if (!open) return "";
  const rest = html.slice(open.end);
  const close = rest.search(new RegExp(`</${name}>`, "iu"));
  return close < 0 ? "" : rest.slice(0, close);
}

export function stripTags(html: string, replacement: string): string {
  const last = html.lastIndexOf(">") + 1;
  return html.slice(0, last).replace(/<[^>]+>/gu, replacement) + html.slice(last);
}
