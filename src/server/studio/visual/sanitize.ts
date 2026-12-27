/**
 * The boundary between a model's HTML and CSS and the renderer. Input is hostile: only what is on the lists below is
 * written out again, from parsed pieces, so nothing passes by being misread. The only URLs that survive are
 * `assets/<name>` for a listed name and `#id` inside the slide.
 */

const HTML_TAGS = new Set((
  "a abbr address article aside b bdi blockquote br caption cite code col colgroup dd del dfn div dl dt em figcaption figure footer " +
  "h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark nav ol p pre q s samp section small span strong sub sup " +
  "table tbody td tfoot th thead time tr u ul var wbr"
).split(" "));
const SVG_TAGS = new Set((
  "svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textpath image lineargradient radialgradient stop " +
  "clippath mask pattern marker filter feblend fecolormatrix fecomponenttransfer fecomposite fedropshadow feflood fefunca fefuncb " +
  "fefuncg fefuncr fegaussianblur femerge femergenode femorphology feoffset feturbulence fedisplacementmap"
).split(" "));
// Drawn interfaces use these; as plain boxes they keep their classes and lose their behaviour.
const AS_SPAN = new Set(["button", "label"]);
const VOID = new Set(["br", "col", "hr", "img", "wbr"]);
// Their content is not markup or not for display, so it goes with the tag.
const DROP_WITH_CONTENT = new Set(["script", "style", "iframe", "object", "embed", "template", "noscript", "noembed", "noframes", "textarea", "title", "xmp", "plaintext", "head", "select", "math", "foreignobject", "audio", "video", "canvas", "desc", "metadata"]);

const ATTRIBUTES = new Set((
  "class id alt lang dir role colspan rowspan start reversed value width height " +
  "viewbox preserveaspectratio d points x y x1 y1 x2 y2 cx cy r rx ry dx dy fx fy fr transform offset orient refx refy rotate " +
  "fill fill-opacity fill-rule clip-rule clip-path mask filter opacity color stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray " +
  "stroke-dashoffset stroke-miterlimit stroke-opacity stop-color stop-opacity flood-color flood-opacity paint-order vector-effect pathlength " +
  "gradientunits gradienttransform spreadmethod patternunits patterncontentunits patterntransform maskunits maskcontentunits clippathunits " +
  "markerwidth markerheight markerunits marker-start marker-mid marker-end filterunits primitiveunits " +
  "text-anchor dominant-baseline alignment-baseline baseline-shift font-family font-size font-weight font-style letter-spacing word-spacing " +
  "textlength lengthadjust startoffset in in2 result mode operator k1 k2 k3 k4 type values stddeviation radius basefrequency numoctaves seed " +
  "stitchtiles scale xchannelselector ychannelselector tablevalues slope intercept amplitude exponent"
).split(" "));

