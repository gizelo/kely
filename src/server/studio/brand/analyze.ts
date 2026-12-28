import { createHash } from "node:crypto";
import sharp from "sharp";
import { AppError } from "../../errors";
import { addressWords, DEFAULT_BRAND_STYLE, MIN_FACTS, type Asset, type Brand, type BrandBrief, type BrandFact, type BrandKit, type BrandStyle } from "../../../shared/studio";
import { callModel, STUDIO_MODELS } from "../openai";
import { heartbeat, logFailure, reportStage } from "../background";
import { isBudgetStop } from "../spend";
import { appendEvent, createAsset, isStorageFull, listAssets, readAssetBytes, requireBrand, StaleRun, updateBrand } from "../store";
import { cannedBrief, cannedFacts } from "./canned";
import { cleanLabel, differenceHash, hashDistance, prepareImage } from "../media/images";
import { identityOrigin, resolveIdentity } from "./identity";
import { refreshPostStyle } from "./post-style";
import { readIdentity, storeSitePage } from "./look";
import { describeSiteImages, looksLikeBanner } from "./vision";
import { buildKit } from "./kit";
import { SafeFetcher } from "./net";
import { briefMessages, briefOutputSchema, factsMessages, factsOutputSchema, promptPages, type BriefOutput } from "./prompts";
import { notePages } from "./pages";
import { webFacts } from "./web";
import { useSiteFonts } from "./site-fonts";
import { phrasesFoundIn, verifyFacts, type CandidateFact } from "./quotes";
import { fetchImage, readSite, siteNotesForOwner, type ImageCandidate, type LogoCandidate, type SiteReading } from "./site";

const MAX_SITE_FACTS = 12;
const MIN_TEXT_FOR_MODEL = 300;
const MAX_SITE_IMAGES = 20;
const MAX_SITE_GRAPHICS = 6;
const SITE_IMAGE_BYTES = 6 * 1024 * 1024;
const MIN_SITE_IMAGE_BYTES = 10 * 1024;
const MIN_SITE_GRAPHIC_BYTES = 200;
// Re-encodes of one file land 2–3 bits apart of 64, but two different light slides can land 6 apart, and a skipped
// picture is never stored. So only near-identical bits at nearly the same proportions are skipped here; other crops of
// one photo are left to the image description (`same_as`), which hides and keeps.
const NEAR_DUPLICATE_BITS = 3;
const NEAR_DUPLICATE_ASPECT = 0.02;
const SITE_IMAGE_BUDGET_MS = 30_000;
const LOOK_NOT_STUDIED = "Kely could not study the look of your site this time; the slides rest on its colours, fonts and pictures.";

/** Waits for all of them even when one fails, so that no paid call runs on after its step has ended. */
async function together<T extends readonly unknown[]>(work: readonly [...{ [K in keyof T]: Promise<T[K]> | T[K] }]): Promise<T> {
  const results = await Promise.allSettled(work);
  for (const result of results) if (result.status === "rejected") throw result.reason;
  return results.map(result => (result as PromiseFulfilledResult<unknown>).value) as unknown as T;
}

export function numberFacts(found: CandidateFact[], user: BrandFact[]): BrandFact[] {
  return [
    ...found.map(fact => ({ ...fact, source: fact.source ?? ("site" as const) })),
    ...user.map(fact => ({ claim: fact.claim, url: fact.url, quote: fact.quote, source: "user" as const })),
  ].slice(0, 60).map((fact, index) => ({ id: `F${index + 1}`, ...fact }));
}

async function storeLogo(ownerId: string, brandId: string, bytes: Buffer): Promise<{ assetId: string; lightOnly: boolean } | null> {
  const prepared = await prepareImage(bytes, "logo").catch(() => null);
  if (!prepared) return null;
  const hash = createHash("sha256").update(prepared.bytes).digest("hex");
  const lightOnly = prepared.contentType !== "image/svg+xml" || !prepared.singleColour;
  for (const existing of await listAssets(ownerId, { brandId })) {
    if (existing.kind !== "logo" || existing.meta.source !== "site" || existing.sizeBytes !== prepared.bytes.length) continue;
    const stored = await readAssetBytes(ownerId, existing.id).catch(() => null);
    if (stored && createHash("sha256").update(stored.bytes).digest("hex") === hash) return { assetId: existing.id, lightOnly };
  }
  await heartbeat();
  const asset = await createAsset(ownerId, { brandId, kind: "logo", contentType: prepared.contentType, bytes: prepared.bytes, meta: { width: prepared.width, height: prepared.height, source: "site" } });
  return { assetId: asset.id, lightOnly };
}

