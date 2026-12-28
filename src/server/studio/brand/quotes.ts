/**
 * Comparison form for quote checks. Case is folded because rendered text follows CSS text-transform,
 * and spacing before punctuation is removed because static extraction puts a space wherever a tag was.
 */
export function comparable(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[­​-‍﻿]/gu, "")
    .replace(/[‘’‚‛′`´]/gu, "'")
    .replace(/[“”„‟″«»]/gu, '"')
    .replace(/[‐-―−]/gu, "-")
    .replace(/\s+/gu, " ")
    .replace(/ ([.,;:!?)\]%])/gu, "$1")
    .replace(/([(\[]) /gu, "$1")
    .trim()
    .toLocaleLowerCase("en");
}

const ELISION = /\s*(?:\[\s*(?:\.\.\.|…)\s*\]|\.\.\.|…)\s*/u;

/** The passages a quote consists of; " [...] " joins passages from the same page. */
export function quoteSegments(quote: string) {
  return quote.split(ELISION).map(comparable).filter(segment => segment.length > 0);
}

/** True when every passage of the quote occurs in the page text and the passages together carry real content. */
export function quoteOccursIn(quote: string, pageText: string) {
  const segments = quoteSegments(quote);
  if (segments.length === 0 || segments.length > 4) return false;
  if (segments.join(" ").length < 15) return false;
  if (segments.some(segment => segment.length < 4)) return false;
  const page = comparable(pageText);
  return segments.every(segment => page.includes(segment));
}

/** `source` is absent for a fact from the brand's own site. */
export type CandidateFact = { claim: string; url: string; quote: string; source?: "web" };
export type SourcePage = { url: string; text: string };

/**
 * Keeps only facts whose quote occurs in a fetched page. A quote found on a different page than the one the model named
 * keeps the fact with the url corrected; a quote found nowhere drops the fact. Duplicate quotes are dropped.
 */
export function verifyFacts(candidates: CandidateFact[], pages: SourcePage[]): { kept: CandidateFact[]; dropped: CandidateFact[] } {
  const kept: CandidateFact[] = [];
  const dropped: CandidateFact[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = quoteSegments(candidate.quote).join(" ");
    const named = pages.find(page => page.url === candidate.url);
    const page = named && quoteOccursIn(candidate.quote, named.text) ? named : pages.find(item => quoteOccursIn(candidate.quote, item.text));
    if (!page || seen.has(key) || !candidate.claim.trim()) { dropped.push(candidate); continue; }
    seen.add(key);
    kept.push({ claim: candidate.claim.trim(), url: page.url, quote: candidate.quote.replace(/\s+/gu, " ").trim() });
  }
  return { kept, dropped };
}

/** Keeps phrases that occur verbatim (in the comparison form) in at least one of the texts. */
export function phrasesFoundIn(phrases: string[], texts: string[]) {
  const haystacks = texts.map(comparable);
  return phrases.filter(phrase => {
    const needle = comparable(phrase);
    return needle.length >= 3 && haystacks.some(text => text.includes(needle));
  });
}

const LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "i", і: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u",
  ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "i", ь: "", э: "e", ю: "iu", я: "ia", ß: "ss", ø: "o", ł: "l", æ: "ae", œ: "oe", đ: "d", ı: "i",
};
/** Spellings of one sound are made equal, because addresses write the same word in several ways. */
const SAME_SOUND: [RegExp, string][] = [[/shch/gu, "sh"], [/[kg]h|g/gu, "h"], [/[yj]/gu, "i"], [/w/gu, "v"], [/ck|q|c(?!h)/gu, "k"], [/(.)\1+/gu, "$1"]];

/** The words of a text in a form in which "Кераміка" and "keramika" are one word. Letters and digits are kept apart: "iPhone17" is two words. */
export function foldWords(text: string): string[] {
  const plain = text.toLowerCase().normalize("NFKD").replace(/[\p{M}'’ʼ`]/gu, "").replace(/[\u0400-\u04ffßøłæœđı]/gu, letter => LATIN[letter] ?? letter);
  return (plain.match(/\p{L}+|\p{N}+/gu) ?? []).map(word => (/^\p{N}/u.test(word) ? word : SAME_SOUND.reduce((sounds, [from, to]) => sounds.replace(from, to), word))).filter(Boolean);
}

const EMPTY_WORDS = new Set(foldWords("the a an and or for with about from our your new now of in on at to is are we this that my post"));

/** What `query` is about, without filler and the words in `except`, such as the brand's own name. */
export function subjectWords(query: string, except = ""): string[] {
  const dull = new Set(foldWords(except));
  const words = [...new Set(foldWords(query))].filter(word => !EMPTY_WORDS.has(word) && (word.length > 1 || /\p{N}/u.test(word)));
  const telling = words.filter(word => !dull.has(word));
  return telling.length ? telling : words;
}

/** The share of `words` found in `text`; endings may differ, numbers may not. */
export function shareFound(words: string[], text: string): number {
  if (!words.length) return 0;
  const there = foldWords(text);
  const has = (word: string) => /^\p{N}/u.test(word) || word.length <= 4 ? there.includes(word) : there.some(other => other.startsWith(word.slice(0, Math.max(4, word.length - 2))));
  return words.filter(has).length / words.length;
}