const PROPERTIES = new RegExp(`^(?:${[
  "align-(?:content|items|self)", "justify-(?:content|items|self)", "place-(?:content|items|self)",
  "background(?:-(?:attachment|blend-mode|clip|color|image|origin|position(?:-[xy])?|repeat|size))?", "-webkit-background-clip",
  "border(?:-[a-z-]+)?", "outline(?:-(?:color|offset|style|width))?", "box-(?:shadow|sizing|decoration-break)", "-webkit-box-(?:orient|decoration-break)",
  "(?:margin|padding|inset)(?:-[a-z-]+)?", "top", "right", "bottom", "left", "(?:min-|max-)?(?:width|height|inline-size|block-size)", "aspect-ratio",
  "display", "position", "float", "clear", "z-index", "order", "isolation", "visibility", "opacity", "overflow(?:-[xy]|-wrap)?",
  "flex(?:-[a-z]+)?", "grid(?:-[a-z-]+)?", "gap", "row-gap", "column-gap", "columns", "column-[a-z-]+", "break-(?:after|before|inside)",
  "color", "font(?:-[a-z-]+)?", "line-height", "letter-spacing", "word-(?:break|spacing|wrap)", "white-space(?:-collapse)?", "text-[a-z-]+",
  "-webkit-text-(?:fill-color|stroke(?:-(?:color|width))?)", "hyphens", "hyphenate-[a-z-]+", "tab-size", "vertical-align", "direction", "unicode-bidi", "writing-mode",
  "list-style(?:-(?:position|type))?", "content", "quotes", "counter-(?:increment|reset|set)", "initial-letter",
  "transform(?:-(?:box|origin|style))?", "translate", "rotate", "scale", "perspective(?:-origin)?", "backface-visibility",
  "filter", "(?:-webkit-)?backdrop-filter", "mix-blend-mode", "(?:-webkit-)?clip-path", "(?:-webkit-)?mask(?:-[a-z-]+)?", "shape-(?:outside|margin|image-threshold)",
  "object-(?:fit|position)", "image-rendering", "(?:-webkit-)?line-clamp", "table-layout", "caption-side", "empty-cells",
  "fill(?:-(?:opacity|rule))?", "clip-rule", "stroke(?:-[a-z]+)?", "stop-(?:color|opacity)", "flood-(?:color|opacity)", "paint-order", "vector-effect",
  "d", "cx", "cy", "r", "rx", "ry", "x", "y", "dominant-baseline", "alignment-baseline", "baseline-shift", "-webkit-font-smoothing", "-moz-osx-font-smoothing",
  "--[a-z0-9_-]{1,60}",
].join("|")})$`, "iu");

// `image-set`, `src`, `cross-fade` and `element` stay out: the first two read a plain string as a URL.
const FUNCTIONS = new Set((
  "calc min max clamp var round mod rem abs sign sin cos tan sqrt pow hypot rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark " +
  "linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient " +
  "translate translatex translatey translatez translate3d scale scalex scaley scale3d rotate rotatex rotatey rotatez rotate3d skew skewx skewy matrix matrix3d perspective " +
  "blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia polygon circle ellipse inset path rect xywh repeat minmax fit-content counter counters attr"
).split(" "));

const MAX_NODES = 3_000;
const MAX_DEPTH = 60;
const MAX_CSS_DEPTH = 4;

export type Sanitised = { css: string; slides: string[]; removed: string[] };

class Notes {
  private readonly seen = new Set<string>();
  add(note: string) { if (this.seen.size < 20) this.seen.add(note.replace(/\s+/gu, " ").slice(0, 160)); }
  list() { return [...this.seen]; }
}

type Context = { names: Set<string>; notes: Notes };

/** Sanitises one design: its shared CSS and the inner HTML of every slide. `removed` says what a reviser should know was taken out. */
export function sanitiseDesign(css: string, slides: string[], assetNames: Iterable<string>): Sanitised {
  const context: Context = { names: new Set(assetNames), notes: new Notes() };
  return { css: sanitiseCss(css, context), slides: slides.map(html => serialise(parseHtml(html, context))), removed: context.notes.list() };
}

// ---------- URLs ----------

