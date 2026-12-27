import { z } from "zod";

/** A language as its primary BCP 47 subtag ("uk", "pt"). There is no list of supported languages, only of supported scripts. */
export type Language = string;

/** Kely's own words: the interface, the questions it asks and what it answers. */
export const INTERFACE_LANGUAGE: Language = "en";

const names = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
/** The slide fonts cover these; other scripts need fonts and layouts Kely does not have yet. */
const SLIDE_SCRIPTS = new Set(["Latn", "Cyrl", "Grek"]);

/** The primary subtag of a known language, from any tag ("uk-UA" gives "uk"); null for anything else. */
export function canonicalLanguage(tag: string): Language | null {
  try {
    const { language } = new Intl.Locale(tag.trim().replaceAll("_", "-"));
    return language !== "und" && names.of(language) ? language : null;
  } catch { return null; }
}

export function languageName(tag: Language): string {
  try { return names.of(tag) ?? tag; } catch { return tag; }
}

export function canWriteSlides(tag: Language): boolean {
  try { return SLIDE_SCRIPTS.has(new Intl.Locale(tag).maximize().script ?? ""); } catch { return false; }
}

export const languageSchema = z.string().trim().max(3)
  .refine(tag => canonicalLanguage(tag) === tag, "Unknown language.")
  .refine(canWriteSlides, "Kely cannot make slides in this language yet.");

/** Every two-letter language Kely can write slides in, for the picker, by English name. */
export function languageOptions(): { value: Language; label: string }[] {
  const letters = [..."abcdefghijklmnopqrstuvwxyz"];
  return letters.flatMap(first => letters.map(second => first + second))
    .filter(tag => canonicalLanguage(tag) === tag && canWriteSlides(tag))
    .map(value => ({ value, label: languageName(value) }))
    .sort((a, b) => a.label.localeCompare(b.label, "en"));
}
