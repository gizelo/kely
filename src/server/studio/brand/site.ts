import path from "node:path";
import type { Browser, BrowserContext, Page, Route } from "@playwright/test";
import { z } from "zod";
import { AppError } from "../../errors";
import { decode } from "../visual/sanitize";
import { firstContent, openTags, replaceSpans, spans, stripTags } from "../scan";
import { chromiumEnv, studioSiteRender } from "../env";
import type { StyleProbe } from "./kit";
import { browserRequestAllowed, ByteBudget, decodeText, OFFLINE_CHROMIUM_ARGS, sameSite, SafeFetcher, siteUrl, Slots, type Resolver } from "./net";
import { readStaticLook, withoutNotices } from "./static-look";

export type SitePage = { url: string; title: string; text: string; via: "static" | "rendered" };
export type LogoCandidate = { kind: "svg"; svg: string } | { kind: "img"; src: string };
/** What the home page says about itself: `<html lang>`, `og:site_name`, `<title>` and the company names in its JSON-LD. Untrusted text. */
export type SiteIdentity = { lang: string; siteName: string; title: string; companies: string[] };
/**
 * A picture on the site worth keeping for slides: the share image, a content image, or a piece of the site's own graphics
 * (`graphic`: inline SVG, canvas, SVG file or CSS background). `srcs` are tried in order; inline graphics are data URLs.
 */
export type ImageCandidate = { srcs: string[]; label: string; via: "og" | "img" | "background" | "inline"; graphic?: boolean };
export type SiteReading = { home: string; pages: SitePage[]; probe: StyleProbe | null; logos: LogoCandidate[]; images: ImageCandidate[]; identity: SiteIdentity; notes: string[]; /** The top of the home page as a visitor sees it, a JPEG 1440 px wide. */ screenshot?: Buffer | null };

const MAX_PAGES = 5;
const PAGE_TEXT_LIMIT = 40_000;
const HTML_LIMIT = 3 * 1024 * 1024;
const SUBRESOURCE_LIMIT = 6 * 1024 * 1024;
const THIN_TEXT = 600;
/** With fewer pictures than this from the home page, inner pages are opened in the browser for theirs. */
const ENOUGH_IMAGES = 6;
const SCREENSHOT_HEIGHT = 5_400;
const READ_BUDGET_MS = 110_000;
const READ_DEADLINE_MS = 140_000;
const UNWIND_MS = 5_000;
const QUEUE_WAIT_MS = 300_000;
const ROUTED_BYTES = 30 * 1024 * 1024;
const ROUTED_FETCHES = 8;
const STOPPED_EARLY = "Kely stopped reading early to stay within its time limit, so some pages were left out.";
const OVER_BUDGET = "The site sent more than Kely reads in one analysis, so some of its files were skipped.";

/**
 * The reading notes an owner sees. Notes about single pages (an HTTP status, a path that failed to render) stay in the
 * analysis event for diagnosis and reach the owner as one plain sentence.
 */
export function siteNotesForOwner(notes: string[]): string[] {
  const general = [STOPPED_EARLY, OVER_BUDGET];
  const kept = general.filter(note => notes.includes(note));
  return notes.some(note => !general.includes(note)) ? ["Kely could not open some pages of your site; it read the rest.", ...kept] : kept;
}

// One site read at a time per process; on globalThis so a dev-server hot reload keeps the same queue.
const siteReads: Slots = ((globalThis as { __kelyStudioSiteReads?: Slots }).__kelyStudioSiteReads ??= new Slots(1));

const PAGE_HINTS: [RegExp, number][] = [
  [/(?:^|\/)(?:about|about-us|company|story|our-story|mission|team|ueber-uns|uber-uns|über-uns|unternehmen|praxis|o-nas|o-nás|o-firmie|pro-nas|про-нас|про-компанію|a-propos|qui-sommes-nous|quienes-somos|sobre-nosotros|sobre-nos|chi-siamo|over-ons|om-oss|om-os|rolunk|despre-noi|hakkimizda)(?:\/|$)/iu, 0],
  // What stays true for a business over months sits here more often than on its offers.
  [/(?:^|\/)(?:delivery|shipping|warranty|guarantee|returns|stores?|shops|locations|contacts?|dostavka[\w-]*|доставка[^/]*|oplata[\w-]*|garantiya|harantiia|гарантія|magaziny|магазини|kontakty?|контакти|versand|lieferung|garantie|filialen|standorte|kontakt|livraison|contacto?|envios|spedizioni|contatti)(?:\/|$)/iu, 1],
  [/(?:^|\/)(?:product|products|platform|features|how-it-works|solutions|services?|leistungen|behandlungen|angebot|uslugi|produkty?|cards?|business)(?:\/|$)/iu, 1],
  [/(?:^|\/)(?:pricing|prices|plans|preise|kosten|ceny|faq|faqs|questions|security|protection|courses?|menu|shop|catalog|katalog)(?:\/|$)/iu, 2],
];
const SKIP = /(?:^|\/)(?:privacy|terms|impressum|imprint|datenschutz|agb|cookie|cookies|legal|login|log-in|signin|sign-in|signup|sign-up|register|account|cart|checkout|wp-admin|feed|rss|tag|author|search)(?:\/|$)|\.(?:pdf|jpe?g|png|webp|gif|svg|zip|mp4|xml)$/iu;

function languagePrefix(url: URL) {
  return url.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/iu)?.[1]?.toLowerCase() ?? null;
}

const readablePath = (url: URL) => { try { return decodeURIComponent(url.pathname); } catch { return url.pathname; } };

export function pickPages(home: URL, links: { href: string; nav: boolean }[], limit = MAX_PAGES - 1): URL[] {
  const prefix = languagePrefix(home);
  const seen = new Set([home.href.replace(/\/$/u, "")]);
  const scored: { url: URL; score: number; order: number }[] = [];
  links.forEach((link, order) => {
    let url: URL;
    try { url = new URL(link.href, home); } catch { return; }
    url.hash = "";
    url.search = "";
    if (url.protocol !== "https:" || !sameSite(home, url) || SKIP.test(url.pathname)) return;
    const key = url.href.replace(/\/$/u, "");
    if (seen.has(key)) return;
    seen.add(key);
    const linkPrefix = languagePrefix(url);
    if (prefix && linkPrefix !== prefix) return;
    if (!prefix && linkPrefix && /^\/[a-z]{2}(?:-[a-z]{2})?\/?$/iu.test(url.pathname)) return;
    const depth = url.pathname.split("/").filter(Boolean).length - (prefix ? 1 : 0);
    if (depth < 1 || depth > 2) return;
    const path = readablePath(url);
    const hint = PAGE_HINTS.find(([pattern]) => pattern.test(path));
    const score = hint ? hint[1] : link.nav ? 3 : 9;
    if (score < 9) scored.push({ url, score, order });
  });
  return scored.sort((a, b) => a.score - b.score || a.order - b.order).slice(0, limit).map(item => item.url);
}

