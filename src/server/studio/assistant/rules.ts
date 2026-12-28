import type { MessageCard, PageSource } from "../../../shared/studio";
import { comparable } from "../brand/quotes";
import type { StoredMessage } from "../conversation-store";
import { isOver } from "../post/material";
import { numbersIn } from "./numbers";

// What the model may do is decided here, not in its prompt. Each check returns null, or why not in words the model can act on.

export const MAX_ACTIONS = 6;
export const MAX_QUESTIONS_BEFORE_BRIEF = 2;

/** The model has to show the owner's own words that ask for a step; invented ones do not start it. */
export function saidByOwner(words: string, owner: string[]): boolean {
  const quote = comparable(words);
  return quote.length >= 2 && owner.some(text => comparable(text).includes(quote));
}

export function questionsSinceBrief(messages: StoredMessage[]): number {
  const from = messages.findLastIndex(message => message.card?.kind === "brief" || message.card?.kind === "ready");
  return messages.slice(from + 1).filter(message => message.context.asked).length;
}

/** A choice only the owner can make and has not answered, neither by a press nor in words. */
export function openChoice(messages: StoredMessage[]): StoredMessage | null {
  const at = messages.findLastIndex(({ card }) => (card?.kind === "conflict" || card?.kind === "consent") && !card.chosen);
  return at >= 0 && !messages.slice(at + 1).some(message => message.author === "owner" && !message.context.press) ? messages[at] : null;
}

const PRICED = /[€$£¥₴%]|\p{Sc}|\b(?:EUR|USD|GBP|UAH|PLN|CZK|CHF|SEK|DKK|NOK|HUF|RON)\b|грн|zł|Kč/u;

const DATE = /(?<![\d.,])(\d{1,2})[./](\d{1,2})(?:[./](?:\d{4}|\d{2}))?(?![\d]|[.,]\d|\s?(?:[€$£%]|\p{Sc}|[A-Z]{3}\b|грн|zł|Kč))/gu;
const daysIn = (text: string) => [...text.matchAll(DATE)].filter(found => Number(found[1]) <= 31 && Number(found[2]) <= 12).map(found => ({ written: found[0], day: String(Number(found[1])), month: String(Number(found[2])) }));
/** Numbers of a text people wrote or a page says; "31.12." also stands for the 31 of "31 December". */
const evident = (text: string) => new Set([...numbersIn(text), ...daysIn(text).flatMap(({ day, month }) => [day, month])]);

export type Evidence = { owner: string[]; sources: PageSource[]; /** Text of pages opened in this turn and points already agreed. */ read: string[]; facts: string[]; today: string };

/** Numbers in a point come from the owner or from a page opened for this post; what Kely remembers is enough only where it cannot be out of date. */
export function unsupportedPoint(point: string, { owner, sources, read, facts, today }: Evidence): string | null {
  const said = new Set([...evident(owner.join("\n")), today.slice(0, 4)]);
  const things = sources.filter(source => source.opened).flatMap(source => source.things);
  const live = evident([...read, ...things.filter(thing => !isOver(thing, today)).flatMap(thing => [thing.claim, thing.quote, thing.starts?.replaceAll("-", " ") ?? "", thing.ends?.replaceAll("-", " ") ?? ""])].join("\n"));
  const remembered = PRICED.test(point) ? new Set<string>() : numbersIn(facts.join("\n"));
  const dates = daysIn(point).filter(({ day }) => said.has(day) || live.has(day));
  for (const number of numbersIn(dates.reduce((text, { written }) => text.replace(written, " "), point))) {
    if (said.has(number)) continue;
    const over = things.find(thing => isOver(thing, today) && numbersIn(`${thing.claim} ${thing.quote}`).has(number));
    if (over && !things.some(thing => !isOver(thing, today) && numbersIn(`${thing.claim} ${thing.quote}`).has(number))) return `"${point}" rests on something that ended on ${over.ends}. Leave it out or tell the owner it is over.`;
    if (live.has(number) || remembered.has(number)) continue;
    return `Nobody said ${number} in "${point}": neither the owner nor a page opened for this post. Open the page that says it, or leave it out.`;
  }
  return null;
}