/** An uploaded logo wins over anything found on the site. */
async function chooseLogo(ownerId: string, brandId: string, candidates: LogoCandidate[]): Promise<{ assetId: string; lightOnly: boolean; origin: "site" | "upload" } | null> {
  const uploads = (await listAssets(ownerId, { brandId })).filter(asset => asset.kind === "logo" && asset.meta.source === "upload");
  const upload = uploads.at(-1);
  if (upload) {
    const lightOnly = upload.contentType !== "image/svg+xml" || !(await readAssetBytes(ownerId, upload.id)).bytes.toString("utf8").includes("currentColor");
    return { assetId: upload.id, lightOnly, origin: "upload" };
  }
  const fetcher = new SafeFetcher();
  try {
    for (const candidate of candidates) {
      const bytes = candidate.kind === "svg" ? Buffer.from(candidate.svg, "utf8") : await fetchImage(fetcher, candidate.src);
      const stored = bytes ? await storeLogo(ownerId, brandId, bytes) : null;
      if (stored) return { ...stored, origin: "site" };
    }
  } finally {
    fetcher.close();
  }
  return null;
}

/** The kit carries the brand's style; a brand that has not been analysed yet gets a default kit to hold it. */
export function withStyle(brand: Pick<Brand, "name" | "website" | "language" | "kit">, style: BrandStyle): BrandKit {
  const kit = brand.kit ?? buildKit({ name: brand.name, website: brand.website, language: brand.language, probe: null, logo: null });
  return { ...kit, style };
}

function keepOwnerEdits(next: BrandKit, previous: BrandKit | null): BrandKit {
  if (!previous?.origin) return previous?.style ? { ...next, style: previous.style } : next;
  return {
    ...next,
    ...(previous.identity ? { identity: previous.identity } : {}),
    ...(previous.style ? { style: previous.style } : {}),
    colors: previous.origin.colors === "user" ? previous.colors : next.colors,
    fonts: previous.origin.fonts === "user" ? previous.fonts : next.fonts,
    look: previous.origin.colors === "user" ? previous.look : next.look,
    handle: previous.handle || next.handle,
    origin: {
      ...next.origin!,
      colors: previous.origin.colors === "user" ? "user" : next.origin!.colors,
      fonts: previous.origin.fonts === "user" ? "user" : next.origin!.fonts,
      ...(previous.origin.name ? { name: previous.origin.name } : {}),
      ...(previous.origin.language ? { language: previous.origin.language } : {}),
    },
  };
}

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function fallbackLabel(brandName: string, home: string) {
  try { return `${brandName}: image from ${new URL(home).hostname.replace(/^www\./u, "")}`; } catch { return `${brandName}: image from the website`; }
}

/** True for a graphic without a visible mark: an empty or one-colour canvas, or an SVG whose parts live elsewhere in the page. */
async function drawsNothing(bytes: Buffer): Promise<boolean> {
  const { channels } = await sharp(bytes).stats();
  return channels.length === 4 ? channels[3].max < 40 : channels.every(channel => channel.stdev < 1);
}

/**
 * Stores the site's pictures and graphics as brand images. Every file goes through the SafeFetcher and is re-encoded or,
 * for SVG, sanitised and drawn; small files, duplicates and graphics that draw nothing are skipped. Images kept
 * from an earlier analysis (hidden or not) are not fetched again.
 */
