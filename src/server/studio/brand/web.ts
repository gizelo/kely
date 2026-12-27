import type { Brand } from "../../../shared/studio";
import { callModel, STUDIO_MODELS } from "../openai";
import { heartbeat } from "../background";
import { sameSite, SafeFetcher } from "./net";
import { webFactsMessages, webFactsOutputSchema } from "./prompts";
import { verifyFacts, type CandidateFact, type SourcePage } from "./quotes";
import { publicPageText } from "./site";

const MAX_SEARCHES = 3;
const MAX_PAGES = 6;
const MAX_WEB_FACTS = 6;

/** Opens the pages a search named, so that what was taken from them can be checked. */
export async function publicPages(addresses: string[]): Promise<SourcePage[]> {
  const urls = [...new Set(addresses)].filter(url => url.length <= 2000).slice(0, MAX_PAGES);
  const fetcher = new SafeFetcher();
  try {
    return (await Promise.all(urls.map(url => publicPageText(fetcher, url)))).filter(page => page !== null);
  } finally {
    fetcher.close();
  }
}

/** What other public pages say about the business, each fact with a quote found on its page. Nothing in canned mode. */
export async function webFacts(ownerId: string, brand: Pick<Brand, "id" | "name" | "website" | "language">, about: string, known: CandidateFact[]): Promise<CandidateFact[]> {
  const { output } = await callModel({
    step: "brand_web", ...STUDIO_MODELS.webFacts, webSearches: MAX_SEARCHES, ownerId, brandId: brand.id, schema: webFactsOutputSchema, canned: () => ({ facts: [] }),
    messages: webFactsMessages({ name: brand.name, website: brand.website, language: brand.language, about, facts: known }),
  });
  const home = new URL(brand.website);
  const pages = await publicPages(output.facts.map(fact => fact.url));
  await heartbeat();
  const { kept } = verifyFacts(output.facts, pages);
  return kept.slice(0, MAX_WEB_FACTS).map(fact => (sameSite(home, new URL(fact.url)) ? fact : { ...fact, source: "web" as const }));
}
