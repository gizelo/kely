import { languageSchema, nameFromHost, type Brand, type Language } from "../../../shared/studio";
import type { SiteIdentity } from "./site";

/** The primary subtag of `<html lang>` when it is a supported language; "other" when it names an unsupported one. */
export function languageFromTag(tag: string): Language | "other" | null {
  const primary = tag.trim().toLowerCase().split(/[-_]/u)[0];
  if (!/^[a-z]{2,3}$/u.test(primary)) return null;
  const parsed = languageSchema.safeParse(primary);
  return parsed.success ? parsed.data : "other";
}

const WORDS: Record<Language, RegExp> = {
  de: /(?<!\p{L})(?:der|die|das|und|ist|nicht|mit|für|auf|wir|sie|ihre|ihr|unsere?|eine?n?|bei|zum|zur|auch|sind|werden|oder)(?!\p{L})/giu,
  en: /(?<!\p{L})(?:the|and|is|are|with|for|our|your|you|we|this|that|from|have|will|not|of|to|in)(?!\p{L})/giu,
  uk: /(?<!\p{L})(?:і|й|та|що|це|від|як|або|є|щоб|із|для|на|в|у|з|не|до|за|ми|ви)(?!\p{L})/giu,
};

/** The page text's language among the supported ones, or null when it is none of them (or too short to tell). */
export function languageFromText(text: string): Language | null {
  const sample = text.slice(0, 20_000);
  const letters = sample.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 200) return null;
  const words = sample.match(/\p{L}+/gu)?.length ?? 1;
  // Other Cyrillic languages share the short words but not these letters.
  if ((sample.match(/[іїєґ]/giu)?.length ?? 0) / letters >= 0.02 && (sample.match(WORDS.uk)?.length ?? 0) / words >= 0.06) return "uk";
  const de = sample.match(WORDS.de)?.length ?? 0;
  const en = sample.match(WORDS.en)?.length ?? 0;
  // Function words are a large share of running text in their own language; a few borrowed words stay far below 6%.
  if (de / words >= 0.06 && de > en * 1.5) return "de";
  if (en / words >= 0.06 && en > de * 1.5) return "en";
  return null;
}

/**
 * `<html lang>` first, then the page text; a site in an unsupported language is written for in English. Templates often
 * leave `lang="en"` on pages written in another language, so text that is clearly another supported language wins.
 */
export function siteLanguage(identity: Pick<SiteIdentity, "lang">, text: string): Language {
  const tagged = languageFromTag(identity.lang);
  const written = languageFromText(text);
  if (tagged && tagged !== "other") return written ?? tagged;
  return written ?? "en";
}

const MAX_NAME_WORDS = 6;
const GENERIC = /^(?:home|homepage|start|startseite|willkommen|welcome|index)$/iu;

/** Ukrainian romanisation. */
const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n",
  о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "yu", я: "ya",
};

/** A spelling skeleton, so a Cyrillic name meets its Latin host: "Київстар" and "kyivstar" both become "kiivstar". */
export function skeleton(text: string): string {
  return [...text.toLowerCase()].map(char => CYRILLIC[char] ?? char).join("")
    .normalize("NFKD").replace(/[^a-z0-9]/gu, "")
    .replace(/[yj]/gu, "i").replace(/w/gu, "v").replace(/ck/gu, "k").replace(/c(?![h])/gu, "k");
}

const spellsHost = (candidate: string, host: string) => {
  const a = skeleton(candidate);
  return host.length >= 3 && a.length >= 3 && (a === host || (a.length >= 4 && (a.includes(host) || host.includes(a))));
};

/** The spelling the page text uses most for a word or two-word name that spells the host. */
function nameInText(text: string, host: string): string | null {
  const counts = new Map<string, number>();
  const words = text.slice(0, 60_000).match(/\p{Lu}[\p{L}\p{N}'’&-]*(?:\s+\p{Lu}?[\p{L}\p{N}'’&-]+)?/gu) ?? [];
  for (const phrase of words) {
    const first = phrase.split(/\s+/u)[0];
    const name = skeleton(phrase) === host ? phrase : skeleton(first) === host ? first : null;
    const tidy = name?.replace(/\s+/gu, " ").trim();
    if (tidy && tidy.length <= 60) counts.set(tidy, (counts.get(tidy) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] ?? null;
}

/**
 * The brand name a site gives itself. A candidate that spells the host wins, in this order: `og:site_name`, a `<title>`
 * segment, the logo's alt text, a name the page text uses. Without one: `og:site_name`, then a short title segment, then
 * the logo's alt text only when the title contains it (a partner's logo must not name the brand), else the host guess.
 */
export function siteName(identity: SiteIdentity, website: string, text = ""): string {
  const clean = (value: string) => value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim();
  // Site text becomes the brand name in every prompt, so anything that reads like a sentence or a tagline is refused.
  const usable = (value: string) => value.length >= 2 && value.length <= 60 && !GENERIC.test(value) && /\p{L}/u.test(value)
    && !/[.!?;]\s|[.!?;]$/u.test(value) && value.split(/\s+/u).length <= MAX_NAME_WORDS;
  const host = skeleton(nameFromHost(website));
  const named = clean(identity.siteName);
  const segments = clean(identity.title).split(/\s+[|–—·:-]\s+|\s*[|–—·]\s*/u).map(clean).filter(usable);
  const alt = clean(identity.logoAlt).replace(/\s*(?:logo|логотип)\s*$/iu, "");
  const matching = [named, ...segments, alt].filter(usable).find(candidate => spellsHost(candidate, host)) ?? nameInText(text, host);
  // "IT courses at Acme" describes the business around its name; a site name or a short segment is taken whole.
  if (matching) return (matching !== named && matching.split(/\s+/u).length > 3 && nameInText(matching, host)) || matching;
  if (usable(named)) return named;
  // A title segment of five words or more is a description of the business, not its name.
  const short = segments.find(segment => segment.split(/\s+/u).length <= 4);
  if (short) return short;
  if (usable(alt) && clean(identity.title).toLowerCase().includes(alt.toLowerCase())) return alt;
  return nameFromHost(website);
}

/** Name and language after a site reading: the site decides what the owner has not set; the owner's values stay. */
export function resolveIdentity(brand: Pick<Brand, "name" | "language" | "kit" | "brief" | "website">, reading: { home: string; identity: SiteIdentity; pages: { text: string }[] } | null): Pick<Brand, "name" | "language"> {
  if (!reading) return { name: brand.name, language: brand.language };
  const origin = identityOrigin(brand);
  return {
    name: origin.name === "site" ? siteName(reading.identity, reading.home, reading.pages.map(page => page.text).join("\n")).slice(0, 100) || brand.name : brand.name,
    language: origin.language === "site" ? siteLanguage(reading.identity, reading.pages.map(page => page.text).join("\n")) : brand.language,
  };
}

export type IdentityOrigin = { name: "site" | "user"; language: "site" | "user" };

/**
 * Who decided the brand's name and language. Without a recorded value: a brand that has never finished an analysis lets
 * the site decide only what is still the default (the name guessed from the host, English); anything sent explicitly at
 * creation, and every value of a brand analysed before these fields existed, is the owner's.
 */
export function identityOrigin(brand: Pick<Brand, "kit" | "brief" | "name" | "website" | "language">): IdentityOrigin {
  const origin = brand.kit?.origin;
  const fresh = brand.brief === null;
  return {
    name: origin?.name ?? (fresh && brand.name === nameFromHost(brand.website) ? "site" : "user"),
    language: origin?.language ?? (fresh && brand.language === "en" ? "site" : "user"),
  };
}
