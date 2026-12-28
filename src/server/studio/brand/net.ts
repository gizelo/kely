import { lookup as dnsLookup } from "node:dns/promises";
import { Agent, request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { AppError, requireCondition } from "../../errors";

export type ResolvedAddress = { address: string; family: number };

function ipv4Number(address: string) {
  return address.split(".").reduce((value, part) => value * 256 + Number(part), 0) >>> 0;
}

function inV4(address: string, base: string, bits: number) {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ipv4Number(address) & mask) === (ipv4Number(base) & mask);
}

export function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) {
    const blocked: [string, number][] = [
      ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
      ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
      ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
      ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
      ["168.63.129.16", 32], // Azure's host service, on a public address
    ];
    return !blocked.some(([base, bits]) => inV4(address, base, bits));
  }
  if (family !== 6) return false;
  const normalized = address.toLowerCase();
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/u)?.[1];
  if (mapped) return isPublicAddress(mapped);
  const mappedHex = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u);
  if (mappedHex) {
    const value = parseInt(mappedHex[1], 16) * 65536 + parseInt(mappedHex[2], 16);
    return isPublicAddress(`${value >>> 24}.${(value >>> 16) & 255}.${(value >>> 8) & 255}.${value & 255}`);
  }
  // Global unicast is 2000::/3; a shorter first group such as `2::1` is 0002::, outside it.
  const groups = normalized.match(/^([23][0-9a-f]{3}):([0-9a-f]{0,4})/u);
  if (!groups) return false;
  const first = parseInt(groups[1], 16);
  const second = parseInt(groups[2] || "0", 16);
  if (first === 0x2001 && (second < 0x200 || second === 0xdb8)) return false; // 2001::/23 (Teredo, benchmarking, ORCHID) and documentation
  if (first === 0x2002) return false; // 6to4 carries an IPv4 address
  return !(first === 0x3fff && second < 0x1000); // documentation
}

export function assertPublicResolution(addresses: ResolvedAddress[]) {
  requireCondition(addresses.length > 0 && addresses.length <= 16 && addresses.every((item) => (item.family === 4 || item.family === 6) && isPublicAddress(item.address)), "unsafe_source", "That source does not resolve only to public internet addresses.", 422);
}

async function resolvePublic(hostname: string) {
  let addresses: ResolvedAddress[];
  try { addresses = await dnsLookup(hostname, { all: true, verbatim: true }); }
  catch { throw new AppError("source_unavailable", "Kely could not resolve that public source.", 422); }
  assertPublicResolution(addresses);
  return addresses;
}

/** Answers every lookup with the address that was already checked, so the connection cannot be re-resolved elsewhere. */
export function pinnedLookup(selected: ResolvedAddress): LookupFunction {
  return ((_hostname: string, options: { all?: boolean }, callback: (...args: any[]) => void) => {
    if (options?.all) callback(null, [{ address: selected.address, family: selected.family }]);
    else callback(null, selected.address, selected.family);
  }) as LookupFunction;
}

export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

const BLOCKED_HOST = /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|localdomain|svc|arpa|invalid|test|example)$/iu;

const unsafe = () => new AppError("site_blocked", "That address is not a public website, so Kely did not open it. Check the spelling.", 422);

/** Normalises what the owner typed into an https URL Kely may open; http is upgraded, anything else is refused. */
export function siteUrl(value: string): URL {
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//iu.test(value.trim()) ? value.trim() : `https://${value.trim()}`); }
  catch { throw new AppError("site_invalid", "Enter the website as a full address, for example https://example.com.", 422); }
  if (url.protocol === "http:") url.protocol = "https:";
  assertOpenable(url);
  url.hash = "";
  return url;
}

export function assertOpenable(url: URL) {
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) throw unsafe();
  // `localhost.` names the same host as `localhost`.
  const host = url.hostname.replace(/^\[|\]$|\.$/gu, "");
  if (isIP(host)) { if (!isPublicAddress(host)) throw unsafe(); return; }
  if (!host.includes(".") || BLOCKED_HOST.test(host)) throw unsafe();
}

export async function publicAddresses(hostname: string, resolve: Resolver = resolvePublic): Promise<ResolvedAddress[]> {
  const host = hostname.replace(/^\[|\]$/gu, "");
  const family = isIP(host);
  if (family) {
    if (!isPublicAddress(host)) throw unsafe();
    return [{ address: host, family }];
  }
  let addresses: ResolvedAddress[];
  try { addresses = await resolve(host); }
  catch (error) {
    if (error instanceof AppError && error.code === "unsafe_source") throw unsafe();
    throw new AppError("site_unreachable", "Kely could not find that website. Check the address, or add facts about the business yourself.", 422);
  }
  try { assertPublicResolution(addresses); } catch { throw unsafe(); }
  return addresses;
}