export async function collectSiteImages(ownerId: string, brand: Pick<Brand, "id" | "name">, home: string, candidates: ImageCandidate[], logoAssetId: string | null): Promise<Asset[]> {
  const existing = (await listAssets(ownerId, { brandId: brand.id })).filter(asset => asset.kind === "image" || asset.kind === "photo" || asset.id === logoAssetId);
  const knownUrls = new Set(existing.flatMap(asset => (asset.meta.url ? [asset.meta.url] : [])));
  const known = new Set<string>();
  const seen: { hash: bigint; aspect: number }[] = [];
  for (const asset of existing) {
    const stored = await readAssetBytes(ownerId, asset.id).catch(() => null);
    if (!stored) continue;
    known.add(sha(stored.bytes));
    // Only earlier site pictures: a site picture that resembles an upload or the logo is still the site's own.
    if (asset.kind === "image" && asset.meta.source === "site" && asset.meta.width && asset.meta.height) {
      const hash = await differenceHash(stored.bytes).catch(() => null);
      if (hash !== null) seen.push({ hash, aspect: asset.meta.width / asset.meta.height });
    }
  }
  let room = MAX_SITE_IMAGES - existing.filter(asset => asset.kind === "image" && asset.meta.source === "site" && !asset.meta.cutout).length;
  // Graphics go first: there are few, and they must not lose their place to the fifteenth photo.
  const ordered = [...candidates.filter(candidate => candidate.graphic).slice(0, MAX_SITE_GRAPHICS), ...candidates.filter(candidate => !candidate.graphic)];
  const started = Date.now();
  const stored: Asset[] = [];
  const fetcher = new SafeFetcher();
  try {
    for (const candidate of ordered) {
      if (room <= 0 || Date.now() - started > SITE_IMAGE_BUDGET_MS) break;
      if (candidate.srcs.some(src => knownUrls.has(src))) continue;
      for (const src of candidate.srcs) {
        let url: URL;
        try { url = new URL(src); } catch { continue; }
        const inline = url.protocol === "data:";
        if (url.protocol !== "https:" && !(inline && candidate.graphic)) continue;
        const bytes = await fetchImage(fetcher, src, SITE_IMAGE_BYTES);
        if (!bytes || bytes.length < (candidate.graphic ? MIN_SITE_GRAPHIC_BYTES : MIN_SITE_IMAGE_BYTES)) continue;
        const prepared = await prepareImage(bytes, "site").catch(() => null);
        const [short, long] = candidate.graphic ? [60, 90] : [250, 400];
        if (!prepared || Math.min(prepared.width, prepared.height) < short || Math.max(prepared.width, prepared.height) < long) break;
        if (candidate.graphic && await drawsNothing(prepared.bytes)) break;
        const hash = sha(prepared.bytes);
        const looks = { hash: await differenceHash(prepared.bytes), aspect: prepared.width / prepared.height };
        const repeated = seen.some(other => hashDistance(other.hash, looks.hash) <= NEAR_DUPLICATE_BITS && Math.abs(other.aspect - looks.aspect) <= NEAR_DUPLICATE_ASPECT * looks.aspect);
        if (known.has(hash) || repeated) break;
        known.add(hash);
        seen.push(looks);
        if (!inline) knownUrls.add(url.href);
        const context = cleanLabel(candidate.label);
        await heartbeat();
        stored.push(await createAsset(ownerId, { brandId: brand.id, kind: "image", contentType: prepared.contentType, bytes: prepared.bytes, meta: {
          width: prepared.width, height: prepared.height, label: context || fallbackLabel(brand.name, home), labelBy: "site", ...(context ? { context } : {}), source: "site", ...(inline || url.href.length > 2000 ? {} : { url: url.href }),
          ...(!candidate.graphic && looksLikeBanner(src, context) ? { hidden: true, hiddenBy: "model" as const, hiddenReason: "It looks like a banner for an offer or a season." } : {}),
        } }));
        room -= 1;
        break;
      }
    }
  } finally {
    fetcher.close();
  }
  return stored;
}

/**
 * The sentence shown as "how the brand sounds": copied from the sources, and a full sentence rather than a heading,
 * meaning at least five words, a lower-case word after the first, and sentence-final punctuation.
 */
