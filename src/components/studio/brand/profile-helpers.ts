import type { BrandVM } from "../view";
import { plain } from "./plain";

export function suggestions(brand: Pick<BrandVM, "brief" | "facts">) {
  const sources = [...(brand.brief?.topics ?? []), ...brand.facts.map(fact => fact.claim)];
  const seen = new Set<string>();
  const ideas: string[] = [];
  for (const source of sources) {
    const idea = plain(source).replace(/\.$/u, "");
    const key = idea.toLowerCase().replace(/\s+/gu, " ");
    if (idea && idea.length <= 160 && !seen.has(key)) {
      ideas.push(idea);
      seen.add(key);
    }
    if (ideas.length === 3) break;
  }
  return ideas;
}

export function descriptionOf(brand: Pick<BrandVM, "brief">) {
  return { audience: plain(brand.brief?.audience ?? ""), voice: plain(brand.brief?.voice ?? "") };
}