// `www.com` keeps its www: without it every .com would count as the same site.
const bareHost = (url: URL) => url.hostname.toLowerCase().replace(/^www\.(?=[^.]+\.)/u, "");

/** Same registrable site, approximated without a public-suffix list: the host, its www twin and its subdomains. */
export function sameSite(base: URL, candidate: URL) {
  const root = bareHost(base);
  const host = bareHost(candidate);
  return host === root || host.endsWith(`.${root}`);
}

export type BrowserRequest = { url: string; method: string; resourceType: string; mainFrame: boolean };

const SAME_SITE_TYPES = new Set(["document", "script", "stylesheet", "image", "xhr", "fetch"]);
const CROSS_SITE_TYPES = new Set(["script", "stylesheet", "image"]);

/**
 * The synchronous half of the browser policy: scheme, port, method, and which resource types may leave the site.
 * Cross-site documents, frames and data requests are refused so the page cannot pull other sites' text into the reading.
 */
export function browserRequestAllowed(base: URL, request: BrowserRequest): boolean {
  let url: URL;
  try { url = new URL(request.url); } catch { return false; }
  try { assertOpenable(url); } catch { return false; }
  if (request.method !== "GET") return false;
  if (sameSite(base, url)) return SAME_SITE_TYPES.has(request.resourceType);
  return !request.mainFrame && CROSS_SITE_TYPES.has(request.resourceType);
}

/**
 * Chromium arguments for a browser whose every request is answered through `route`, so it never needs the network
 * itself. The dead proxy and the resolver rule catch what never becomes a routable request (preconnect, dns-prefetch,
 * QUIC), which would otherwise skip the private-address checks; `<-loopback>` stops loopback from bypassing the proxy.
 */
export const OFFLINE_CHROMIUM_ARGS = ["--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--host-resolver-rules=MAP * ~NOTFOUND"];

export type Fetched = { url: URL; status: number; contentType: string; charset: string | null; location: string | null; bytes: Buffer };

/** Bounds the bytes one analysis pulls through the browser, shared by every fetch that carries it. */
export class ByteBudget {
  used = 0;
  constructor(readonly limit: number) {}
  get exhausted() { return this.used >= this.limit; }
  charge(bytes: number) {
    this.used += bytes;
    if (this.used > this.limit) throw new AppError("site_too_large", "The site sent more than Kely reads in one analysis.", 422);
  }
}

/** A counting semaphore. `acquire` resolves to a release function, or to null when `waitMs` passes first; a waiter that gave up never takes a slot. */
export class Slots {
  private waiting: (() => void)[] = [];
  constructor(private free: number) {}

  async acquire(waitMs = Infinity): Promise<(() => void) | null> {
    if (this.free > 0) {
      this.free -= 1;
      return this.releaser();
    }
    const woken = await new Promise<boolean>(resolve => {
      const wake = () => { clearTimeout(timer); resolve(true); };
      const timer = Number.isFinite(waitMs) ? setTimeout(() => { this.waiting.splice(this.waiting.indexOf(wake), 1); resolve(false); }, waitMs) : undefined;
      this.waiting.push(wake);
    });
    return woken ? this.releaser() : null;
  }

  private releaser() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiting.shift();
      if (next) next(); else this.free += 1;
    };
  }
}

type FetchOptions = { limit: number; accept: string; timeoutMs: number; maxRedirects?: number; allowRedirect?: (from: URL, to: URL) => boolean; budget?: ByteBudget };

const USER_AGENT = "Mozilla/5.0 (compatible; KelyStudio/1.0; reads a brand's own site once during onboarding)";

function decode(bytes: Buffer, encoding: string, limit: number) {
  const options = { maxOutputLength: limit };
  if (!encoding || encoding === "identity") return bytes;
  if (encoding === "gzip" || encoding === "x-gzip") return gunzipSync(bytes, options);
  if (encoding === "br") return brotliDecompressSync(bytes, options);
  if (encoding === "deflate") return inflateSync(bytes, options);
  throw new AppError("site_unreadable", "The site sent content in an encoding Kely does not read.", 422);
}

/**
 * Fetches public https resources with the address pinned to the one that was checked, so a DNS answer cannot change
 * between the check and the connection. One instance per analysis; `close` releases its sockets.
 */
export class SafeFetcher {
  private hosts = new Map<string, Promise<ResolvedAddress[]>>();
  private agents = new Map<string, Agent>();
  private closed = false;

  constructor(private resolve: Resolver = resolvePublic) {}

