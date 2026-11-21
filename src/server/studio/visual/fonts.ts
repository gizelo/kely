export type FontFace = { family: string; file: string; weight: string };

export const FONT_FACES: FontFace[] = [
  { family: "Inter", file: "inter/Inter.ttf", weight: "100 900" },
  { family: "Manrope", file: "manrope/Manrope.ttf", weight: "200 800" },
  { family: "Montserrat", file: "montserrat/Montserrat.ttf", weight: "100 900" },
  { family: "Golos Text", file: "golos-text/GolosText.ttf", weight: "400 900" },
  { family: "Source Serif 4", file: "source-serif-4/SourceSerif4.ttf", weight: "200 900" },
  { family: "Unbounded", file: "unbounded/Unbounded.ttf", weight: "200 900" },
  { family: "IBM Plex Mono", file: "ibm-plex-mono/IBMPlexMono-Regular.ttf", weight: "400" },
  { family: "IBM Plex Mono", file: "ibm-plex-mono/IBMPlexMono-Medium.ttf", weight: "500" },
];

const BUNDLED = new Set(FONT_FACES.map(face => face.family));

// Families without Cyrillic or without a bundled file, mapped to the closest open face with the same role.
const ALIASES: Record<string, string> = {
  poppins: "Montserrat",
  sora: "Manrope",
  "dm sans": "Manrope",
  "plus jakarta sans": "Manrope",
  helvetica: "Inter",
  "helvetica neue": "Inter",
  arial: "Inter",
  roboto: "Inter",
  "open sans": "Inter",
  "source sans": "Inter",
  "source sans 3": "Inter",
  georgia: "Source Serif 4",
  "times new roman": "Source Serif 4",
  "source serif": "Source Serif 4",
  "ibm plex sans": "Inter",
};

export type ResolvedFont = { family: string; requested: string; substituted: boolean };

export function resolveFont(requested: string, role: "heading" | "body"): ResolvedFont {
  const name = requested.trim();
  const exact = [...BUNDLED].find(family => family.toLowerCase() === name.toLowerCase());
  if (exact) return { family: exact, requested: name, substituted: false };
  const key = name.toLowerCase();
  const alias = ALIASES[key]
    ?? (/serif|garamond|playfair|merriweather|lora|times/u.test(key) && !/sans/u.test(key) ? "Source Serif 4" : undefined)
    ?? (/mono|code|courier/u.test(key) ? "IBM Plex Mono" : undefined)
    ?? (role === "heading" ? "Manrope" : "Inter");
  return { family: alias, requested: name, substituted: true };
}
