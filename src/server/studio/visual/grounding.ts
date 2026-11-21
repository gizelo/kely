import type { SlideSpec } from "../../../shared/studio";

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twenty: 20, hundred: 100,
  eins: 1, ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, "fünf": 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, "zwölf": 12, zwanzig: 20, hundert: 100,
  "один": 1, "одна": 1, "одно": 1, "два": 2, "две": 2, "три": 3, "четыре": 4, "пять": 5, "шесть": 6, "семь": 7, "восемь": 8, "девять": 9, "десять": 10, "двадцать": 20, "сто": 100,
};

const SCALE: [RegExp, number][] = [
  [/^(k|tsd\.?|thousand|tausend|тыс\.?|тысяч[а-я]*)$/iu, 1_000],
  [/^(m|mio\.?|mn|million|millionen|млн\.?|миллион[а-я]*)$/iu, 1_000_000],
  [/^(bn|b|mrd\.?|billion|milliarden?|млрд\.?|миллиард[а-я]*)$/iu, 1_000_000_000],
];

const NUMBER = /(\d+(?:[.,   ]\d+)*)\s*([A-Za-zА-Яа-яёЁ.]+)?/gu;

/** Every value a written number could mean: "1,500" may be 1500 (en) or 1.5 (de); a scale word multiplies. */
function readings(digits: string, unit: string | undefined): number[] {
  const groups = digits.split(/[.,   ]/u);
  const values = new Set<number>();
  values.add(Number(groups.join("")));
  if (groups.length === 2) values.add(Number(`${groups[0]}.${groups[1]}`));
  const scale = unit ? SCALE.find(([pattern]) => pattern.test(unit))?.[1] : undefined;
  for (const value of [...values]) if (scale) values.add(value * scale);
  return [...values].filter(Number.isFinite).map(value => Math.round(value * 1000) / 1000);
}

function numbersIn(text: string): number[][] {
  const found: number[][] = [];
  for (const match of text.matchAll(NUMBER)) found.push(readings(match[1], match[2]));
  return found;
}

function knownValues(text: string): Set<number> {
  const values = new Set(numbersIn(text).flat());
  for (const word of text.toLowerCase().match(/[\p{L}]+/gu) ?? []) {
    const value = WORD_NUMBERS[word];
    if (value !== undefined) values.add(value);
  }
  return values;
}

function slotTexts(slide: SlideSpec): [string, string][] {
  return Object.entries(slide.slots).flatMap(([name, value]) => (Array.isArray(value) ? value.map((item, index) => [`${name}[${index}]`, item] as [string, string]) : [[name, value] as [string, string]]));
}

const normalise = (value: string) => value.toLowerCase().replace(/^https?:\/\//u, "").replace(/\/$/u, "").replace(/\s+/gu, " ").trim();

/**
 * Deterministic part of "no new facts": every number on a slide must be readable in the post text, and a cta
 * action must be the brand's own handle, name or site, or a phrase copied from the text.
 */
export function groundingIssues(slides: SlideSpec[], finalText: string, brandNames: string[]): string[] {
  const known = knownValues(finalText);
  const issues: string[] = [];
  slides.forEach((slide, index) => {
    for (const [slot, value] of slotTexts(slide)) {
      for (const candidates of numbersIn(value)) {
        if (!candidates.some(candidate => known.has(candidate))) issues.push(`slide ${index + 1} (${slide.archetype}) ${slot}: the number in "${value}" is not in the post text`);
      }
    }
    const action = slide.archetype === "cta" ? slide.slots.action : undefined;
    if (typeof action === "string" && action.trim()) {
      const wanted = normalise(action);
      const allowed = brandNames.filter(Boolean).map(normalise).some(name => name === wanted) || normalise(finalText).includes(wanted);
      if (!allowed) issues.push(`slide ${index + 1} (cta) action: "${action}" is neither the brand handle nor a phrase from the post text`);
    }
  });
  return issues;
}