/** Tells whether a position is inside one of these elements. Ask for positions from left to right: each list is walked once. */
function within(html: string, names: string[]) {
  const regions = names.map(name => ({ list: [...spans(html, new RegExp(`<${name}\\b`), new RegExp(`</${name}>`))], next: 0 }));
  return (at: number) => regions.filter(region => {
    while (region.next < region.list.length && region.list[region.next].end <= at) region.next += 1;
    return region.next < region.list.length && region.list[region.next].start <= at;
  }).length > 0;
}

export function staticLinks(html: string) {
  const bounded = html.slice(0, 1024 * 1024);
  const links: { href: string; nav: boolean }[] = [];
  const inMenu = within(bounded, ["header", "nav"]);
  for (const { at, tag } of openTags(bounded, "a")) {
    const href = tag.match(/(?<![\w-])href\s*=\s*(?:"([^"]*)"|'([^']*)')/iu);
    if (href) links.push({ href: (href[1] ?? href[2] ?? "").replace(/&amp;/gu, "&"), nav: inMenu(at) });
  }
  return links;
}

// Passed as a string so the bundler and tsx leave it alone; it runs inside the page.
export const PROBE = `((brandName) => {
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const transparent = (c) => !c || c === "transparent" || /rgba\\([^)]*,\\s*0\\)$/.test(c);
  const add = (map, key, value) => { map[key] = (map[key] || 0) + value; };
  const bg = {}, fg = {}, actions = {}, bodyFonts = {}, backdrops = [];
  const cookie = "[class*=cookie i],[id*=cookie i],[class*=consent i],[id*=consent i],[class*=gdpr i],[id*=usercentrics i]";
  // Sites mark <html> or <body> with such a class while the banner is open; that is the page, not the banner.
  const inBanner = (el) => { const box = el.closest(cookie); return !!box && box !== document.documentElement && !box.contains(document.body) && !box.querySelector("main, h1"); };
  const nodes = Array.from(document.querySelectorAll("body, body *")).slice(0, 4000);
  for (const el of nodes) {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) continue;
    if (inBanner(el)) continue;
    const r = el.getBoundingClientRect();
    const area = Math.min(r.width, 2400) * Math.min(r.height, 6000);
    if (area <= 0) continue;
    if (!transparent(s.backgroundColor)) add(bg, s.backgroundColor, area);
    let own = 0;
    for (const n of el.childNodes) if (n.nodeType === 3) own += n.textContent.trim().length;
    if (own > 1) {
      add(fg, s.color, own);
      if (/^(P|LI|SPAN|DIV|TD|DD)$/.test(el.tagName)) add(bodyFonts, s.fontFamily, own);
    }
    if (el.matches("a, button, [role=button], input[type=submit]") && !transparent(s.backgroundColor) && area < 120000) add(actions, s.backgroundColor, area);
    if (s.backgroundImage && s.backgroundImage.indexOf("url(") !== -1 && r.width >= 480 && r.height >= 180) {
      const m = s.backgroundImage.match(/url\\("([^"]+)"\\)/);
      if (m) backdrops.push({ el, src: new URL(m[1], location.href).href, area });
    }
  }
  const heading = Array.from(document.querySelectorAll("h1, h2")).find((el) => visible(el) && !inBanner(el));
  const hs = heading ? getComputedStyle(heading) : null;
  const bodyFont = Object.entries(bodyFonts).sort((a, b) => b[1] - a[1])[0];
  const rootBg = [document.body, document.documentElement].map((el) => getComputedStyle(el).backgroundColor).find((c) => !transparent(c)) || "rgb(255, 255, 255)";
  add(bg, rootBg, 1);

  const hay = (el) => [el, el.parentElement, el.parentElement && el.parentElement.parentElement].filter(Boolean)
    .map((n) => [n.id, n.getAttribute("class"), n.getAttribute("alt"), n.getAttribute("aria-label"), n.getAttribute("title"), n.tagName === "IMG" ? n.getAttribute("src") : ""].join(" ")).join(" ").toLowerCase();
  const name = (brandName || "").toLowerCase();
  const svgMarkup = (el) => {
    const r = el.getBoundingClientRect();
    const clone = el.cloneNode(true);
    const originals = el.querySelectorAll("*");
    clone.querySelectorAll("*").forEach((node, i) => {
      const cs = getComputedStyle(originals[i]);
      if (cs.fill && cs.fill !== "none" && !/url\\(/.test(cs.fill)) node.setAttribute("fill", cs.fill);
      if (cs.stroke && cs.stroke !== "none" && !/url\\(/.test(cs.stroke)) node.setAttribute("stroke", cs.stroke);
    });
    const rootFill = getComputedStyle(el).fill;
    if (!clone.getAttribute("fill") && rootFill && rootFill !== "none" && !/url\\(/.test(rootFill)) clone.setAttribute("fill", rootFill);
    if (!clone.getAttribute("viewBox")) clone.setAttribute("viewBox", "0 0 " + Math.round(r.width) + " " + Math.round(r.height));
    clone.setAttribute("width", String(Math.round(r.width)));
    clone.setAttribute("height", String(Math.round(r.height)));
    return clone.outerHTML;
  };
  const candidates = [];
  for (const el of Array.from(document.querySelectorAll("img, svg")).slice(0, 400)) {
    const tag = el.tagName.toLowerCase();
    if (tag === "svg" && el.parentElement && el.parentElement.closest("svg")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 10 || r.top > 600) continue;
    const text = hay(el);
    let score = 0;
    let named = /logo|brand|wordmark/.test(text);
    if (named) score += 4;
    if (el.closest("header, nav, [class*=header i], [class*=navbar i]")) score += 3;
    const link = el.closest("a");
    if (link) { try { const u = new URL(link.href, location.href); if (u.host === location.host && /^\\/([a-z]{2}(-[a-z]{2})?\\/?)?$/i.test(u.pathname)) { score += 3; named = true; } } catch (e) {} }
    if (r.top < 160) score += 2;
    if (r.left < 480) score += 1;
    if (name && text.replaceAll(location.host, "").includes(name.split(" ")[0])) { score += 2; named = true; }
    if (/instagram|facebook|tiktok|youtube|telegram|twitter|linkedin|whatsapp|icon|arrow|chevron|menu|burger|flag|close|search|cart|avatar|app-?store|google-?play/.test(text)) score -= 6;
    if (r.width / r.height > 10 || r.width / r.height < 0.4) score -= 2;
    if (!named || score < 5) continue;
    if (tag === "svg") {
      candidates.push({ score, kind: "svg", svg: svgMarkup(el).slice(0, 250000) });
    } else {
      const src = el.currentSrc || el.src;
      if (src) candidates.push({ score, kind: "img", src });
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  const skipImage = /logo|icon|sprite|avatar|badge|flag|emoji|pixel|track|spacer|placeholder|payment|app-?store|google-?play|qr-?code|gravatar|captcha|fade|overlay|divider/;
  const contextOf = (el) => {
    const figure = el.closest("figure");
    const caption = figure && figure.querySelector("figcaption");
    if (caption && caption.innerText.trim()) return caption.innerText;
    const section = el.closest("section, article, header, [class*=hero i]");
    const heading = section && section.querySelector("h1, h2, h3");
    return heading ? heading.innerText : "";
  };
  const pictures = [];
  const graphics = [];
  // A row of team portraits or blog covers must not crowd out everything else.
  const alike = {};
  const crowded = (el, r) => {
    const section = el.closest("section") || document.body;
    if (!section.dataset.kelySection) section.dataset.kelySection = String(Object.keys(alike).length + 1);
    const key = section.dataset.kelySection + ":" + Math.round(r.width / 20) + "x" + Math.round(r.height / 20);
    alike[key] = (alike[key] || 0) + 1;
    return alike[key] > 3;
  };
  const share = document.querySelector('meta[property="og:image"], meta[property="og:image:url"], meta[name="og:image"], meta[name="twitter:image"]');
  if (share && share.content) {
    try {
      const alt = document.querySelector('meta[property="og:image:alt"], meta[name="twitter:image:alt"]');
      pictures.push({ srcs: [new URL(share.content, location.href).href], label: (alt && alt.content) || "", via: "og", area: Infinity });
    } catch (e) {}
  }
  for (const el of Array.from(document.querySelectorAll("img")).slice(0, 600)) {
    if (inBanner(el) || el.closest("svg")) continue;
    const r = el.getBoundingClientRect();
    const file = el.currentSrc || el.src || "";
    if (/^data:image\\/svg|\\.svg(?:[?#]|$)/i.test(file)) {
      if (r.width >= 100 && r.height >= 100 && !skipImage.test(hay(el)) && !crowded(el, r)) graphics.push({ srcs: [file], label: (el.getAttribute("alt") || "").trim() || contextOf(el), via: "img", graphic: true, area: r.width * r.height });
      continue;
    }
    if (r.width < 200 || r.height < 140 || r.width / r.height > 4 || r.width / r.height < 0.25) continue;
    if ((el.naturalWidth || 0) < 320 || (el.naturalHeight || 0) < 200) continue;
    if (skipImage.test(hay(el))) continue;
    const srcs = [el.src, el.currentSrc].filter((src) => src && !/^data:/.test(src));
    if (!srcs.length || crowded(el, r)) continue;
    pictures.push({ srcs: Array.from(new Set(srcs)), label: (el.getAttribute("alt") || "").trim() || contextOf(el), via: "img", area: r.width * r.height });
  }
  for (const item of backdrops) {
    if (skipImage.test(hay(item.el)) || skipImage.test(item.src.toLowerCase())) continue;
    const drawn = /^data:image\\/svg|\\.svg(?:[?#]|$)/i.test(item.src);
    (drawn ? graphics : pictures).push({ srcs: [item.src], label: contextOf(item.el), via: "background", ...(drawn ? { graphic: true } : {}), area: item.area });
  }
  for (const el of Array.from(document.querySelectorAll("svg, canvas")).slice(0, 400)) {
    const r = el.getBoundingClientRect();
    if (r.width < 100 || r.height < 100 || r.width / r.height > 8 || inBanner(el)) continue;
    if (el.parentElement && el.parentElement.closest("svg, header, nav, footer")) continue;
    if (skipImage.test(hay(el)) || crowded(el, r)) continue;
    let src = "";
    try { src = el.tagName.toLowerCase() === "canvas" ? el.toDataURL("image/png") : "data:image/svg+xml," + encodeURIComponent(svgMarkup(el)); } catch (e) {}
    if (src.length > 200 && src.length < 1500000) graphics.push({ srcs: [src], label: contextOf(el), via: "inline", graphic: true, area: r.width * r.height });
  }
  const once = (list) => { const seen = new Set(); return list.sort((a, b) => b.area - a.area).filter((item) => !seen.has(item.srcs[0]) && seen.add(item.srcs[0])); };
  const links = Array.from(document.querySelectorAll("a[href]")).slice(0, 600).map((a) => ({ href: a.href, nav: !!a.closest("header, nav") }));
  return {
    probe: {
      heading: hs ? { font: hs.fontFamily, color: hs.color } : null,
      body: bodyFont ? { font: bodyFont[0], color: getComputedStyle(document.body).color } : { font: getComputedStyle(document.body).fontFamily, color: getComputedStyle(document.body).color },
      backgrounds: Object.entries(bg).sort((a, b) => b[1] - a[1]).slice(0, 24),
      foregrounds: Object.entries(fg).sort((a, b) => b[1] - a[1]).slice(0, 24),
      actions: Object.entries(actions).sort((a, b) => b[1] - a[1]).slice(0, 12),
      rootBackground: rootBg,
    },
    logos: candidates.slice(0, 3).map(({ score, ...rest }) => rest),
    images: [...once(pictures).slice(0, 18), ...once(graphics).slice(0, 10)].map(({ area, ...rest }) => rest),
    identity: {
      lang: (document.documentElement.getAttribute("lang") || "").slice(0, 40),
      siteName: ((document.querySelector('meta[property="og:site_name"], meta[name="og:site_name"], meta[name="application-name"]') || {}).content || "").slice(0, 200),
      title: (document.title || "").slice(0, 200),
      jsonLd: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).slice(0, 12).map((n) => (n.textContent || "").slice(0, 60000)),
    },
    links,
  };
})`;