export function voiceSample(sample: string, sources: string[]): string | null {
  const text = sample.replace(/\s+/gu, " ").trim().replace(/^["“„«]|["”“»]$/gu, "").trim();
  const words = text.match(/\p{L}+/gu) ?? [];
  if (words.length < 5 || !/[.!?…]$/u.test(text) || !words.slice(1).some(word => /^\p{Ll}/u.test(word))) return null;
  return phrasesFoundIn([text], sources).length ? text.slice(0, 300) : null;
}

/** A phrase that sits inside a sentence of the interface: no fact ids, no closing full stop. */
const clause = (text: string) => text.replace(/\s*[([]F\d+(?:\s*[,;]\s*F\d+)*[)\]]/gu, "").trim().replace(/\.$/u, "");

export function finishBrief(output: BriefOutput, input: { examples: Brand["examples"]; facts: BrandFact[]; pages: { text: string }[] }): BrandBrief {
  const sources = input.examples.length
    ? input.examples.map(example => example.text)
    : [...input.facts.map(fact => fact.quote), ...input.pages.map(page => page.text)];
  const short = { is: clause(output.short.is), audience: clause(output.short.audience), voice: clause(output.short.voice) };
  return {
    audience: output.audience.trim(),
    positioning: output.positioning.map(item => item.trim()).filter(Boolean),
    voice: output.voice.trim().slice(0, 600),
    phrases: phrasesFoundIn(output.phrases.map(item => item.trim()), sources),
    ...(voiceSample(output.sample, sources) ? { sample: voiceSample(output.sample, sources)! } : {}),
    avoid: output.avoid.map(item => item.trim()).filter(Boolean),
    constraints: output.constraints.map(item => item.trim()).filter(Boolean),
    opinions: output.opinions.map(item => item.trim()).filter(Boolean),
    voiceBasis: input.examples.length ? "examples" : input.facts.some(fact => fact.source !== "user") ? "site" : "none",
    ...(short.is && short.audience && short.voice ? { short } : {}),
    topics: output.topics.map(clause).filter(topic => topic && topic.length <= 120),
  };
}

function shortfall(brand: Brand, reading: SiteReading | null, siteError: AppError | null, kept: number) {
  if (!brand.website && kept > 0) return new AppError("nothing_to_analyze", `Kely needs at least ${MIN_FACTS} facts to write from and has ${kept}. Add a sentence or two: what you sell, to whom, and a concrete detail.`, 422);
  if (!brand.website) return new AppError("nothing_to_analyze", "Kely needs something to read. Give your website, or describe the business in a few sentences.", 422);
  if (siteError) return new AppError(siteError.code, `${siteError.message} You can also describe the business in a few sentences, and Kely will write from that.`, 422);
  const host = (() => { try { return new URL(reading?.home ?? brand.website).hostname; } catch { return "your site"; } })();
  return new AppError("site_too_thin", `Kely found too little on ${host} to write from (${kept} checked fact${kept === 1 ? "" : "s"}). Describe the business in a few sentences: what you sell, to whom, and a concrete detail or two.`, 422);
}

/**
 * The analysis step. Facts come only from quotes found in the fetched pages or from the owner; a short or unreadable
 * site ends in a failed state that asks for material, with whatever was found (kit, a few facts) kept for review.
 */
