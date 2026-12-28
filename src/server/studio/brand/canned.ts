import type { BrandExample } from "../../../shared/studio";
import type { BriefOutput, FactsOutput, promptPages } from "./prompts";

export const CANNED = "[Canned]";

/**
 * Stand-in for the facts model: real sentences lifted from the fetched pages, so the same quote check runs on them.
 * Only the claims are placeholders.
 */
export function cannedFacts(pages: ReturnType<typeof promptPages>): FactsOutput {
  const perPage = pages.map(page => page.text
    .split(/\n+|(?<=[.!?])\s+(?=\p{Lu})/u)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length >= 40 && sentence.length <= 240 && sentence.split(/\s+/u).length >= 6)
    .map(quote => ({ page: page.id, quote })));
  const facts: FactsOutput["facts"] = [];
  for (let round = 0; facts.length < 8 && perPage.some(list => list.length > round); round += 1) {
    for (const list of perPage) {
      const item = list[round];
      if (item && facts.length < 8) facts.push({ ...item, claim: `${CANNED} The site says this; no model wrote the claim.` });
    }
  }
  return { facts, address: "unclear" };
}

export function cannedBrief(name: string, examples: BrandExample[]): BriefOutput {
  return {
    audience: `${CANNED} People who would buy from ${name}. No model wrote this brief.`,
    positioning: [`${CANNED} Placeholder position, resting on the facts above.`],
    opinions: [],
    voice: examples.length
      ? `${CANNED} Placeholder voice note; ${examples.length} example post(s) were supplied but not read by a model.`
      : `${CANNED} Placeholder voice note taken from no real reading.`,
    phrases: [],
    sample: "",
    avoid: ["game-changer", "revolutionary"],
    constraints: [`${CANNED} Placeholder constraint: make no claim beyond the facts.`],
    short: { is: `${CANNED} a placeholder description`, audience: `${CANNED} placeholder readers`, voice: `${CANNED} like a placeholder` },
    topics: [`${CANNED} the site has a first piece of news`, `${CANNED} the site has a second piece of news`, `${CANNED} a third thing could be told today`],
  };
}