const SCROLL = `(async () => {
  for (let i = 0; i < 16 && window.scrollY + window.innerHeight < document.documentElement.scrollHeight; i += 1) { window.scrollBy(0, window.innerHeight); await new Promise((r) => setTimeout(r, 200)); }
  window.scrollTo(0, 0);
  await new Promise((r) => setTimeout(r, 300));
})()`;

/** Leaves the page itself on the screenshot: consent banners, chat buttons and other floating boxes go. */
const HIDE_FLOATING = `(() => {
  for (const el of Array.from(document.querySelectorAll("body *")).slice(0, 6000)) {
    if (getComputedStyle(el).position !== "fixed" || el.closest("header, nav") || el.querySelector("main, h1")) continue;
    const r = el.getBoundingClientRect();
    if (r.top > 120 || r.height < 600) el.style.setProperty("display", "none", "important");
  }
})()`;

/** The probe runs beside the page's own scripts, so what it says about pictures is checked again here. */
const MAX_PAGE_IMAGES = 28;
const imageCandidateSchema = z.object({
  srcs: z.array(z.string().max(1_500_000)).min(1).max(12), label: z.string().transform(label => label.slice(0, 500)),
  via: z.enum(["og", "img", "background", "inline"]), graphic: z.boolean().optional(),
});
const checkedImages = (value: unknown): ImageCandidate[] => (Array.isArray(value) ? value.slice(0, MAX_PAGE_IMAGES) : []).flatMap(item => {
  const parsed = imageCandidateSchema.safeParse(item);
  return parsed.success ? [parsed.data] : [];
});

