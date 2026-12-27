import type { Rgb } from "../media/color";
import { openTags, replaceSpans, spans } from "../scan";
import type { StyleProbe } from "./kit";
import { ByteBudget, decodeText, type SafeFetcher } from "./net";
import type { ImageCandidate, LogoCandidate } from "./site";

/**
 * The brand's logo, colours, fonts and pictures from a page's HTML and stylesheets, for hosts where no browser can open the site.
 * Only styles that reach an element of the page count, so a framework's unused palette does not become the brand's.
 * It is an estimate: there is no layout, so the amount of text stands in for painted area. Page and CSS are untrusted:
 * every scan is linear, and elements, rules, selector checks and bytes are bounded.
 */

const MAX_HTML = 1024 * 1024;
const MAX_ELEMENTS = 4_000;
const MAX_DEPTH = 120;
const MAX_TAG = 64_000;
const MAX_DECLARATIONS = 2_000;
const MAX_SHEETS = 8;
const SHEET_BYTES = 1536 * 1024;
const ALL_SHEETS_BYTES = 3 * 1024 * 1024;
const MAX_RULES = 40_000;
const MAX_CHECKS = 1_000_000;
/** Declarations taken by one element, characters of values read, and custom properties kept, over the whole page. */
const MAX_TAKEN = 4_000;
const MAX_READ = 6_000_000;
const MAX_VARIABLES = 100_000;
/** Pictures offered from one page: each is fetched, decoded and stored on a small host. */
const MAX_PICTURES = 8;
/** Elements styled before other work gets a turn. */
const TURN = 100;
/** The width the styles are read for, as in the browser reading. */
const VIEWPORT = 1440;

// ---------- Page ----------

