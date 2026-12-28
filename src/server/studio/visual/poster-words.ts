import type { Language } from "../../../shared/studio";

export type ReadLine = { text: string; /** In per cent of the picture: left, top, right, bottom. */ box: [number, number, number, number]; on: "poster" | "object"; hard_to_read: boolean; misdrawn: boolean };
export type PosterReading = { lines: ReadLine[]; /** Words found on the real photo sent along. */ photo: string[]; /** A face is on the poster. */ person?: boolean };

/** Letters that look the same in print count as the same one: nobody can tell which alphabet a painted "o" is from. */
const LOOKALIKES = { a: "аα", b: "вβ", e: "еε", z: "ζ", i: "іι", j: "ј", k: "кκ", m: "мμ", n: "ν", h: "нη", o: "оο", p: "рρ", c: "с", t: "тτ", y: "уυ", x: "хχ" };
const TWINS: Record<string, string> = Object.fromEntries(Object.entries(LOOKALIKES).flatMap(([latin, others]) => [...others].map(letter => [letter, latin])));

const GROUPED = /(\d)[\s.,'’](?=\d{3}(?!\d))/gu;

/** What must match exactly: letters, digits, signs of value and the marks inside a number. Everything else is typography. */
function essence(text: string): string {
  const plain = text.normalize("NFKC").toLowerCase().replace(GROUPED, "$1").replace(/(\d)\s+(?=\d)/gu, "$1_").replace(/(\d)[.,](?=\d)/gu, "$1.").replace(/(\d)\s*[–—−-]\s*(?=\d)/gu, "$1-");
  return [...plain].map((char, index, all) => {
    if (/[\p{L}\p{N}\p{M}\p{Sc}%]/u.test(char)) return TWINS[char] ?? char;
    const inNumber = /\d/u.test(all[index - 1] ?? "") && /\d/u.test(all[index + 1] ?? "");
    return inNumber && /[._:/-]/u.test(char) ? char : "";
  }).join("");
}

const words = (text: string) => text.split(/\s+/u).map(essence).filter(Boolean);
const digits = (text: string) => text.match(/\d+/gu)?.length ?? 0;

/**
 * Compares what is drawn with what should be: every line has to be there, letter by letter, and no other words. Line
 * breaks, case, quotes and punctuation are the designer's. A number has to stand with its own words. With a real photo, small print on the product is left to the
 * product check; a price or a percentage on an object never is.
 */
export function compareWords(expected: string[], reading: PosterReading): { missing: string[]; extra: string[] } {
  const read = reading.lines.filter(line => essence(line.text));
  let stream = "";
  const spans = read.map(line => {
    const text = essence(line.text);
    // A number that ends one line and one that starts the next are two numbers.
    if (/\d$/u.test(stream) && /^\d/u.test(text)) stream += "_";
    const from = stream.length;
    stream += text;
    return { line, from, to: stream.length };
  });
  const used = new Array<boolean>(stream.length).fill(false);
  const find = (wanted: string) => {
    for (let at = stream.indexOf(wanted); at >= 0; at = stream.indexOf(wanted, at + 1)) {
      const end = at + wanted.length;
      const cutsNumber = (/^\d/u.test(wanted) && /\d[._:/-]?$/u.test(stream.slice(0, at)) && stream[at - 1] !== "_") || (/\d$/u.test(wanted) && /^[.:/-]?\d/u.test(stream.slice(end)));
      if (!cutsNumber && !used.slice(at, end).some(Boolean)) return [at, end] as const;
    }
    return null;
  };
  const take = (span: readonly [number, number]) => used.fill(true, span[0], span[1]);
  const missing: string[] = [];
  const places = new Map<number, number>();
  for (const { text, index } of expected.map((text, index) => ({ text, index })).sort((a, b) => b.text.length - a.text.length)) {
    const whole = find(essence(text));
    if (whole) { take(whole); places.set(index, whole[0]); continue; }
    // Words set in columns are read in another order; beside a number the order carries meaning, so it has to hold.
    const parts = digits(text) ? null : words(text).map(word => { const span = find(word); if (span) take(span); return span; });
    if (!parts || parts.some(part => !part)) missing.push(text);
  }
  // Prices on lines of their own belong to the lines around them, so neither may have changed places.
  const bare = expected.flatMap((text, index) => (digits(text) && (text.match(/\p{L}/gu)?.length ?? 0) <= 3 ? [index] : []));
  const beside = expected.flatMap((_, index) => (!bare.includes(index) && bare.some(other => Math.abs(other - index) === 1) ? [index] : []));
  const inOrder = (list: number[]) => list.flatMap(index => places.get(index) ?? []).every((at, index, all) => !index || at > all[index - 1]);
  if (bare.length > 1 && !(inOrder(bare) && inOrder(beside))) missing.push(...bare.filter(index => places.has(index)).map(index => expected[index]));
  const onProduct = reading.photo.map(essence).join(" ");
  const extra = spans.filter(({ line, from, to }) => used.slice(from, to).some((done, index) => !done && stream[from + index] !== "_")
    && !(reading.photo.length && (onProduct.includes(stream.slice(from, to)) || (line.on === "object" && !/[%\p{Sc}]/u.test(line.text))))).map(({ line }) => line.text);
  return { missing, extra };
}

// ---------- What may be written on a slide ----------

const NUMBER = /(\p{Sc}|%)?\s?(\d+(?:[\s.,:/'’–-]\d+)*)\s?(\p{Sc}|%)?/gu;
const ADDRESS = /(?:https?:\/\/|www\.)\S+|(?<![\p{L}\p{N}])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(?:\/\S*)?/giu;
const SUPPORTED_LETTER = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]/u;

type Figure = { value: string; sign: string };
const figures = (text: string): Figure[] => [...text.normalize("NFKC").matchAll(NUMBER)].flatMap(([, before = "", value, after = ""]) => essence(value).split(/[_-]/u).map(part => ({ value: part, sign: before || after })));

function calendarWords(language: Language): { months: string[]; days: string[] } {
  const names = (tag: string, index: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" }).formatToParts(new Date(Date.UTC(2024, options.weekday ? 0 : index, options.weekday ? index + 1 : 1)));
  const list = (count: number, options: Intl.DateTimeFormatOptions, type: string) => [language, "en"].flatMap(tag => Array.from({ length: count }, (_, index) => names(tag, index, options).find(part => part.type === type)?.value.toLowerCase() ?? "")).filter(name => /^\p{L}{3,}$/u.test(name));
  return { months: [...list(12, { month: "long", day: "numeric" }, "month"), ...list(12, { month: "long" }, "month")], days: list(7, { weekday: "long" }, "weekday") };
}

/** Why a line may not go on the slide: a number, date or address the caption does not have, or letters Kely cannot set. Null when it may. */
export function lineIssue(line: string, source: string, language: Language): string | null {
  if (/\[needs\b/iu.test(line)) return "it holds a gap the owner has not filled";
  if ([...line].some(char => /\p{L}/u.test(char) && !SUPPORTED_LETTER.test(char))) return "it has letters of an alphabet that is not supported";
  const known = figures(source);
  for (const { value, sign } of figures(line)) {
    if (!known.some(item => item.value === value && (!sign || item.sign === sign))) return `the caption does not have "${value}${sign}" written like this`;
  }
  const lower = source.toLowerCase();
  const said = new Set(lower.match(/\p{L}+/gu) ?? []);
  const { months, days } = calendarWords(language);
  const tokens = line.toLowerCase().match(/\p{L}+|\d+/gu) ?? [];
  for (const [index, token] of tokens.entries()) {
    const nearNumber = tokens.slice(Math.max(0, index - 2), index + 3).some(item => /^\d/u.test(item));
    if (((months.includes(token) && nearNumber) || days.includes(token)) && !said.has(token)) return `the caption does not say "${token}"`;
  }
  for (const [address] of line.matchAll(ADDRESS)) if (!lower.includes(address.toLowerCase().replace(/[.,;:!?]+$/u, ""))) return `the caption does not have the address ${address}`;
  return null;
}

const PICTOGRAPH = /(?![©®™])\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}\u{20E3}]/gu;

/** A line as it may be painted: one line of plain text without emoji. */
export const plainLine = (text: string) => text.replace(PICTOGRAPH, "").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim();