type Rendered = { url: string; title: string; text: string; probe: StyleProbe; logos: LogoCandidate[]; images: ImageCandidate[]; identity: Omit<SiteIdentity, "companies"> & { jsonLd: string[] }; links: { href: string; nav: boolean }[]; screenshot: Buffer | null };

// Resolved at run time from the project root: the bundler would otherwise rewrite the require and break Playwright's own loading.
const requireFromRoot = (specifier: string) => process.getBuiltinModule("node:module").createRequire(path.join(process.cwd(), "package.json"))(specifier);

/** One sandboxed headless Chromium per analysis, every request routed through the SafeFetcher; nothing reaches the network unchecked. */
class SiteBrowser {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private redirect: URL | null = null;
  private closed = false;
  private budget = new ByteBudget(ROUTED_BYTES);
  private fetches = new Slots(ROUTED_FETCHES);

  constructor(private base: URL, private fetcher: SafeFetcher, private notes: string[]) {}

  private async open() {
    if (this.context) return this.context;
    if (this.closed) throw new AppError("site_timeout", "Kely stopped reading the site.", 422);
    const { chromium } = requireFromRoot("@playwright/test") as typeof import("@playwright/test");
    this.browser = await chromium.launch({
      headless: true,
      chromiumSandbox: true,
      env: chromiumEnv(),
      args: [...OFFLINE_CHROMIUM_ARGS, "--disable-features=WebRtcHideLocalIpsWithMdns", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--no-first-run"],
    });
    if (this.closed) {
      await this.browser.close().catch(() => undefined);
      throw new AppError("site_timeout", "Kely stopped reading the site.", 422);
    }
    this.context = await this.browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block", acceptDownloads: false, bypassCSP: false, javaScriptEnabled: true });
    await this.context.routeWebSocket(/.*/u, socket => { void socket.close(); });
    await this.context.route("**/*", route => this.handle(route).catch(() => undefined));
    return this.context;
  }

  private noteOverBudget() {
    if (!this.notes.includes(OVER_BUDGET)) this.notes.push(OVER_BUDGET);
  }

  private async handle(route: Route) {
    const request = route.request();
    let mainFrame = false;
    try { mainFrame = request.isNavigationRequest() && request.frame().parentFrame() === null; } catch { /* service-worker requests have no frame */ }
    const target = { url: request.url(), method: request.method(), resourceType: request.resourceType(), mainFrame };
    if (!browserRequestAllowed(this.base, target)) return route.abort("blockedbyclient");
    if (this.budget.exhausted) {
      this.noteOverBudget();
      return route.abort("blockedbyclient");
    }
    const release = (await this.fetches.acquire())!;
    try {
      const url = new URL(target.url);
      const fetched = await this.fetcher.fetch(url, {
        limit: target.resourceType === "document" ? HTML_LIMIT : SUBRESOURCE_LIMIT,
        accept: request.headers().accept ?? "*/*",
        timeoutMs: 12_000,
        maxRedirects: mainFrame ? 0 : 3,
        allowRedirect: (_from, to) => browserRequestAllowed(this.base, { ...target, url: to.href, mainFrame: false }),
        budget: this.budget,
      });
      if (fetched.status >= 300 && fetched.status < 400) {
        // Chromium would follow a fulfilled redirect without routing it, so the hop is re-issued as a new navigation instead.
        const next = mainFrame && fetched.location ? new URL(fetched.location, url) : null;
        if (next && browserRequestAllowed(this.base, { ...target, url: next.href })) this.redirect = next;
        return route.abort("blockedbyclient");
      }
      const headers: Record<string, string> = { "content-type": fetched.charset ? `${fetched.contentType}; charset=${fetched.charset}` : fetched.contentType || "application/octet-stream" };
      return route.fulfill({ status: fetched.status, headers, body: fetched.bytes });
    } catch {
      if (this.budget.exhausted) this.noteOverBudget();
      return route.abort("failed");
    } finally {
      release();
    }
  }

  async render(url: URL, brandName: string, withScreenshot = false): Promise<Rendered> {
    const context = await this.open();
    const page = await context.newPage();
    try {
      let target = url;
      for (let hop = 0; ; hop += 1) {
        this.redirect = null;
        try { await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 25_000 }); break; }
        catch (error) {
          if (!this.redirect || hop >= 3) throw error;
          target = this.redirect;
        }
      }
      await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined);
      await page.evaluate(SCROLL).catch(() => undefined);
      await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => undefined);
      const finalUrl = new URL(page.url());
      if (!sameSite(this.base, finalUrl)) throw new AppError("site_blocked", "The site sent Kely to another website.", 422);
      const result = await page.evaluate(`${PROBE}(${JSON.stringify(brandName)})`) as Omit<Rendered, "url" | "title" | "text" | "screenshot">;
      const text = await page.evaluate("document.body ? document.body.innerText : ''") as string;
      const title = (await page.title()).slice(0, 200);
      const screenshot = withScreenshot ? await this.screenshot(page) : null;
      return { ...result, images: checkedImages(result.images), url: finalUrl.href, title, text: text.slice(0, PAGE_TEXT_LIMIT), screenshot };
    } finally {
      await page.close().catch(() => undefined);
    }
  }

  private async screenshot(page: Page): Promise<Buffer | null> {
    try {
      await page.evaluate(HIDE_FLOATING);
      const height = await page.evaluate("document.documentElement.scrollHeight") as number;
      return await page.screenshot({ type: "jpeg", quality: 78, fullPage: true, clip: { x: 0, y: 0, width: 1440, height: Math.max(900, Math.min(height, SCREENSHOT_HEIGHT)) }, timeout: 15_000 });
    } catch {
      return null;
    }
  }

  async close() {
    this.closed = true;
    await this.context?.close().catch(() => undefined);
    await this.browser?.close().catch(() => undefined);
  }
}

