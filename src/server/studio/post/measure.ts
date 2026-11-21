const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}%$€]+/u).filter(Boolean);

/** Word-level Levenshtein distance divided by the longer text's word count: 0 identical, 1 nothing kept. */
export function normalisedEditDistance(from: string, to: string): number {
  const a = words(from);
  const b = words(to);
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return Number((previous[b.length] / longest).toFixed(4));
}

function trigrams(text: string): Set<string> {
  const tokens = words(text);
  const grams = new Set<string>();
  for (let index = 0; index + 2 < tokens.length; index++) grams.add(tokens.slice(index, index + 3).join(" "));
  return grams;
}

const sentences = (text: string) => new Set(text.split(/(?<=[.!?…])\s+|\n+/u).map(sentence => words(sentence).join(" ")).filter(sentence => sentence.split(" ").length >= 4));

export type Overlap = { trigramJaccard: number; sharedTrigramShare: number; sharedSentences: number };

/**
 * Mean over all pairs of variants: Jaccard of word-trigram sets, the share of a variant's trigrams that
 * also occur in the other (averaged both ways), and the total count of identical sentences of four or more words.
 */
export function variantOverlap(texts: string[]): Overlap {
  let jaccard = 0;
  let share = 0;
  let shared = 0;
  let pairs = 0;
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = trigrams(texts[i]);
      const b = trigrams(texts[j]);
      const common = [...a].filter(gram => b.has(gram)).length;
      jaccard += common / Math.max(1, a.size + b.size - common);
      share += (common / Math.max(1, a.size) + common / Math.max(1, b.size)) / 2;
      const sa = sentences(texts[i]);
      shared += [...sentences(texts[j])].filter(sentence => sa.has(sentence)).length;
      pairs++;
    }
  }
  const mean = (value: number) => Number((pairs ? value / pairs : 0).toFixed(4));
  return { trigramJaccard: mean(jaccard), sharedTrigramShare: mean(share), sharedSentences: shared };
}