type Element = { name: string; rawName: string; attributes: Map<string, string>; rawAttributes: string; classes: Set<string>; parent: Element | null; children: (Element | string)[]; text: number; depth: number; /** Where it stands in the page without comments; `end` is -1 for one that never closes. */ start: number; end: number };

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "noscript", "template", "textarea", "title", "iframe"]);
const decode = (text: string) => text.replace(/&amp;/gu, "&").replace(/&quot;/gu, '"').replace(/&#0*39;|&apos;/gu, "'");

function attributesOf(source: string) {
  const attributes = new Map<string, string>();
  for (const match of source.matchAll(/([^\s=>"'\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>][^\s>]*)))?/gu)) {
    const name = match[1].toLowerCase();
    if (!attributes.has(name)) attributes.set(name, decode(match[2] ?? match[3] ?? match[4] ?? ""));
  }
  return attributes;
}

/** Where a tag that starts at `from` ends: the first `>` outside quotes, or -1 when its first 64,000 characters hold none. */
function tagEnd(html: string, from: number) {
  let quote = "";
  const last = Math.min(html.length, from + MAX_TAG);
  for (let at = from; at < last; at += 1) {
    const char = html[at];
    if (quote) { if (char === quote) quote = ""; }
    else if ((char === '"' || char === "'") && html[at - 1] === "=") quote = char;
    else if (char === ">") return at;
  }
  return -1;
}

/** Searched without lower-casing the page, which can change its length. */
function indexOfClose(html: string, name: string, from: number) {
  const close = new RegExp(`</${name}`, "giu");
  close.lastIndex = from;
  return close.exec(html)?.index ?? -1;
}

const withoutComments = (source: string) => replaceSpans(source.slice(0, MAX_HTML), /<!--/, /-->/, "");

export function parsePage(source: string): Element[] {
  const html = withoutComments(source);
  const elements: Element[] = [];
  const stack: Element[] = [];
  let at = 0;
  while (at < html.length && elements.length < MAX_ELEMENTS) {
    const open = html.indexOf("<", at);
    const text = html.slice(at, open < 0 ? html.length : open);
    const parent = stack.at(-1);
    if (parent && text.trim()) {
      parent.text += text.trim().length;
      parent.children.push(text);
    }
    if (open < 0) break;
    const closing = html[open + 1] === "/";
    const rawName = html.slice(open + (closing ? 2 : 1), open + 42).match(/^[a-zA-Z][\w:-]*/u)?.[0];
    const end = rawName ? tagEnd(html, open + 1) : -1;
    if (!rawName) { at = open + 1; continue; }
    // Skipping what was searched keeps the scan linear over a page of tags that never close.
    if (end < 0) { at = open + MAX_TAG; continue; }
    at = end + 1;
    const name = rawName.toLowerCase();
    if (closing) {
      const index = stack.findLastIndex(entry => entry.name === name);
      if (index >= 0) { stack[index].end = end + 1; stack.length = index; }
      continue;
    }
    if (name === parent?.name && ["p", "li", "option", "tr", "td", "dt", "dd"].includes(name)) stack.pop();
    const above = stack.at(-1) ?? null;
    const selfClosed = html[end - 1] === "/";
    const rawAttributes = html.slice(open + 1 + rawName.length, selfClosed ? end - 1 : end);
    const attributes = attributesOf(rawAttributes);
    const element: Element = { name, rawName, attributes, rawAttributes, classes: new Set((attributes.get("class") ?? "").split(/\s+/u).filter(Boolean)), parent: above, children: [], text: 0, depth: above ? above.depth + 1 : 0, start: open, end: -1 };
    elements.push(element);
    above?.children.push(element);
    if (RAW.has(name) && !selfClosed) {
      const close = indexOfClose(html, name, at);
      if (close < 0) break;
      at = close;
      stack.push(element);
    } else if (!VOID.has(name) && !selfClosed && stack.length < MAX_DEPTH) stack.push(element);
  }
  return elements;
}

// ---------- Styles ----------

type Compound = { tag: string; ids: string[]; classes: string[]; attributes: [string, string | null][] };
type Rule = { chain: Compound[]; weight: number; order: number; declarations: [string, string][] };
/** Rules outside any `@layer` win over those inside one, whatever their selectors. */
const LAYERED = -5e4;
type Styles = Map<string, Rule[]>;

const KEPT = /^(?:--[\w-]+|color|background|background-color|background-image|font-family|display|visibility|fill|stroke)$/u;
const unescape = (name: string) => name.replace(/\\(.)/gu, "$1");

/** A selector as its compounds, left to right, or null for one that needs a state, a position or a sibling. */
function parseSelector(source: string): { chain: Compound[]; specificity: number } | null {
  const selector = source.trim();
  if (!selector || selector.length > 300 || /(?<!\\)[+~()]/u.test(selector)) return null;
  let specificity = 0;
  const chain: Compound[] = [];
  for (const part of selector.split(/(?<!\\)[\s>]+/u).filter(Boolean)) {
    const compound: Compound = { tag: "", ids: [], classes: [], attributes: [] };
    let rest = part;
    while (rest) {
      const token = rest.match(/^(?:\*|[a-z][\w-]*|[.#](?:\\.|[\w-]|[^\u0000-\u007f])+|\[[^\]]*\]|::?[\w-]+)/iu)?.[0];
      if (!token) return null;
      rest = rest.slice(token.length);
      if (token[0] === ".") { compound.classes.push(unescape(token.slice(1))); specificity += 10; }
      else if (token[0] === "#") { compound.ids.push(unescape(token.slice(1))); specificity += 100; }
      else if (token[0] === "[") {
        const attribute = token.match(/^\[\s*([\w-]+)\s*(?:=\s*["']?([^"'\]]*?)["']?\s*)?\]$/u);
        if (!attribute) return null;
        compound.attributes.push([attribute[1].toLowerCase(), attribute[2] ?? null]);
        specificity += 10;
      } else if (token[0] === ":") {
        if (token === ":root") { compound.tag = "html"; specificity += 10; }
        else if (token !== ":link") return null;
      } else if (token !== "*") { compound.tag = token.toLowerCase(); specificity += 1; }
    }
    chain.push(compound);
  }
  return chain.length ? { chain, specificity } : null;
}

const pixels = (value: string, unit: string) => Number(value) * (unit === "px" ? 1 : 16);

/** Whether a condition such as `@media (min-width: 48rem)` holds on a light desktop page. */
function applies(condition: string) {
  const text = condition.toLowerCase().slice(0, 500);
  if (/^@(?:layer|scope)\b/u.test(text)) return true;
  if (/^@supports\b/u.test(text)) return !/\bnot\b/u.test(text);
  if (!/^@media\b/u.test(text)) return false;
  if (/\bprint\b|\bspeech\b|\bnot\b|dark|prefers-reduced|prefers-contrast|forced-colors|hover\s*:\s*none|pointer\s*:\s*(?:coarse|none)|max-device|max-height|portrait/u.test(text)) return false;
  for (const [, bound, value, unit] of text.matchAll(/(min|max)-width\s*:\s*([\d.]{1,8})(px|r?em)/gu)) if (bound === "min" ? pixels(value, unit) > VIEWPORT : pixels(value, unit) < VIEWPORT) return false;
  for (const [, sign, value, unit] of text.matchAll(/\bwidth\s*([<>])=?\s*([\d.]{1,8})(px|r?em)/gu)) if (sign === ">" ? pixels(value, unit) > VIEWPORT : pixels(value, unit) < VIEWPORT) return false;
  return true;
}

/** Splits at `separator` outside quotes and brackets. */
function split(text: string, separator: string) {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === "\\") at += 1;
    else if (quote) { if (char === quote) quote = ""; }
    else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (char === separator && depth <= 0) { parts.push(text.slice(from, at)); from = at + 1; }
  }
  parts.push(text.slice(from));
  return parts;
}

/** The declarations this reader uses. Of one property only the last three count: the rest are fallbacks for old browsers. */
function declarationsIn(text: string): [string, string][] {
  const kept: [string, string][] = [];
  const seen = new Map<string, number>();
  for (const line of split(text, ";").reverse()) {
    const colon = line.indexOf(":");
    const property = line.slice(0, Math.max(0, colon)).trim();
    const name = property.startsWith("--") ? property : property.toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (!KEPT.test(name) || !value || value.length > 1_000) continue;
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    if (count <= (name.startsWith("--") ? 1 : 3)) kept.push([name, value]);
    if (kept.length >= MAX_DECLARATIONS) break;
  }
  return kept.reverse();
}

export function parseStyles(sheets: string[]): Styles {
  const styles: Styles = new Map();
  let order = 0;
  const add = (selectors: string, body: string, layered: boolean) => {
    const declarations = declarationsIn(body);
    if (!declarations.length) return;
    for (const selector of split(selectors, ",")) {
      if (order >= MAX_RULES) return;
      const parsed = parseSelector(selector);
      if (!parsed) continue;
      const last = parsed.chain.at(-1)!;
      const key = last.ids.length ? `#${last.ids[0]}` : last.classes.length ? `.${last.classes[0]}` : last.tag || "*";
      const rule = { chain: parsed.chain, weight: parsed.specificity + (layered ? LAYERED : 0), order: order += 1, declarations };
      const list = styles.get(key);
      if (list) list.push(rule); else styles.set(key, [rule]);
    }
  };
  for (const sheet of sheets) {
    const css = replaceSpans(sheet, /\/\*/, /\*\//, " ");
    // One entry per open block: a group to look into, a rule whose own declarations are collected, or something skipped.
    const blocks: { kind: "group" | "rule" | "skip"; prelude: string; body: string[]; layered: boolean }[] = [];
    let quote = "";
    let parentheses = 0;
    let from = 0;
    for (let at = 0; at < css.length; at += 1) {
      const char = css[at];
      if (char === "\\") { at += 1; continue; }
      if (quote) { if (char === quote || char === "\n") quote = ""; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === "(") parentheses += 1;
      else if (char === ")") parentheses = Math.max(0, parentheses - 1);
      const current = blocks.at(-1);
      if (char === ";" && !parentheses) {
        if (current?.kind === "rule") current.body.push(css.slice(from, at));
        from = at + 1;
      } else if (char === "{") {
        const prelude = css.slice(from, at).trim();
        const inside = !current || current.kind === "group";
        blocks.push({ kind: !inside ? "skip" : prelude.startsWith("@") ? (applies(prelude) ? "group" : "skip") : "rule", prelude, body: [], layered: Boolean(current?.layered) || /^@layer\b/iu.test(prelude) });
        parentheses = 0;
        from = at + 1;
      } else if (char === "}") {
        const closed = blocks.pop();
        if (closed?.kind === "rule") add(closed.prelude, [...closed.body, css.slice(from, at)].join(";"), closed.layered);
        parentheses = 0;
        from = at + 1;
      }
    }
  }
  return styles;
}

// ---------- Colours ----------

const NAMED: Record<string, Rgb> = { white: [255, 255, 255], black: [0, 0, 0], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255], yellow: [255, 255, 0], orange: [255, 165, 0], purple: [128, 0, 128], navy: [0, 0, 128], teal: [0, 128, 128], gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192], whitesmoke: [245, 245, 245] };

function fromHsl(hue: number, saturation: number, lightness: number): Rgb {
  const chroma = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => { const k = (n + hue / 30) % 12; return 255 * (lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [channel(0), channel(8), channel(4)];
}

function fromOklch(lightness: number, chroma: number, hue: number): Rgb {
  const [a, b] = [chroma * Math.cos((hue * Math.PI) / 180), chroma * Math.sin((hue * Math.PI) / 180)];
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map(value => 255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055)) as Rgb;
}

/** One CSS colour, or null when it is not one this reads. */
function parseColour(value: string): { solid: string; alpha: number } | null {
  const text = value.trim().toLowerCase().slice(0, 120);
  let rgb: Rgb | undefined = Object.hasOwn(NAMED, text) ? NAMED[text] : undefined;
  let alpha = 1;
  const hex = text.match(/^#([0-9a-f]{3,8})$/u)?.[1];
  if (hex && hex.length !== 5 && hex.length !== 7) {
    const full = hex.length <= 4 ? [...hex].map(digit => digit + digit).join("") : hex;
    rgb = [0, 2, 4].map(index => parseInt(full.slice(index, index + 2), 16)) as Rgb;
    if (full.length === 8) alpha = parseInt(full.slice(6), 16) / 255;
  }
  const call = text.match(/^(rgb|hsl|oklch)a?\(([^()]*)\)$/u);
  // Design systems also keep bare HSL channels in a variable: `--primary: 222 47% 11%`.
  const parts = (call ? call[2] : /^[\d.]+(?:deg)? [\d.]+% [\d.]+%$/u.test(text) ? text : "").split(/[\s,/]+/u).filter(Boolean);
  if (parts.length === 3 || parts.length === 4) {
    const number = (index: number, whole: number) => (parts[index].endsWith("%") ? (parseFloat(parts[index]) / 100) * whole : parseFloat(parts[index]));
    const kind = call?.[1] ?? "hsl";
    rgb = kind === "rgb" ? [number(0, 255), number(1, 255), number(2, 255)] : kind === "hsl" ? fromHsl(((number(0, 360) % 360) + 360) % 360, parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100) : fromOklch(number(0, 1), number(1, 0.4), number(2, 360));
    if (parts[3]) alpha = number(3, 1);
  }
  if (!rgb || !rgb.every(Number.isFinite) || !Number.isFinite(alpha)) return null;
  return { solid: `rgb(${rgb.map(channel => Math.max(0, Math.min(255, Math.round(channel)))).join(", ")})`, alpha };
}

/** One CSS colour as `rgb(r, g, b)`; null also for one that lets much of what is behind it through. */
export function solidColour(value: string): string | null {
  const colour = parseColour(value);
  return colour && colour.alpha >= 0.9 ? colour.solid : null;
}

/** For `color` and backgrounds: as `solidColour`, but an empty string for a colour that is read and is see-through. */
const colourOrClear = (value: string) => { const colour = parseColour(value); return colour ? (colour.alpha >= 0.9 ? colour.solid : "") : null; };
const wordsOf = (value: string) => split(value.replace(/\s+/gu, " "), " ").slice(0, 16);
/** What a background paints: a colour, an empty string for nothing solid (see-through, a picture, a gradient), null when unread. */
function backgroundIn(value: string): string | null {
  if (/^(?:none|transparent|0(?: 0)?|inherit|initial|unset)$/iu.test(value)) return "";
  const colours = wordsOf(value).map(colourOrClear).filter(colour => colour !== null);
  return colours.find(Boolean) ?? (colours.length || /gradient\(|url\(/iu.test(value) ? "" : null);
}

const colourIn = (value: string) => wordsOf(value).map(solidColour).find(Boolean) ?? null;
const gradientColour = (value: string) => {
  const inside = value.match(/gradient\((.*)\)/su)?.[1];
  return inside ? split(inside, ",").slice(0, 16).map(stop => colourIn(stop.trim())).find(Boolean) ?? null : null;
};

// ---------- Reading ----------

type Style = { color: string; background: string | null; own: string | null; button: string | null; font: string; hidden: boolean; fill: string | null; stroke: string | null; variables: Record<string, string> };

/** `var()` references replaced by their values, within bounds; null when one has neither a value nor a fallback. */
function resolve(value: string, variables: Record<string, string>, depth = 0): string | null {
  const start = value.indexOf("var(");
  if (start < 0) return value;
  if (depth > 12 || value.length > 1_500) return null;
  let open = 1;
  let end = start + 4;
  while (end < value.length && open > 0) { if (value[end] === "(") open += 1; else if (value[end] === ")") open -= 1; end += 1; }
  const [name, ...fallback] = value.slice(start + 4, open ? undefined : end - 1).split(",");
  const found = variables[name.trim()] ?? (fallback.length ? fallback.join(",").trim() : undefined);
  return found === undefined ? null : resolve(value.slice(0, start) + found + (open ? "" : value.slice(end)), variables, depth + 1);
}

const fits = (element: Element, compound: Compound) =>
  (!compound.tag || compound.tag === element.name) && compound.ids.every(id => element.attributes.get("id") === id) && compound.classes.every(name => element.classes.has(name))
  && compound.attributes.every(([name, value]) => (value === null ? element.attributes.has(name) : element.attributes.get(name) === value));

async function computeStyles(elements: Element[], styles: Styles): Promise<Map<Element, Style>> {
  const computed = new Map<Element, Style>();
  let checks = 0;
  let characters = 0;
  let kept = 0;
  for (const [place, element] of elements.entries()) {
    if (place % TURN === TURN - 1) await new Promise(done => setImmediate(done));
    const above = element.parent ? computed.get(element.parent) : undefined;
    const matched: { value: string; name: string; weight: number; order: number }[] = [];
    const take = (declarations: [string, string][], weight: number, order: number) => {
      for (const [name, value] of declarations) {
        if (matched.length >= MAX_TAKEN) return;
        const important = /!\s*important$/iu.test(value);
        matched.push({ name, value: important ? value.slice(0, value.lastIndexOf("!")).trim() : value, weight: weight + (important ? 1e6 : 0), order });
      }
    };
    const id = element.attributes.get("id");
    for (const key of ["*", element.name, ...[...element.classes].map(name => `.${name}`), ...(id ? [`#${id}`] : [])]) {
      for (const rule of styles.get(key) ?? []) {
        if ((checks += 1) > MAX_CHECKS) break;
        const last = rule.chain.at(-1)!;
        checks += last.classes.length;
        if (!fits(element, last)) continue;
        let index = rule.chain.length - 2;
        for (let node = element.parent; node && index >= 0; node = node.parent) { checks += 1 + rule.chain[index].classes.length; if (fits(node, rule.chain[index])) index -= 1; }
        if (index >= 0) continue;
        checks += rule.declarations.length;
        take(rule.declarations, rule.weight, rule.order);
      }
    }
    take(declarationsIn((element.attributes.get("style") ?? "").slice(0, 4_000)), 1e5, 0);
    matched.sort((a, b) => b.weight - a.weight || b.order - a.order);

    let variables: Record<string, string> = above?.variables ?? Object.create(null);
    // Only what differs from the parent's is kept: a rule for `*` would otherwise be copied to every element.
    const named = new Set<string>();
    let copied = false;
    for (const item of matched) {
      if (!item.name.startsWith("--") || named.has(item.name)) continue;
      named.add(item.name);
      if (above?.variables[item.name] === item.value || kept >= MAX_VARIABLES) continue;
      if (!copied) { variables = Object.create(variables); copied = true; }
      variables[item.name] = item.value;
      kept += 1;
    }
    /** The strongest declaration that can be read; one this reader does not know is passed over, as a browser would. */
    const pick = <T>(names: string[], read: (value: string) => T | null): T | null => {
      for (const item of matched) {
        if (!names.includes(item.name)) continue;
        if ((characters += 10 + item.value.length * (item.value.includes("var(") ? 10 : 1)) > MAX_READ) return null;
        const value = resolve(item.value, variables);
        const result = value === null ? null : read(value);
        if (result !== null) return result;
      }
      return null;
    };
    const own = pick(["background", "background-color"], backgroundIn) || null;
    const display = pick(["display"], value => value.toLowerCase());
    const paint = (name: string) => pick([name], value => (/^(?:none|currentcolor)$/iu.test(value) ? value : solidColour(value)));
    computed.set(element, {
      color: pick(["color"], value => (/^(?:inherit|currentcolor)$/iu.test(value) ? "" : colourOrClear(value))) || above?.color || "rgb(0, 0, 0)",
      background: own ?? above?.background ?? null, own,
      button: own ?? pick(["background", "background-image"], gradientColour),
      font: pick(["font-family"], value => (/^(?:inherit|initial|unset)$/iu.test(value) ? null : unescape(value.slice(0, 500)))) ?? above?.font ?? "",
      hidden: Boolean(above?.hidden) || display === "none" || element.attributes.has("hidden") || RAW.has(element.name),
      fill: paint("fill"), stroke: paint("stroke"), variables,
    });
  }
  return computed;
}

const vivid = (colour: string) => { const channels = (colour.match(/\d+/gu) ?? []).map(Number); return Math.max(...channels) - Math.min(...channels) > 60; };
const COOKIE = /cookie|consent|gdpr|usercentrics/iu;
const marks = (element: Element) => `${element.attributes.get("id") ?? ""} ${element.attributes.get("class") ?? ""}`;

/** The length of the text in each element, its children's included. */
function lettersIn(elements: Element[]) {
  const letters = new Map<Element, number>();
  for (const element of elements.toReversed()) {
    const own = (letters.get(element) ?? 0) + element.text;
    letters.set(element, own);
    if (element.parent) letters.set(element.parent, (letters.get(element.parent) ?? 0) + own);
  }
  return letters;
}

const NOTICE = /cookie|consent|gdpr|usercentrics|notice|banner|popup|modal|dialog/iu;
const NOTICE_TOPIC = /cookie|small files|consent|кукі|куки/iu;
const NOTICE_CHOICE = /accept|allow|reject|decline|agree|preferences|settings|privacy|essential|akzeptieren|ablehnen|zustimmen|datenschutz|einstellungen|прийняти|погоджу|приня|соглас|akceptuj|zgod/iu;

/**
 * The page without its cookie notice, which is the site's software speaking and not the company. A notice says so in its
 * name and in its words, and is short beside the rest of the page, so a bakery keeps what it writes about its cookies.
 */
export function withoutNotices(source: string): string {
  const html = withoutComments(source);
  const elements = parsePage(source);
  const letters = lettersIn(elements);
  const all = elements.reduce((sum, element) => sum + element.text, 0);
  const out: string[] = [];
  let at = 0;
  for (const element of elements) {
    const length = letters.get(element)!;
    if (element.end < 0 || element.start < at || length === 0 || length > 3_000 || length * 2 > all || !NOTICE.test(`${element.name} ${element.attributes.get("role") ?? ""} ${marks(element)}`)) continue;
    const words = html.slice(element.start, element.end).replace(/<[^<>]*>/gu, " ");
    if (!NOTICE_TOPIC.test(words) || !NOTICE_CHOICE.test(words)) continue;
    out.push(html.slice(at, element.start));
    at = element.end;
  }
  return at ? out.join("") + html.slice(at) + source.slice(MAX_HTML) : source;
}

/** What the browser probe reports, estimated: text length stands in for area. Null when the styles say nothing. */
function probeOf(elements: Element[], computed: Map<Element, Style>, themeColour: string | null): StyleProbe | null {
  const tally = () => new Map<string, number>();
  const [backgrounds, foregrounds, actions, fonts] = [tally(), tally(), tally(), tally()];
  const add = (map: Map<string, number>, key: string, value: number) => map.set(key, (map.get(key) ?? 0) + value);
  const banners = new Set<Element>();
  const letters = lettersIn(elements);
  const all = elements.reduce((sum, element) => sum + element.text, 0);
  /** A notice about cookies, not a page wrapper whose class mentions one. */
  const isBanner = (element: Element) => !["html", "body"].includes(element.name) && COOKIE.test(marks(element)) && letters.get(element)! * 2 < all;
  let heading: StyleProbe["heading"] = null;
  const root = elements.filter(element => element.name === "body" || element.name === "html").map(element => computed.get(element)!);
  const rootBackground = root.map(style => style.own).findLast(Boolean) ?? "rgb(255, 255, 255)";
  for (const element of elements) {
    const style = computed.get(element)!;
    if ((element.parent && banners.has(element.parent)) || isBanner(element)) { banners.add(element); continue; }
    if (style.hidden) continue;
    const shown = element.text || (element.name === "input" ? 8 : 0);
    if (["a", "button"].includes(element.name) || element.attributes.get("role") === "button" || (element.name === "input" && element.attributes.get("type") === "submit")) {
      if (style.button) add(actions, style.button, 10);
    }
    if (!heading && ["h1", "h2"].includes(element.name)) heading = { font: style.font, color: style.color };
    if (shown < 2) continue;
    add(foregrounds, style.color, shown);
    add(backgrounds, style.background ?? rootBackground, shown);
    if (style.font && ["p", "li", "span", "div", "td", "dd"].includes(element.name)) add(fonts, style.font, shown);
  }
  const sorted = (map: Map<string, number>) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24);
  // Colours the site names as its own, for a page that shows no coloured button.
  const variables = root.at(-1)?.variables ?? {};
  for (const name in variables) {
    if (!/^--(?:color-|clr-|c-)?(?:primary|brand|accent)(?:-color|-500|-600)?$/iu.test(name)) continue;
    const colour = solidColour(resolve(variables[name], variables) ?? "");
    if (colour) add(actions, colour, 0.1);
  }
  if (themeColour) add(actions, themeColour, 0.2);
  const styled = root.some(style => style.own || style.font) || [...foregrounds.keys()].some(colour => colour !== "rgb(0, 0, 0)") || [...actions.keys()].some(vivid);
  if (!styled) return null;
  add(backgrounds, rootBackground, 1);
  const base = root.at(-1);
  const bodyFont = sorted(fonts)[0]?.[0] ?? base?.font ?? "";
  // With several coloured buttons the most used one leads; the browser probe orders by area.
  return { heading, body: { font: bodyFont, color: base?.color ?? "rgb(0, 0, 0)" }, backgrounds: sorted(backgrounds), foregrounds: sorted(foregrounds), actions: sorted(actions).slice(0, 12), rootBackground };
}

/** An inline SVG with the colours its styles give it, since only its own markup is kept. */
function svgMarkup(element: Element, computed: Map<Element, Style>): string {
  const colour = computed.get(element)!.color;
  let pieces = 0;
  const write = (node: Element): string => {
    if ((pieces += 1) > 2_000) return "";
    const style = computed.get(node)!;
    const paint = (["fill", "stroke"] as const).flatMap(name => (style[name] ? [[name, style[name]!] as const] : []));
    let attributes = node.rawAttributes;
    for (const [name] of paint) attributes = attributes.replace(new RegExp(`(?<=\\s)${name}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'>]+)`, "iu"), "");
    attributes = `${attributes.trimEnd()}${paint.map(([name, value]) => ` ${name}="${value}"`).join("")}`;
    return `<${node.rawName}${attributes}>${node.children.map(child => (typeof child === "string" ? child : write(child))).join("")}</${node.rawName}>`;
  };
  return write(element).replace(/currentcolor/giu, colour);
}

const closest = (element: Element, test: (node: Element) => boolean) => { for (let node: Element | null = element; node; node = node.parent) if (test(node)) return node; return null; };

/** A heading's words. */
const wordsIn = (element: Element): string => element.children.slice(0, 20).map(child => (typeof child === "string" ? decode(child) : child.children.filter(inner => typeof inner === "string").join(" "))).join(" ").replace(/\s+/gu, " ").trim().slice(0, 200);

/** An address on the page as https, or null. */
function addressOf(value: string, base: URL): URL | null {
  try {
    const url = new URL(value, base);
    if (url.protocol === "http:") url.protocol = "https:";
    return url;
  } catch { return null; }
}

/** The address relative ones on the page start from. */
function baseOf(elements: Element[], page: URL) {
  const href = elements.find(element => element.name === "base" && element.attributes.has("href"))?.attributes.get("href");
  return (href && addressOf(href, page)) || page;
}

/** Whether a `data:` picture shows something: pages that load pictures late put an empty one in their place. */
function drawn(value: string) {
  if (!/^data:image\/svg/iu.test(value)) return value.length > 300;
  const comma = value.indexOf(",");
  const body = value.slice(comma + 1, comma + 20_000);
  const svg = /;base64$/iu.test(value.slice(0, comma)) ? Buffer.from(body, "base64").toString("utf8") : body;
  return /(?:<|%3c)(?:path|rect|circle|ellipse|polygon|polyline|line|text|image)\b/iu.test(svg);
}

function sourceOf(image: Element) {
  const sources: string[] = ["data-src", "data-lazy-src", "src", "data-srcset", "srcset"].map(key => { const value = image.attributes.get(key)?.trim(); return key.endsWith("srcset") ? value?.split(/[\s,]+/u)[0] : value; }).filter(value => value !== undefined).filter(Boolean);
  return sources.find(value => !/^data:/iu.test(value)) ?? sources.find(drawn);
}

function logosOf(elements: Element[], computed: Map<Element, Style>, base: URL, brandName: string): LogoCandidate[] {
  const name = brandName.toLowerCase().split(" ")[0];
  const found: { score: number; candidate: LogoCandidate }[] = [];
  let seen = 0;
  for (const element of elements) {
    if (!["img", "svg"].includes(element.name) || computed.get(element)!.hidden || (element.parent && closest(element.parent, node => node.name === "svg"))) continue;
    if ((seen += 1) > 60) break;
    const source = element.name === "img" ? sourceOf(element) : undefined;
    const text = [element, element.parent, element.parent?.parent].flatMap(node => (node ? [marks(node), ...["alt", "aria-label", "title"].map(key => node.attributes.get(key) ?? "")] : [])).concat(source?.slice(0, 500) ?? "").join(" ").toLowerCase();
    let score = 0;
    let home = false;
    if (/logo|brand|wordmark/u.test(text)) score += 4;
    if (closest(element, node => ["header", "nav"].includes(node.name) || /header|navbar/iu.test(marks(node)))) score += 3;
    const href = closest(element, node => node.name === "a")?.attributes.get("href");
    if (href !== undefined) {
      try { const url = new URL(href, base); if (url.host === base.host && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$/iu.test(url.pathname) && !url.hash) home = true; } catch { /* not a link */ }
    }
    if (home) score += 3;
    if (seen <= 3) score += 2;
    if (name.length > 1 && text.includes(name)) score += 2;
    // A logo that leads home may still sit in something called an icon or a menu.
    if (!(home && text.includes("logo")) && /instagram|facebook|tiktok|youtube|telegram|twitter|linkedin|whatsapp|icon|arrow|chevron|menu|burger|flag|close|search|cart|avatar|app-?store|google-?play/u.test(text)) score -= 6;
    // A row of customers' or partners' logos.
    if (/client|customer|partner|sponsor|trusted|press|award/u.test(text)) score -= 6;
    if (score < 7) continue;
    if (element.name === "svg") {
      const svg = svgMarkup(element, computed);
      if (svg.length <= 250_000 && !/<use\b/iu.test(svg)) found.push({ score, candidate: { kind: "svg", svg } });
    } else if (source) {
      const src = addressOf(source, base)?.href;
      if (src) found.push({ score, candidate: { kind: "img", src, alt: (element.attributes.get("alt") ?? "").slice(0, 200) } });
    }
  }
  const logos = found.sort((a, b) => b.score - a.score).slice(0, 3).map(item => item.candidate);
  // The mark a phone puts on its home screen stands in when the page shows no logo that can be read.
  const size = (element: Element) => parseInt(element.attributes.get("sizes") ?? "180", 10) || 0;
  const icon = elements.filter(element => element.name === "link" && /^apple-touch-icon/iu.test(element.attributes.get("rel") ?? "") && element.attributes.get("href")).sort((a, b) => size(b) - size(a))[0]
    ?? elements.find(element => element.name === "link" && /\bicon\b/iu.test(element.attributes.get("rel") ?? "") && /\.svg(?:[?#]|$)/iu.test(element.attributes.get("href") ?? ""));
  const mark = icon && addressOf(icon.attributes.get("href")!, base);
  if (mark) logos.push({ kind: "img", src: mark.href });
  return logos;
}

const NO_PICTURE = /logo|icon|sprite|avatar|badge|flag|emoji|pixel|track|spacer|placeholder|payment|app-?store|google-?play|qr-?code|gravatar|captcha|overlay|divider/iu;
/** Cookie notices, and rows of other companies' marks. */
const OTHERS = /cookie|consent|gdpr|sponsor|partner|client|customer-?logo|logos|trusted/iu;

/** The widest file of a `srcset` that is no wider than a slide needs. */
function widest(srcset: string): string | undefined {
  const files = srcset.slice(0, 20_000).split(/,\s+/u).map(entry => entry.trim().split(/\s+/u)).flatMap(([src, size]) => (/^\d{1,5}w$/u.test(size ?? "") ? [{ src, width: parseInt(size, 10) }] : []));
  return files.filter(file => file.width <= 2_000).sort((a, b) => b.width - a.width)[0]?.src;
}

/** The page's own pictures in page order, at most three from one section. Their real size is known only once fetched. */
function picturesOf(elements: Element[], computed: Map<Element, Style>, base: URL): ImageCandidate[] {
  const pictures: ImageCandidate[] = [];
  const known = new Set<string>();
  const perSection = new Map<Element | null, number>();
  const headings = new Map<Element | null, string>();
  const sectionOf = (element: Element) => closest(element, node => ["section", "article", "header", "main"].includes(node.name));
  for (const element of elements) {
    if (pictures.length >= MAX_PICTURES) break;
    if (/^h[1-3]$/u.test(element.name)) headings.set(sectionOf(element), wordsIn(element));
    if (element.name !== "img" || computed.get(element)!.hidden || closest(element, node => ["nav", "footer", "svg"].includes(node.name) || (node.name !== "body" && node.name !== "html" && OTHERS.test(marks(node))))) continue;
    const set = element.attributes.get("srcset") ?? element.attributes.get("data-srcset") ?? "";
    const srcs = [widest(set), sourceOf(element)].flatMap(source => { const url = source && !/^data:/iu.test(source) ? addressOf(source, base) : null; return url && !/\.(?:svg|gif)$/iu.test(url.pathname) ? [url.href] : []; });
    const alt = element.attributes.get("alt")?.trim() ?? "";
    const size = (name: string) => { const value = element.attributes.get(name) ?? ""; return /^\d+(?:px)?$/u.test(value) ? parseInt(value, 10) : Infinity; };
    if (!srcs.length || known.has(srcs[0]) || size("width") < 200 || size("height") < 140 || NO_PICTURE.test(`${marks(element)} ${alt} ${new URL(srcs[0]).pathname.slice(0, 500)}`)) continue;
    const section = sectionOf(element);
    const count = (perSection.get(section) ?? 0) + 1;
    perSection.set(section, count);
    if (count > (section ? 3 : MAX_PICTURES)) continue;
    known.add(srcs[0]);
    pictures.push({ srcs: [...new Set(srcs)], label: (alt || headings.get(section) || "").slice(0, 300), via: "img" });
  }
  return pictures;
}

export async function lookOf(html: string, sheets: string[], base: URL, brandName: string): Promise<{ probe: StyleProbe | null; logos: LogoCandidate[]; images: ImageCandidate[] }> {
  const elements = parsePage(html);
  const computed = await computeStyles(elements, parseStyles(sheets));
  const theme = elements.find(element => element.name === "meta" && element.attributes.get("name")?.toLowerCase() === "theme-color" && !/dark/iu.test(element.attributes.get("media") ?? ""));
  const from = baseOf(elements, base);
  return { probe: probeOf(elements, computed, solidColour(theme?.attributes.get("content") ?? "")), logos: logosOf(elements, computed, from, brandName), images: picturesOf(elements, computed, from) };
}

/** Fetches the page's stylesheets, each address checked like the page's own, and reads the look from them. */
export async function readStaticLook(fetcher: SafeFetcher, html: string, base: URL, brandName: string) {
  const bounded = replaceSpans(html.slice(0, MAX_HTML), /<!--/, /-->/, "");
  const from = [...openTags(bounded, "base")].map(({ tag }) => attributesOf(tag.slice(5)).get("href")).find(Boolean);
  const start = (from && addressOf(from, base)) || base;
  const wanted: ({ at: number; url: URL } | { at: number; css: string })[] = [];
  for (const { at, tag } of openTags(bounded, "link")) {
    const attributes = attributesOf(tag.slice(5));
    if (!/\bstylesheet\b/iu.test(attributes.get("rel") ?? "") || /\balternate\b/iu.test(attributes.get("rel") ?? "") || /print|dark/iu.test(attributes.get("media") ?? "")) continue;
    const url = addressOf(attributes.get("href") ?? "", start);
    if (url && !/^(?:fonts\.googleapis\.com|use\.typekit\.net)$/u.test(url.hostname) && wanted.filter(item => "url" in item).length < MAX_SHEETS) wanted.push({ at, url });
  }
  for (const { start: at, end } of spans(bounded, /<style\b/, /<\/style/)) {
    const block = bounded.slice(at, end - "</style".length);
    wanted.push({ at, css: block.slice(block.indexOf(">") + 1) });
  }
  const budget = new ByteBudget(ALL_SHEETS_BYTES);
  const sheets = await Promise.all(wanted.sort((a, b) => a.at - b.at).map(async item => {
    if ("css" in item) return item.css;
    try {
      const fetched = await fetcher.fetch(item.url, { limit: SHEET_BYTES, accept: "text/css,*/*;q=0.1", timeoutMs: 10_000, maxRedirects: 2, allowRedirect: (_, to) => to.protocol === "https:", budget });
      return fetched.status === 200 && fetched.contentType === "text/css" ? decodeText(fetched) : "";
    } catch { return ""; }
  }));
  return lookOf(html, sheets, base, brandName);
}