const tidy = (text: string) => text.replace(/[^\S\n]+/gu, " ").replace(/\s*\n\s*/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();

async function staticPage(fetcher: SafeFetcher, url: URL) {
  const fetched = await fetcher.fetch(url, {
    limit: HTML_LIMIT, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", timeoutMs: 10_000, maxRedirects: 4,
    allowRedirect: (from, to) => to.protocol === "https:" && sameSite(from, to),
  });
  if (fetched.status !== 200) throw new AppError("site_unreachable", `The site answered with HTTP ${fetched.status}.`, 422);
  if (!["text/html", "application/xhtml+xml"].includes(fetched.contentType)) throw new AppError("site_unreadable", "That address is not a web page.", 422);
  const html = decodeText(fetched);
  return { url: fetched.url, ...pageText(withoutNotices(html)), html };
}

/** The text of any public page, for checking a quote a web search returned; null when it cannot be read. */
export async function publicPageText(fetcher: SafeFetcher, address: string): Promise<{ url: string; text: string } | null> {
  try {
    const fetched = await fetcher.fetch(new URL(address), { limit: HTML_LIMIT, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", timeoutMs: 10_000, maxRedirects: 4, allowRedirect: (_from, to) => to.protocol === "https:" });
    if (fetched.status !== 200 || !/^(?:text\/html|application\/xhtml\+xml)$/u.test(fetched.contentType)) return null;
    return { url: address, text: pageText(decodeText(fetched), 200_000).text };
  } catch { return null; }
}

export type OpenedDocument = { kind: "page"; url: URL; title: string; text: string; html: string } | { kind: "pdf"; url: URL; bytes: Buffer };

const PDF_LIMIT = 8 * 1024 * 1024;
const RENDER_WAIT_MS = 20_000;
const RENDER_ONE_MS = 45_000;
const isHome = (url: URL) => url.pathname.split("/").filter(Boolean).length === (languagePrefix(url) ? 1 : 0);

/** One public page or PDF as it is now; null when it does not open. A page that only sends to the home page is gone. */
export async function openDocument(fetcher: SafeFetcher, address: URL): Promise<OpenedDocument | null> {
  let fetched: Awaited<ReturnType<SafeFetcher["fetch"]>>;
  try {
    fetched = await fetcher.fetch(address, { limit: PDF_LIMIT, accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5", timeoutMs: 15_000, maxRedirects: 4, allowRedirect: (_from, to) => to.protocol === "https:" });
  } catch { return null; }
  if (fetched.status !== 200 || (isHome(fetched.url) && !isHome(address))) return null;
  if (fetched.bytes.subarray(0, 1024).includes("%PDF-")) return { kind: "pdf", url: fetched.url, bytes: fetched.bytes };
  if (!["text/html", "application/xhtml+xml"].includes(fetched.contentType)) return null;
  const html = decodeText(fetched).slice(0, HTML_LIMIT);
  // Scripts go first: a shop's page can carry more of them than the text reader looks at.
  const page = pageText(withoutNotices(replaceSpans(html, EXECUTABLE, END_OF_EXECUTABLE, " ")));
  return { kind: "page", url: fetched.url, title: page.title || compact(firstContent(html, "title"), 200), text: page.text, html };
}

/** The text of one page that is written by its scripts, read in the browser; null when that is off, busy or fails. */
export async function renderedText(fetcher: SafeFetcher, url: URL): Promise<{ title: string; text: string; images: ImageCandidate[] } | null> {
  if (!studioSiteRender()) return null;
  const release = await siteReads.acquire(RENDER_WAIT_MS);
  if (!release) return null;
  const browser = new SiteBrowser(url, fetcher, []);
  const timer = setTimeout(() => void browser.close(), RENDER_ONE_MS);
  try {
    const { title, text, images } = await browser.render(url, "");
    return { title, text: tidy(text), images };
  } catch { return null; } finally {
    clearTimeout(timer);
    await browser.close();
    release();
  }
}

/** The address relative ones on a page start from. */
export function baseAddress(html: string, page: URL): URL {
  for (const { tag } of openTags(html.slice(0, 512 * 1024), "base")) {
    const href = attribute(tag, "href");
    if (href && URL.canParse(href, page)) return new URL(href, page);
  }
  return page;
}

const attribute = (tag: string, name: string) => {
  const found = tag.match(new RegExp(`(?<![\\w-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "iu"));
  return decodeEntities(found?.[1] ?? found?.[2] ?? "").trim();
};

export type PageLink = { url: URL; text: string; region: "menu" | "footer" | "body" };

/** The https links of a page with their words. */
export function pageLinks(html: string, page: URL): PageLink[] {
  const bounded = html.slice(0, HTML_LIMIT);
  const base = baseAddress(bounded, page);
  const inMenu = within(bounded, ["header", "nav"]);
  const inFooter = within(bounded, ["footer"]);
  const links: PageLink[] = [];
  for (const { start, end } of spans(bounded, /<a\s/, /<\/a>/)) {
    if (links.length >= 1_500) break;
    const whole = bounded.slice(start, Math.min(end, start + 8_192));
    const tag = whole.slice(0, whole.indexOf(">") + 1);
    const href = attribute(tag, "href");
    if (!href || !URL.canParse(href, base)) continue;
    const url = new URL(href, base);
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:") continue;
    url.hash = "";
    const [menu, footer] = [inMenu(start), inFooter(start)];
    links.push({ url, text: compact(stripTags(whole, " "), 200) || attribute(tag, "title") || attribute(tag, "aria-label"), region: footer ? "footer" : menu ? "menu" : "body" });
  }
  return links;
}

const SITEMAP_LIMIT = 5 * 1024 * 1024;
const MAX_SITEMAPS = 4;
const MAX_LISTED = 10_000;

/** The addresses a site lists in its sitemap.xml, through at most three of the files an index names. */
export async function sitemapPages(fetcher: SafeFetcher, home: URL): Promise<URL[]> {
  const listed = async (url: URL) => {
    try {
      const fetched = await fetcher.fetch(url, { limit: SITEMAP_LIMIT, accept: "application/xml,text/xml,*/*;q=0.5", timeoutMs: 10_000, maxRedirects: 2, allowRedirect: (from, to) => to.protocol === "https:" && sameSite(from, to) });
      const xml = fetched.status === 200 ? decodeText(fetched) : "";
      const found: URL[] = [];
      for (const { start, end } of spans(xml, /<loc>/, /<\/loc>/)) {
        if (found.length >= MAX_LISTED) break;
        const address = decodeEntities(xml.slice(start + 5, Math.min(end - 6, start + 2_100)).replace(/<!\[CDATA\[|\]\]>/gu, "")).trim().replace(/^http:/iu, "https:");
        if (URL.canParse(address) && new URL(address).protocol === "https:" && sameSite(home, new URL(address))) found.push(new URL(address));
      }
      return { index: /<sitemapindex\b/iu.test(xml.slice(0, 4_096)), found };
    } catch { return { index: false, found: [] }; }
  };
  const first = await listed(new URL("/sitemap.xml", home));
  if (!first.index) return first.found;
  // Shops list thousands of products and few pages; the files with offers and pages come first.
  const rank = (url: URL) => (NEWS_HINT.test(url.pathname.replace(/\.xml$/iu, "")) ? 0 : /page/iu.test(url.pathname) ? 1 : /product|service|post/iu.test(url.pathname) ? 2 : 3);
  const files = first.found.filter(url => !/\.gz$/iu.test(url.pathname)).sort((a, b) => rank(a) - rank(b)).slice(0, MAX_SITEMAPS - 1);
  return (await Promise.all(files.map(listed))).flatMap(file => file.found).slice(0, MAX_LISTED);
}

const DATED_TYPE = /(?:Product|ProductGroup|Event|Festival|Course|Service|Offer|MenuItem|Vehicle|Car)$/u;

/** What a page's structured data says about products, offers and events: a line of text for each, and their pictures. Untrusted text. */
export function structuredData(html: string, page: URL): { lines: string[]; images: { src: string; label: string }[] } {
  const lines: string[] = [];
  const images: { src: string; label: string }[] = [];
  const base = baseAddress(html, page);
  let nodes = 0;
  const words = (value: unknown, max = 200): string => (typeof value === "string" || typeof value === "number" ? compact(String(value), max) : "");
  const nameOf = (value: unknown): string => (value && typeof value === "object" && !Array.isArray(value) ? words((value as Record<string, unknown>).name) : words(value));
  const picture = (value: unknown, label: string) => {
    for (const item of [value].flat().slice(0, 10)) {
      const src = item && typeof item === "object" ? words((item as Record<string, unknown>).contentUrl ?? (item as Record<string, unknown>).url, 2_000) : words(item, 2_000);
      if (src && URL.canParse(src, base) && /^https?:$/u.test(new URL(src, base).protocol)) images.push({ src: new URL(src, base).href.replace(/^http:/u, "https:"), label });
    }
  };
  const walk = (value: unknown, depth: number, of: string) => {
    if (depth > 8 || !value || typeof value !== "object" || (nodes += 1) > 2_000) return;
    if (Array.isArray(value)) { value.slice(0, 200).forEach(item => walk(item, depth + 1, of)); return; }
    const record = value as Record<string, unknown>;
    const type = [record["@type"]].flat().find(item => typeof item === "string" && DATED_TYPE.test(item)) as string | undefined;
    const name = nameOf(record.name) || of;
    if (type) {
      const price = words(record.price) || [words(record.lowPrice), words(record.highPrice)].filter(Boolean).join(" to ");
      const said = [
        price && `price ${price} ${words(record.priceCurrency, 10)}`.trim(),
        words(record.availability).split("/").at(-1),
        words(record.startDate ?? record.validFrom) && `from ${words(record.startDate ?? record.validFrom, 40)}`,
        words(record.endDate ?? record.validThrough) && `until ${words(record.endDate ?? record.validThrough, 40)}`,
        words(record.priceValidUntil) && `price listed until ${words(record.priceValidUntil, 40)}`,
        nameOf(record.location) && `at ${nameOf(record.location)}`,
      ].filter(Boolean);
      if (name && said.length && lines.length < 40) lines.push(`${name}: ${said.join("; ")}`);
      if (images.length < 30) picture(record.image, name);
    }
    for (const [key, child] of Object.entries(record)) if (!["image", "review", "aggregateRating", "location"].includes(key)) walk(child, depth + 1, type ? name : of);
  };
  for (const block of jsonLd(html)) try { walk(JSON.parse(block), 0, ""); } catch { /* sites ship broken JSON-LD */ }
  const meta = new Map([...openTags(html.slice(0, 512 * 1024), "meta")].map(({ tag }) => [attribute(tag, "property").toLowerCase(), attribute(tag, "content")]));
  const price = meta.get("product:price:amount") || meta.get("og:price:amount");
  if (price && !lines.some(line => line.includes("price "))) lines.push(`${meta.get("og:title") || "This page"}: price ${price} ${meta.get("product:price:currency") || meta.get("og:price:currency") || ""}`.trim().slice(0, 300));
  return { lines: [...new Set(lines)], images };
}

export const NEWS_HINT = /(?:^|[/-])(?:news|blog|press|events?|sales?|offers?|deals?|promo\w*|promotions?|akci[\w-]*|aktsi[\w-]*|акці[^/]*|новини|novyny|novosti|новинки|novinki|aktuell\w*|neuigkeiten|angebote|aktionen|actualites|offres|noticias|ofertas|promocje|aktualnosci|novita|offerte)(?:[/-]|\.(?:html?|php|aspx?)$|$)/iu;

/** The home page and up to three pages for news and offers, as they are now. Throws when the home page cannot be read. */
export async function newsPages(website: string): Promise<{ url: string; text: string }[]> {
  const fetcher = new SafeFetcher();
  try {
    const home = await staticPage(fetcher, new URL(website));
    const base = new URL(home.url);
    const found = new Map<string, URL>();
    for (const { href } of staticLinks(home.html)) {
      const url = URL.canParse(href, base) ? new URL(href, base) : null;
      if (!url || url.protocol !== "https:" || !sameSite(base, url) || !NEWS_HINT.test(readablePath(url))) continue;
      url.hash = "";
      if (!found.has(url.pathname)) found.set(url.pathname, url);
    }
    // Section pages list what is new; the addresses of single articles are longer.
    const sections = [...found.values()].sort((a, b) => a.pathname.length - b.pathname.length).slice(0, 3);
    const others = await Promise.all(sections.map(url => staticPage(fetcher, url).catch(() => null)));
    return [home, ...others].filter(page => page !== null).map(({ url, text }) => ({ url: String(url), text }));
  } finally {
    fetcher.close();
  }
}

const compact = (value: string, maximum: number) => decodeEntities(value).replace(/\s+/gu, " ").trim().slice(0, maximum);

const EXECUTABLE = /<(?:script|style|template|noscript|svg)\b/;
const END_OF_EXECUTABLE = /<\/(?:script|style|template|noscript|svg)>/;

/** Title and visible text of static HTML; scripts, styles, templates and comments never reach the text. */
export function pageText(html: string, limit = PAGE_TEXT_LIMIT) {
  const bounded = html.slice(0, 512 * 1024);
  const title = compact(firstContent(bounded, "title"), 200);
  const withoutExecutable = replaceSpans(bounded, EXECUTABLE, END_OF_EXECUTABLE, " ");
  return { title, text: compact(stripTags(replaceSpans(withoutExecutable, /<!--/, /-->/, " "), " "), limit) };
}

/**
 * Reads the home page and up to four same-site pages. Static HTML is used where it carries enough text; the home page
 * is always rendered (computed styles and the logo need a browser) and thin pages are rendered too. Reads run one at a
 * time per process; the wait for a turn is capped separately from the read's own deadline.
 */
export async function readSite(website: string, brandName: string, options: { resolve?: Resolver; render?: boolean } = {}): Promise<SiteReading> {
  const start = siteUrl(website);
  const release = await siteReads.acquire(QUEUE_WAIT_MS);
  if (!release) throw new AppError("site_busy", "Kely is busy reading other websites. Analyse again in a few minutes.", 503);
  try {
    return await readWithinDeadline(start, brandName, { ...options, render: options.render ?? studioSiteRender() });
  } finally {
    release();
  }
}

/**
 * When the deadline passes, the browser and every socket are closed so whatever is pending fails, and the read ends
 * with the pages it already has. It fails only if not even the home page was read.
 */
async function readWithinDeadline(start: URL, brandName: string, options: { resolve?: Resolver; render?: boolean }): Promise<SiteReading> {
  const fetcher = new SafeFetcher(options.resolve);
  const reading: SiteReading = { home: start.href, pages: [], probe: null, logos: [], images: [], identity: { lang: "", siteName: "", title: "", companies: [] }, notes: [] };
  const browser = options.render === false ? null : new SiteBrowser(start, fetcher, reading.notes);
  let expired = false;
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<void>(resolve => {
    timer = setTimeout(() => {
      expired = true;
      void browser?.close();
      fetcher.close();
      resolve();
    }, READ_DEADLINE_MS);
  });
  const work = collect(start, brandName, fetcher, browser, reading, () => expired);
  try {
    await Promise.race([work, deadline.then(() => Promise.race([work.catch(() => undefined), new Promise(resolve => setTimeout(resolve, UNWIND_MS))]))]);
  } catch (error) {
    if (!expired) throw error;
  } finally {
    clearTimeout(timer);
    fetcher.close();
    await Promise.race([browser?.close(), new Promise(resolve => setTimeout(resolve, UNWIND_MS))]);
  }
  if (expired) {
    if (!reading.pages.length) throw new AppError("site_timeout", "Kely ran out of time reading your website. Try again in a minute.", 422);
    if (!reading.notes.includes(STOPPED_EARLY)) reading.notes.push(STOPPED_EARLY);
  }
  return { ...reading, pages: [...reading.pages], notes: [...reading.notes] };
}

async function collect(start: URL, brandName: string, fetcher: SafeFetcher, browser: SiteBrowser | null, reading: SiteReading, expired: () => boolean) {
  const started = Date.now();
  const { notes, pages } = reading;
  await fetcher.addresses(start.hostname);
  let home = start;

  const render = async (url: URL, { screenshot = false, optional = false } = {}) => {
    if (!browser || expired() || Date.now() - started > READ_BUDGET_MS) return null;
    try { return await browser.render(url, brandName, screenshot); }
    catch (error) {
      if (!expired() && !optional) notes.push(error instanceof AppError ? error.message : `Rendering ${url.pathname} failed.`);
      return null;
    }
  };

  let first: Awaited<ReturnType<typeof staticPage>> | null = null;
  try { first = await staticPage(fetcher, start); home = first.url; }
  catch (error) { notes.push(error instanceof AppError ? error.message : "The home page could not be fetched directly."); }
  const rendered = await render(home, { screenshot: true });
  if (!first && !rendered) throw new AppError("site_unreachable", "Kely could not open your website. Check the address.", 422);
  if (rendered) {
    reading.probe = rendered.probe;
    reading.logos = rendered.logos;
    reading.images = rendered.images;
    reading.screenshot = rendered.screenshot;
    home = new URL(rendered.url);
  } else {
    const look = await readStaticLook(fetcher, first!.html, first!.url, brandName).catch(() => null);
    reading.probe = look?.probe ?? null;
    reading.logos = look?.logos ?? [];
    reading.images = look?.images ?? [];
  }
  reading.home = home.href;
  const fromStatic = first ? staticIdentity(first.html) : null;
  reading.identity = {
    lang: rendered?.identity?.lang || fromStatic?.lang || "",
    siteName: rendered?.identity?.siteName || fromStatic?.siteName || "",
    title: rendered?.identity?.title || fromStatic?.title || "",
    companies: [...new Set([...companyNames(rendered?.identity?.jsonLd ?? []), ...(fromStatic?.companies ?? [])])].slice(0, 6),
  };
  const links = [...(first ? staticLinks(first.html) : []), ...(rendered?.links ?? [])];
  const shared = first && !reading.images.some(image => image.via === "og") ? shareImage(first.html, first.url) : null;
  if (shared) reading.images = [{ srcs: [shared], label: "", via: "og" }, ...reading.images];
  const homeText = rendered && (!first || rendered.text.length > first.text.length) ? tidy(rendered.text) : tidy(first!.text);
  pages.push({ url: home.href, title: rendered?.title || first?.title || "", text: homeText, via: rendered && homeText === tidy(rendered.text) ? "rendered" : "static" });

  for (const url of pickPages(home, links)) {
    if (expired() || Date.now() - started > READ_BUDGET_MS) { if (!notes.includes(STOPPED_EARLY)) notes.push(STOPPED_EARLY); break; }
    let page: SitePage | null = null;
    try {
      const fetched = await staticPage(fetcher, url);
      if (sameSite(start, fetched.url) && fetched.text.length >= THIN_TEXT) page = { url: fetched.url.href, title: fetched.title, text: tidy(fetched.text), via: "static" };
    } catch { /* fall through to rendering */ }
    const keep = (found: SitePage) => { if (!pages.some(existing => existing.url === found.url || existing.text === found.text)) pages.push(found); };
    if (page) keep(page);
    if (!page || (reading.probe && reading.images.filter(image => !image.graphic).length < ENOUGH_IMAGES)) {
      const shown = await render(url, { optional: page !== null });
      if (shown) {
        const known = new Set(reading.images.flatMap(image => image.srcs));
        reading.images.push(...shown.images.filter(image => image.via !== "og" && !image.srcs.some(src => known.has(src))));
      }
      if (!page && shown && shown.text.trim().length > 0 && !expired()) keep({ url: shown.url, title: shown.title, text: tidy(shown.text), via: "rendered" });
    }
  }
}

/** Page builders often escape twice ("&amp;#8211;"), so what the first pass leaves is decoded once more. */
const decodeEntities = (text: string) => decode(decode(text));

const COMPANY_TYPE = /(?:Organization|Business|Store|Shop|Corporation|Brand|Restaurant|Cafe|Bakery|Clinic|Dentist|Hotel|School|Agency|Service|WebSite)$/u;
// Their nested brands and publishers are other companies.
const NOT_THE_SITE = /(?:Product|Offer|Article|Posting|Review|ItemList|BreadcrumbList|Event)$/u;

/** The names a page's JSON-LD gives the business itself. Untrusted text. */
function companyNames(blocks: string[]): string[] {
  const names: string[] = [];
  const walk = (node: unknown, depth: number) => {
    if (depth > 6 || !node || typeof node !== "object" || names.length >= 12) return;
    if (Array.isArray(node)) { node.slice(0, 50).forEach(item => walk(item, depth + 1)); return; }
    const record = node as Record<string, unknown>;
    const types = [record["@type"]].flat().filter(type => typeof type === "string") as string[];
    if (types.some(type => NOT_THE_SITE.test(type))) return;
    if (types.some(type => COMPANY_TYPE.test(type))) for (const name of [record.name, record.alternateName].flat()) if (typeof name === "string" && name.trim()) names.push(decodeEntities(name).replace(/\s+/gu, " ").trim().slice(0, 200));
    for (const [key, value] of Object.entries(record)) if (["@graph", "publisher", "mainEntity", "about", "parentOrganization"].includes(key)) walk(value, depth + 1);
  };
  for (const block of blocks) try { walk(JSON.parse(block), 0); } catch { /* sites ship broken JSON-LD */ }
  return [...new Set(names)];
}

/** The JSON-LD blocks of a page, unparsed. */
const jsonLd = (html: string) => [...spans(html.slice(0, HTML_LIMIT), /<script\b[^>]{0,300}application\/ld\+json[^>]{0,300}>/iu, /<\/script>/iu)].slice(0, 12)
  .map(span => html.slice(span.start, span.end).replace(/^<script\b[^>]*>|<\/script>$/giu, ""));

/** What static HTML says about the business, for when the home page could not be rendered. */
export function staticIdentity(html: string): SiteIdentity {
  const head = html.slice(0, 512 * 1024);
  // Conditional comments for old browsers can hold an `<html>` without a language before the real one.
  let lang = "";
  for (const { tag } of openTags(head, "html")) if ((lang = tag.match(/(?<![\w-])lang\s*=\s*["']?([A-Za-z-]{2,20})/iu)?.[1] ?? "")) break;
  const siteNameTag = [...openTags(head, "meta")].map(item => item.tag).find(tag => /\b(?:property|name)\s*=\s*["']og:site_name["']/iu.test(tag));
  const siteName = siteNameTag?.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/iu)?.slice(1).find(Boolean) ?? "";
  const title = firstContent(head, "title");
  return { lang, siteName: decodeEntities(siteName).trim().slice(0, 200), title: decodeEntities(title).replace(/\s+/gu, " ").trim().slice(0, 200), companies: companyNames(jsonLd(html)).slice(0, 6) };
}

/** The og:image of a static page, for when the home page could not be rendered. */
export function shareImage(html: string, base: URL): string | null {
  for (const { tag } of openTags(html.slice(0, 512 * 1024), "meta")) {
    if (!/\b(?:property|name)\s*=\s*["'](?:og:image(?::url)?|twitter:image)["']/iu.test(tag)) continue;
    const content = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/iu);
    const value = (content?.[1] ?? content?.[2] ?? "").replace(/&amp;/gu, "&").trim();
    if (!value || value.startsWith("data:")) continue;
    try { return new URL(value, base).href; } catch { continue; }
  }
  return null;
}

export async function fetchImage(fetcher: SafeFetcher, src: string, limit = 2 * 1024 * 1024): Promise<Buffer | null> {
  if (src.startsWith("data:")) {
    const match = src.match(/^data:image\/(?:png|jpeg|webp|svg\+xml)((?:;[^;,]*)*),(.*)$/su);
    if (!match) return null;
    // Hand-written SVG backgrounds often hold a bare "%", as in width='100%'.
    const plain = () => { try { return decodeURIComponent(match[2].replace(/%(?![0-9a-f]{2})/giu, "%25")); } catch { return ""; } };
    const bytes = /;\s*base64$/iu.test(match[1]) ? Buffer.from(match[2], "base64") : Buffer.from(plain(), "utf8");
    return bytes.length <= 2 * 1024 * 1024 ? bytes : null;
  }
  try {
    const fetched = await fetcher.fetch(new URL(src), { limit, accept: "image/png,image/jpeg,image/webp,image/svg+xml", timeoutMs: 10_000, maxRedirects: 2, allowRedirect: () => true });
    return fetched.status === 200 ? fetched.bytes : null;
  } catch {
    return null;
  }
}