  addresses(hostname: string) {
    const key = hostname.toLowerCase();
    let pending = this.hosts.get(key);
    if (!pending) {
      pending = publicAddresses(key, this.resolve);
      this.hosts.set(key, pending);
    }
    return pending;
  }

  private async agent(hostname: string) {
    const key = hostname.toLowerCase();
    const addresses = await this.addresses(key);
    let agent = this.agents.get(key);
    if (!agent) {
      const selected = addresses.find(item => item.family === 4) ?? addresses[0];
      agent = new Agent({ keepAlive: true, maxSockets: 6, lookup: pinnedLookup(selected) });
      this.agents.set(key, agent);
    }
    return agent;
  }

  async once(url: URL, options: FetchOptions): Promise<Fetched> {
    assertOpenable(url);
    const agent = await this.agent(url.hostname);
    if (this.closed) throw new AppError("site_timeout", "Kely stopped reading the site.", 422);
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (error: Error | null, value?: Fetched) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (error) reject(error); else resolve(value!);
      };
      const request = httpsRequest(url, {
        method: "GET",
        agent,
        headers: { Accept: options.accept, "Accept-Encoding": "gzip, deflate, br", "User-Agent": USER_AGENT, "Accept-Language": "*" },
      }, response => {
        const status = response.statusCode ?? 0;
        const type = String(response.headers["content-type"] ?? "");
        const location = typeof response.headers.location === "string" ? response.headers.location : null;
        const chunks: Buffer[] = [];
        let total = 0;
        response.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > options.limit) return response.destroy(new AppError("site_too_large", "A page on the site is too large to read safely.", 422));
          try { options.budget?.charge(chunk.length); }
          catch (error) { return response.destroy(error as AppError); }
          chunks.push(chunk);
        });
        response.on("end", () => {
          try {
            const raw = Buffer.concat(chunks);
            const bytes = decode(raw, String(response.headers["content-encoding"] ?? "").trim().toLowerCase(), options.limit);
            if (bytes.length > raw.length) options.budget?.charge(bytes.length - raw.length);
            finish(null, {
              url, status, location,
              contentType: type.split(";", 1)[0].trim().toLowerCase(),
              charset: type.match(/charset=["']?([\w-]+)/iu)?.[1]?.toLowerCase() ?? null,
              bytes,
            });
          } catch (error) {
            finish(error instanceof AppError ? error : new AppError("site_unreadable", "A page on the site could not be decoded.", 422));
          }
        });
        response.on("error", error => finish(error instanceof AppError ? error : new AppError("site_unreachable", "The site stopped answering while Kely was reading it.", 422)));
      });
      const timer = setTimeout(() => request.destroy(new AppError("site_timeout", "The site took too long to answer.", 422)), options.timeoutMs);
      request.on("error", error => finish(error instanceof AppError ? error : new AppError("site_unreachable", "Kely could not connect to the site.", 422)));
      request.end();
    });
  }

  /** Follows up to `maxRedirects` redirects, each re-checked; a redirect the caller does not allow ends the fetch. */
  async fetch(start: URL, options: FetchOptions): Promise<Fetched> {
    let url = start;
    for (let hop = 0; ; hop += 1) {
      const result = await this.once(url, options);
      if (result.status < 300 || result.status >= 400 || !result.location) return result;
      let next: URL;
      try { next = new URL(result.location, url); } catch { return result; }
      if (next.protocol === "http:" && sameSite(url, next)) next.protocol = "https:";
      if (hop >= (options.maxRedirects ?? 0) || !(options.allowRedirect?.(url, next) ?? false)) return result;
      next.hash = "";
      url = next;
    }
  }

  /** Destroys open sockets, failing fetches in flight; later fetches fail at once. */
  close() {
    this.closed = true;
    for (const agent of this.agents.values()) agent.destroy();
    this.agents.clear();
  }
}

/** Uses the caller's fetcher, or one of its own that is closed afterwards. */
export async function withFetcher<T>(given: SafeFetcher | undefined, work: (fetcher: SafeFetcher) => Promise<T>): Promise<T> {
  const fetcher = given ?? new SafeFetcher();
  try { return await work(fetcher); } finally { if (!given) fetcher.close(); }
}

export function decodeText(fetched: Pick<Fetched, "bytes" | "charset">) {
  const sniffed = fetched.charset ?? fetched.bytes.subarray(0, 2048).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/iu)?.[1]?.toLowerCase() ?? "utf-8";
  try { return new TextDecoder(sniffed).decode(fetched.bytes); } catch { return new TextDecoder("utf-8").decode(fetched.bytes); }
}