export async function runAnalysis(ownerId: string, brandId: string, options: { readSite?: typeof readSite; runId?: string; keepOnShortfall?: boolean } = {}): Promise<void> {
  let brand = await requireBrand(ownerId, brandId);
  const userFacts = brand.facts.filter(fact => fact.source === "user");
  let reading: SiteReading | null = null;
  let siteError: AppError | null = null;
  if (brand.website) {
    try { reading = await (options.readSite ?? readSite)(brand.website, brand.name); }
    catch (error) {
      if (!(error instanceof AppError) || error.code === "site_busy") throw error;
      siteError = error;
    }
    await heartbeat();
  }

  // Settled before any prompt is written, because facts, brief and image descriptions are all in the brand's language.
  // Kept in memory until the analysis succeeds: a reading too thin to analyse (a bot check, say) must not rename the brand.
  const ownerNotes = siteNotesForOwner(reading?.notes ?? []);
  const note = (text: string) => { reading?.notes.push(text); ownerNotes.push(text); };

  const original = brand;
  const owners = identityOrigin(original);
  const { note: aboutLanguage, ...identity } = await resolveIdentity(ownerId, original, reading);
  brand = { ...brand, ...identity };
  if (aboutLanguage) note(aboutLanguage);

  reportStage("pictures", { pages: reading?.pages.length ?? 0 });
  // A full store must not cost the owner the whole reading: it finishes without pictures from the site.
  let storageFull: AppError | null = null;
  const logo = await chooseLogo(ownerId, brandId, reading?.logos ?? []).catch(error => {
    if (!isStorageFull(error)) throw error;
    storageFull = error;
    note(`Kely kept no new logo or pictures from the site. ${error.message}`);
    const kept = original.kit?.logo.assetId;
    return kept ? { assetId: kept, lightOnly: original.kit!.logo.lightOnly, origin: original.kit!.origin?.logo === "upload" ? "upload" as const : "site" as const } : null;
  });
  const siteKit = keepOwnerEdits(buildKit({ name: brand.name, website: reading?.home ?? brand.website, language: brand.language, probe: reading?.probe ?? null, logo }), brand.kit);
  const kit = await refreshPostStyle(ownerId, brandId, siteKit, brand.kit).catch(error => {
    if (error instanceof StaleRun) throw error;
    logFailure("reading the published posts", { step: "analyze", brandId }, error);
    note("Kely could not read your published posts this time; the look comes from the site.");
    return siteKit;
  }).then(read => (storageFull ? read : useSiteFonts(ownerId, brandId, read, brand.language, (reading?.pages ?? []).map(page => page.text).join("\n")).catch(error => {
    if (error instanceof StaleRun) throw error;
    logFailure("fetching the site's fonts", { step: "analyze", brandId }, error);
    return read;
  })));
  const siteImages = reading?.images.length && !storageFull
    ? await collectSiteImages(ownerId, brand, reading.home, reading.images, logo?.assetId ?? null).catch(error => {
      if (error instanceof StaleRun) throw error;
      if (isStorageFull(error)) {
        note(`Kely could not keep all the pictures from the site. ${error.message}`);
        return [];
      }
      logFailure("collecting site images", { step: "analyze", brandId }, error);
      note("Kely could not collect the pictures from your site.");
      return [];
    })
    : [];
  // The rest is mostly waiting for models, so what does not need another's answer runs side by side.
  const pages = reading?.pages ?? [];
  const prompted = promptPages(pages);
  const look = async () => {
    if (!reading?.screenshot || storageFull) return null;
    return readIdentity(ownerId, { id: brandId, name: brand.name, website: brand.website }, reading.screenshot).catch(error => {
      if (error instanceof StaleRun) throw error;
      logFailure("reading the brand's look", { step: "analyze", brandId }, error);
      note(LOOK_NOT_STUDIED);
      return null;
    });
  };
  const [described, siteReading] = await together([
    describeSiteImages(ownerId, brand, await listAssets(ownerId, { brandId })).catch(error => {
      if (error instanceof StaleRun) throw error;
      logFailure("describing site images", { step: "analyze", brandId }, error);
      note("Kely could not look at the site images; their labels come from the page text.");
      return 0;
    }),
    (async () => {
      reportStage("facts");
      let canned = false;
      let proposed = 0;
      let address: BrandStyle["address"];
      let siteFacts: CandidateFact[] = [];
      if (prompted.reduce((sum, page) => sum + page.text.length, 0) >= MIN_TEXT_FOR_MODEL) {
        const result = await callModel({
          step: "brand_facts",
          ...STUDIO_MODELS.facts,
          messages: factsMessages({ name: brand.name, language: brand.language, home: reading!.home, pages: prompted }),
          schema: factsOutputSchema,
          ownerId, brandId,
          canned: () => cannedFacts(prompted),
        });
        canned = result.canned;
        if (result.output.address !== "unclear") address = result.output.address;
        const urls = new Map(prompted.map(page => [page.id, page.url]));
        const candidates = result.output.facts.map(fact => ({ claim: fact.claim, url: urls.get(fact.page) ?? "", quote: fact.quote }));
        proposed = candidates.length;
        siteFacts = verifyFacts(candidates, pages).kept.slice(0, MAX_SITE_FACTS);
      }
      if (!reading || !siteFacts.length) return { canned, proposed, address, siteFacts, publicFacts: [], dated: 0, identity: undefined };

      reportStage("web", { facts: siteFacts.length });
      const { home } = reading;
      const [publicFacts, dated, identity] = await together([
        webFacts(ownerId, { ...brand, website: home }, pages[0]?.text ?? "", siteFacts).catch((error): CandidateFact[] => {
          if (error instanceof StaleRun || isBudgetStop(error)) throw error;
          logFailure("looking the business up", { step: "analyze", brandId }, error);
          note("Kely could not look your business up on the internet this time; what it knows comes from your site.");
          return [];
        }),
        notePages({ ownerId, brand }, pages).catch(error => {
          if (error instanceof StaleRun || isBudgetStop(error)) throw error;
          logFailure("noting prices and offers", { step: "analyze", brandId }, error);
          return 0;
        }),
        siteFacts.length + userFacts.length >= MIN_FACTS ? look() : undefined,
      ]);
      return { canned, proposed, address, siteFacts, publicFacts, dated, identity };
    })(),
  ]);
  const { proposed, siteFacts, publicFacts, dated } = siteReading;
  let { canned } = siteReading;
  // How the site speaks to its readers, until the owner chooses.
  if (siteReading.address && addressWords(brand.language) && !kit.style?.address) kit.style = { ...DEFAULT_BRAND_STYLE, ...kit.style, address: siteReading.address };

  const facts = numberFacts([...siteFacts, ...publicFacts], userFacts);
  const summary = { canned, siteImages: siteImages.length, imagesDescribed: described, imageCandidates: reading?.images.length ?? 0, pages: pages.length, rendered: pages.filter(page => page.via === "rendered").length, proposed, verified: siteFacts.length, webFacts: publicFacts.length, dated, userFacts: userFacts.length, notes: reading?.notes ?? [], ownerNotes };
  if (facts.length < MIN_FACTS) {
    // A brand an earlier reading finished keeps what it had when a re-read finds too little.
    if (!options.keepOnShortfall) {
      const unchanged = { ...kit, logo: { ...kit.logo, wordmark: original.kit?.logo.wordmark ?? original.name.slice(0, 60) }, origin: { ...kit.origin!, ...owners } };
      await updateBrand(ownerId, brandId, { facts, kit: unchanged, canned }, ["analyzing"], options.runId);
    }
    await appendEvent(ownerId, { brandId, type: "brand_analysis_short", payload: { ...summary, code: siteError?.code ?? "site_too_thin" } });
    throw shortfall(brand, reading, siteError, brand.website ? siteFacts.length : facts.length);
  }

  // Only a reading that passed the check above: a bot check must not become the look every later design follows.
  if (reading?.screenshot && !storageFull) {
    const identity = siteReading.identity === undefined ? await look() : siteReading.identity;
    if (identity) kit.identity = identity;
    try {
      await storeSitePage(ownerId, brandId, reading.screenshot);
    } catch (error) {
      if (error instanceof StaleRun) throw error;
      if (!isStorageFull(error)) logFailure("keeping the home page's picture", { step: "analyze", brandId }, error);
    }
  }

  reportStage("brief", { facts: facts.length });
  const briefResult = await callModel({
    step: "brand_brief",
    ...STUDIO_MODELS.brief,
    messages: briefMessages({ name: brand.name, language: brand.language, facts, examples: brand.examples }),
    schema: briefOutputSchema,
    ownerId, brandId,
    canned: () => cannedBrief(brand.name, brand.examples),
  });
  canned ||= briefResult.canned;
  const brief = finishBrief(briefResult.output, { examples: brand.examples, facts, pages });
  await updateBrand(ownerId, brandId, { name: brand.name, language: brand.language, facts, brief, kit: { ...kit, origin: { ...kit.origin!, ...owners } }, canned, status: "ready", error: null, progress: null }, ["analyzing"], options.runId);
  await appendEvent(ownerId, { brandId, type: "brand_analyzed", payload: { ...summary, canned, logo: kit.origin?.logo ?? "none" } });
}
