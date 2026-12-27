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