/** Whether this one page says every number of the text. */
export const saysAll = (text: string, page: PageSource, read: string[], today: string) => page.opened && unsupportedPoint(text, { owner: [], sources: [page], read, facts: [], today }) === null;

type Point = { text: string; url: string | null };
/** The agreed points after the pages have changed: what they no longer say goes, and what they say instead takes its place. */
export function withCurrent(points: Point[], before: PageSource[], now: PageSource[], today: string): Point[] {
  // A detail is worded afresh at every reading, so another wording says nothing about whether it still holds.
  const isDated = (thing: PageSource["things"][number]) => thing.kind !== "detail";
  const dated = (page: PageSource) => page.things.filter(isDated);
  const holds = (page: PageSource) => (page.opened ? page.things.filter(thing => !isOver(thing, today)) : []);
  const live = now.flatMap(holds);
  const liveNumbers = numbersIn(live.filter(isDated).map(thing => `${thing.claim} ${thing.quote}`).join("\n"));
  const same = (a: string, b: string) => comparable(a) === comparable(b);
  const gone = before.flatMap(dated).filter(thing => !live.some(other => same(other.claim, thing.claim)));
  const goneNumbers = new Set([...numbersIn(gone.map(thing => thing.claim).join("\n"))].filter(number => !liveNumbers.has(number)));
  const shut = new Set(now.filter(page => !page.opened).map(page => page.url));
  const kept = points.filter(point => {
    const numbers = [...numbersIn(point.text)];
    return !numbers.some(number => goneNumbers.has(number)) && !(numbers.length && point.url && shut.has(point.url)) && !gone.some(thing => same(thing.claim, point.text));
  });
  const fresh = now.flatMap(page => holds(page).filter(thing => isDated(thing) && !before.some(old => old.things.some(other => same(other.claim, thing.claim)))).map(thing => ({ text: thing.claim.slice(0, 300), url: page.url })));
  return [...kept, ...fresh].slice(0, 8);
}

const address = (url: string) => {
  try {
    const { hostname, pathname, search } = new URL(url);
    return `${hostname.replace(/^www\./u, "").toLowerCase()}${pathname.replace(/\/+$/u, "")}${search}`;
  } catch { return null; }
};

/** The full address of a page that may be opened: one the owner wrote, or one found in material Kely has read. */
export function knownAddress(url: string, texts: string[], urls: string[]): string | null {
  const wanted = address(/^https?:\/\//iu.test(url) ? url : `https://${url}`);
  if (!wanted) return null;
  const written = texts.flatMap(text => text.match(/(?:https?:\/\/)?(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?:\/[^\s<>"')\]]*)?/giu) ?? []).map(found => found.replace(/[.,;:!?]+$/u, ""));
  const found = [...urls, ...written].find(item => address(/^https?:\/\//iu.test(item) ? item : `https://${item}`) === wanted);
  return found ? (/^https?:\/\//iu.test(found) ? found : `https://${found}`) : null;
}

/** The card with the owner's answer on it, or null for a value it does not offer. */
export function settled(card: MessageCard, value: string): MessageCard | null {
  switch (card.kind) {
    case "options": return card.options.some(option => option.value === value) ? { ...card, chosen: value } : null;
    case "brief": return value === "make" ? { ...card, chosen: value } : null;
    case "failed": return value === "retry" ? { ...card, chosen: value } : null;
    case "conflict": return value === "owner" || value === "page" ? { ...card, chosen: value } : null;
    case "remember": return value === "always" || value === "post" ? { ...card, chosen: value } : null;
    case "consent": return value === "yes" || value === "no" ? { ...card, chosen: value } : null;
    default: return null;
  }
}