function safeUrl(raw: string, { names, notes }: Context): string | null {
  const url = raw.trim();
  if (/^#[\w-]{1,80}$/u.test(url)) return url;
  const name = /^(?:\.?\/)?assets\/([a-z0-9-]+\.[a-z]+)$/u.exec(url)?.[1];
  if (name && names.has(name)) return `assets/${name}`;
  notes.add(`"${url.slice(0, 80)}" is not one of the listed assets`);
  return null;
}

// ---------- CSS ----------

type Piece = { kind: "text" | "string" | "url" | "open" | "close" | "bad"; value: string };

/** Splits CSS into strings, `url(...)`, brackets and the text between them; comments vanish. A backslash outside a string is refused. */
function pieces(css: string): Piece[] {
  const found: Piece[] = [];
  let text = "";
  const flush = () => { if (text) found.push({ kind: "text", value: text }); text = ""; };
  for (let at = 0; at < css.length;) {
    const char = css[at];
    if (css.startsWith("/*", at)) {
      const end = css.indexOf("*/", at + 2);
      at = end < 0 ? css.length : end + 2;
      text += " ";
    } else if (char === '"' || char === "'") {
      const string = /^(["'])((?:\\[^\n]|(?!\1)[^\\\n])*)\1/u.exec(css.slice(at));
      flush();
      if (!string) { found.push({ kind: "bad", value: "" }); at += 1; continue; }
      found.push({ kind: "string", value: string[0].replace(/</gu, "\\3c ") });
      at += string[0].length;
    } else if (/^url\(/iu.test(css.slice(at, at + 4)) && !/[\w-]$/u.test(text)) {
      const end = css.indexOf(")", at);
      const url = end < 0 ? null : /^(?:"([^"\\\n]*)"|'([^'\\\n]*)'|([^"'()\\\s]*))$/u.exec(css.slice(at + 4, end).trim());
      flush();
      if (!url) { found.push({ kind: "bad", value: "" }); at += 4; continue; }
      found.push({ kind: "url", value: url[1] ?? url[2] ?? url[3] ?? "" });
      at = end + 1;
    } else if ("{([".includes(char)) { flush(); found.push({ kind: "open", value: char }); at += 1; }
    else if ("})]".includes(char)) { flush(); found.push({ kind: "close", value: char }); at += 1; }
    else if (char === "\\" || char === "<") { flush(); found.push({ kind: "bad", value: "" }); at += 1; }
    else { text += char; at += 1; }
  }
  flush();
  return found;
}

// A pattern anchored only at the end would take quadratic time on a long run of letters.
function lastWord(text: string): string {
  let from = text.length;
  while (from > 0 && /[\w-]/u.test(text[from - 1])) from -= 1;
  return text.slice(from);
}

function safeValue(value: Piece[], context: Context): string | null {
  let out = "";
  const open: string[] = [];
  for (const piece of value) {
    if (piece.kind === "bad") return null;
    if (piece.kind === "url") {
      const url = safeUrl(piece.value, context);
      if (!url) return null;
      out += `url("${url}")`;
    } else if (piece.kind === "open") {
      if (piece.value === "{") return null;
      const name = lastWord(out);
      if (piece.value === "(" && name && !FUNCTIONS.has(name.toLowerCase())) return null;
      open.push(piece.value === "(" ? ")" : "]");
      out += piece.value;
    } else if (piece.kind === "close") {
      if (open.pop() !== piece.value) return null;
      out += piece.value;
    } else {
      if (piece.kind === "text" && /[@>]/u.test(piece.value)) return null;
      out += piece.value;
    }
  }
  return open.length ? null : out.replace(/\s+/gu, " ").trim();
}

function declaration(parts: Piece[], context: Context): string {
  const first = parts[0];
  const match = first?.kind === "text" ? /^\s*([\w-]+)\s*:/u.exec(first.value) : null;
  if (!match) return "";
  const property = match[1].startsWith("--") ? match[1] : match[1].toLowerCase();
  if (!PROPERTIES.test(property)) return "";
  const value = safeValue([{ kind: "text", value: first.value.slice(match[0].length) }, ...parts.slice(1)], context);
  if (!value) return "";
  if (property !== "position") return `${property}:${value};`;
  // A fixed box is laid out against the page, outside the slide that clips it. A variable could hide one.
  const position = value.replace(/^(?:fixed|sticky)\b/iu, "absolute");
  return /^(?:static|relative|absolute)(?: ?!important)?$/iu.test(position) ? `position:${position};` : "";
}

/** Splits text pieces at every `;` so that one declaration or prelude is one list. */
function splitStatements(source: Piece[]): Piece[] {
  return source.flatMap(piece => (piece.kind === "text" ? piece.value.split(/(;)/u).filter(Boolean).map(value => ({ kind: "text" as const, value })) : [piece]));
}

const SELECTOR = /^[\p{L}\p{N}\s.#>+~*:()[\]="'^$|,&%_-]+$/u;
const CONDITION = /^[\w\s:.,()%/-]+$/u;

/** The index of the brace that closes the one opened before `from`, or the end. */
function closingBrace(source: Piece[], from: number): number {
  let depth = 1;
  for (let at = from; at < source.length; at += 1) {
    if (source[at].kind === "open" && source[at].value === "{") depth += 1;
    else if (source[at].kind === "close" && source[at].value === "}" && (depth -= 1) === 0) return at;
  }
  return source.length;
}

function block(source: Piece[], from: number, context: Context, depth: number, inRule: boolean): { css: string; next: number } {
  let css = "";
  let current: Piece[] = [];
  let brackets = 0;
  let at = from;
  for (; at < source.length; at += 1) {
    const piece = source[at];
    if (piece.kind === "close" && piece.value === "}") {
      if (depth === 0) { current = []; brackets = 0; continue; }
      break;
    }
    if (piece.kind === "open" && piece.value === "{") {
      const prelude = current.map(item => (item.kind === "url" || item.kind === "bad" ? "<" : item.value)).join("").replace(/\s+/gu, " ").trim();
      current = [];
      brackets = 0;
      const conditional = /^@(?:media|supports)\b(.*)$/iu.exec(prelude);
      if (depth >= MAX_CSS_DEPTH) { at = closingBrace(source, at + 1); continue; }
      const nested = block(source, at + 1, context, depth + 1, conditional ? inRule : true);
      at = nested.next;
      const allowed = conditional ? CONDITION.test(conditional[1]) : SELECTOR.test(prelude);
      if (allowed) { if (nested.css) css += `${prelude}{${nested.css}}`; }
      else if (prelude.startsWith("@")) context.notes.add(`the rule ${prelude.split(" ")[0]} is not available`);
      continue;
    }
    if (piece.kind === "text" && piece.value === ";" && brackets === 0) {
      if (inRule) css += declaration(current, context);
      else if (/^\s*@/u.test(current[0]?.value ?? "")) context.notes.add(`the rule ${current[0].value.trim().split(/\s/u)[0]} is not available`);
      current = [];
      continue;
    }
    if (piece.kind === "open") brackets += 1;
    if (piece.kind === "close") brackets = Math.max(0, brackets - 1);
    current.push(piece);
  }
  if (inRule) css += declaration(current, context);
  return { css, next: at };
}

export function sanitiseCss(css: string, context: Context): string {
  return block(splitStatements(pieces(css)), 0, context, 0, false).css;
}

function sanitiseInlineStyle(style: string, context: Context): string {
  const source = splitStatements(pieces(style));
  if (source.some(piece => (piece.kind === "open" || piece.kind === "close") && "{}".includes(piece.value))) return "";
  return block(source, 0, context, 0, true).css;
}

// ---------- HTML ----------

type Element = { tag: string; attributes: [string, string][]; children: Node[] };
type Node = string | Element;

const LATIN = (
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest " +
  "Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig " +
  "agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml"
).split(" ");
const ENTITIES: Record<string, string> = {
  ...Object.fromEntries(LATIN.map((name, index) => [name, String.fromCodePoint(0xa0 + index)])),
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", zwnj: "\u200c", zwj: "\u200d",
  ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„", lsaquo: "‹", rsaquo: "›",
  bull: "•", minus: "−", euro: "€", trade: "™", le: "≤", ge: "≥", ne: "≠", asymp: "≈", infin: "∞", permil: "‰", prime: "′", Prime: "″",
  larr: "←", uarr: "↑", rarr: "→", darr: "↓", harr: "↔", check: "✓", cross: "✗", star: "☆", starf: "★", oelig: "œ", OElig: "Œ", scaron: "š", Scaron: "Š",
};

export function decode(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#([0-9]{1,7})|([a-z][a-z0-9]*));?/giu, (whole, hex?: string, decimal?: string, name?: string) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole;
    const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
    return code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : " ";
  });
}

const escapeText = (text: string) => text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
const escapeAttribute = (text: string) => escapeText(text).replace(/"/gu, "&quot;");

function attributesOf(tag: string, source: string, context: Context): [string, string][] {
  const kept = new Map<string, string>();
  for (const match of source.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu)) {
    const name = match[1].toLowerCase();
    if (kept.has(name)) continue;
    const value = decode(match[2] ?? match[3] ?? match[4] ?? "");
    if (name === "style") {
      const style = sanitiseInlineStyle(value, context);
      if (style) kept.set(name, style);
    } else if ((name === "src" && tag === "img") || ((name === "href" || name === "xlink:href") && ["use", "image", "textpath", "lineargradient", "radialgradient", "pattern"].includes(tag))) {
      const url = safeUrl(value, context);
      const fits = tag === "img" || tag === "image" ? url?.startsWith("assets/") : url?.startsWith("#");
      if (url && fits) kept.set(name === "src" ? "src" : "href", url);
    } else if (ATTRIBUTES.has(name) || /^aria-[a-z]+$/u.test(name)) {
      if (/[(\\]/u.test(value) && !["alt", "aria-label", "class", "d", "transform", "gradienttransform", "patterntransform"].includes(name)) {
        const safe = safeValue(pieces(value), context);
        if (safe) kept.set(name, safe);
      } else kept.set(name, value);
    }
  }
  return [...kept];
}

const ENDS_PARAGRAPH = new Set("address article aside blockquote div dl figcaption figure footer h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section table ul".split(" "));
const ENDS_SIBLING: Record<string, { ends: string[]; within: string[] }> = {
  li: { ends: ["li"], within: ["ul", "ol"] },
  dt: { ends: ["dt", "dd"], within: ["dl"] }, dd: { ends: ["dt", "dd"], within: ["dl"] },
  td: { ends: ["td", "th"], within: ["tr", "table"] }, th: { ends: ["td", "th"], within: ["tr", "table"] },
  tr: { ends: ["tr"], within: ["table"] },
};

/** Closes what a browser would close by itself; otherwise writing the end tags out later would add empty elements. */
function closeImplied(open: Element[], tag: string) {
  const rule = ENDS_SIBLING[tag];
  if (rule) {
    const at = open.findLastIndex(element => rule.ends.includes(element.tag) || rule.within.includes(element.tag));
    if (at > 0 && rule.ends.includes(open[at].tag)) open.length = at;
  }
  if (ENDS_PARAGRAPH.has(tag)) {
    const at = open.findLastIndex(element => element.tag === "p");
    if (at > 0) open.length = at;
  }
}

type Tag = { closing: boolean; name: string; attributes: string; end: number };

/**
 * Reads the tag that starts at `from`. "text" means this `<` starts none; "end" means it is never finished, and a
 * browser drops everything from there. Walks forward only: a pattern with quoted parts takes cubic time on hostile input.
 */
function readTag(html: string, from: number): Tag | "text" | "end" {
  const start = /^<(\/?)([a-z][^\s/><"']{0,40})/iu.exec(html.slice(from, from + 50));
  if (!start) return "text";
  const attributes = from + start[0].length;
  for (let at = attributes; at < html.length; at += 1) {
    const char = html[at];
    if (char === ">") return { closing: start[1] === "/", name: start[2].toLowerCase(), attributes: html.slice(attributes, at), end: at + 1 };
    if (char === "<") return "text";
    if (char === '"' || char === "'") {
      at = html.indexOf(char, at + 1);
      if (at < 0) return "end";
    }
  }
  return "end";
}

/** The position after the end tag of a dropped element; -1 when it has none. */
function afterEndTag(html: string, name: string, from: number): number {
  const end = new RegExp(`</${name}`, "giu");
  end.lastIndex = from;
  const close = end.exec(html) ? html.indexOf(">", end.lastIndex) : -1;
  return close < 0 ? -1 : close + 1;
}

function parseHtml(html: string, context: Context): Node[] {
  const root: Element = { tag: "", attributes: [], children: [] };
  const open: Element[] = [root];
  let nodes = 0;
  let position = 0;
  const text = (value: string) => { if (value) open.at(-1)!.children.push(decode(value)); };
  for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", Math.max(at + 1, position))) {
    if (html[at + 1] === "!" || html[at + 1] === "?") {
      text(html.slice(position, at));
      const mark = html.startsWith("<!--", at) ? "-->" : ">";
      const end = html.indexOf(mark, at + 2);
      position = end < 0 ? html.length : end + mark.length;
      continue;
    }
    const read = readTag(html, at);
    if (read === "text") continue;
    text(html.slice(position, at));
    if (read === "end") { position = html.length; break; }
    position = read.end;
    const { name } = read;
    if (read.closing) {
      const tag = AS_SPAN.has(name) ? "span" : name;
      const depth = open.findLastIndex(element => element.tag === tag);
      if (depth > 0) open.length = depth;
      continue;
    }
    const selfClosed = read.attributes.trimEnd().endsWith("/");
    if (DROP_WITH_CONTENT.has(name)) {
      context.notes.add(`<${name}> is not available`);
      const after = afterEndTag(html, name, position);
      if (after >= 0) position = after;
      else if (!selfClosed) position = html.length;
      continue;
    }
    if (!HTML_TAGS.has(name) && !SVG_TAGS.has(name) && !AS_SPAN.has(name)) { context.notes.add(`<${name.slice(0, 30)}> is not available`); continue; }
    if ((nodes += 1) > MAX_NODES || open.length > MAX_DEPTH) { context.notes.add("the slide has too many elements"); break; }
    const tag = AS_SPAN.has(name) ? "span" : name;
    const drawing = open.findIndex(element => element.tag === "svg");
    if (drawing < 0 && SVG_TAGS.has(tag) && tag !== "svg") continue;
    // A browser ends the drawing at an HTML tag; left inside, its end tags would close the slide around it.
    if (drawing > 0 && HTML_TAGS.has(tag) && tag !== "a") open.length = drawing;
    closeImplied(open, tag);
    const element: Element = { tag, attributes: attributesOf(tag, read.attributes, context), children: [] };
    open.at(-1)!.children.push(element);
    if (!VOID.has(tag) && !(SVG_TAGS.has(tag) && selfClosed)) open.push(element);
  }
  if (nodes <= MAX_NODES && open.length <= MAX_DEPTH) text(html.slice(position));
  return root.children;
}

function serialise(nodes: Node[]): string {
  return nodes.map(node => {
    if (typeof node === "string") return escapeText(node);
    const attributes = node.attributes.map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join("");
    return VOID.has(node.tag) ? `<${node.tag}${attributes}>` : `<${node.tag}${attributes}>${serialise(node.children)}</${node.tag}>`;
  }).join("");
}

// ---------- Text of stored markup ----------

const visible = (text: string) => text.trim().length > 0;

/** The text pieces of one stored slide, in order. */
export function slideTexts(html: string): string[] {
  const texts: string[] = [];
  const walk = (nodes: Node[]) => { for (const node of nodes) { if (typeof node === "string") { if (visible(node)) texts.push(node.replace(/\s+/gu, " ").trim()); } else walk(node.children); } };
  walk(parseHtml(html, { names: new Set(), notes: new Notes() }));
  return texts;
}

/** Puts hand-edited text into one stored slide; null when the pieces do not line up with its markup. */
export function withSlideTexts(html: string, texts: string[], assetNames: Iterable<string>): string | null {
  const tree = parseHtml(html, { names: new Set(assetNames), notes: new Notes() });
  let next = 0;
  const walk = (nodes: Node[]): Node[] => nodes.map(node => {
    if (typeof node !== "string") return { ...node, children: walk(node.children) };
    if (!visible(node)) return node;
    const replacement = texts[next++] ?? "";
    return `${node.slice(0, node.length - node.trimStart().length)}${replacement.trim()}${node.slice(node.trimEnd().length)}`;
  });
  const edited = walk(tree);
  return next === texts.length ? serialise(edited) : null;
}
