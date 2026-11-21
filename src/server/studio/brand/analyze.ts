import { createHash } from "node:crypto";
import { AppError } from "../../errors";
import { USER_FACT_URL, type Asset, type Brand, type BrandBrief, type BrandFact, type BrandKit, type BrandStyle } from "../../../shared/studio";
import { callModel, STUDIO_MODELS } from "../openai";
import { heartbeat, logFailure, reportStage } from "../background";
import { appendEvent, createAsset, listAssets, readAssetBytes, requireBrand, StaleRun, updateBrand } from "../store";
import { cannedBrief, cannedFacts } from "./canned";
import { cleanLabel, prepareImage } from "../media/images";
import { refreshPostStyle } from "./post-style";
import { describeSiteImages } from "./vision";
import { buildKit } from "./kit";
import { SafeFetcher } from "./net";
import { briefMessages, briefOutputSchema, factsMessages, factsOutputSchema, promptPages, type BriefOutput } from "./prompts";
import { phrasesFoundIn, verifyFacts, type CandidateFact } from "./quotes";
import { fetchImage, readSite, type ImageCandidate, type LogoCandidate, type SiteReading } from "./site";

const MAX_SITE_FACTS = 12;
const MIN_FACTS = 3;
const MIN_TEXT_FOR_MODEL = 300;
const MAX_SITE_IMAGES = 6;
const SITE_IMAGE_BYTES = 6 * 1024 * 1024;
const MIN_SITE_IMAGE_BYTES = 10 * 1024;
const SITE_IMAGE_BUDGET_MS = 30_000;

export function numberFacts(site: CandidateFact[], user: BrandFact[]): BrandFact[] {
  return [
    ...site.map(fact => ({ ...fact, source: "site" as const })),
    ...user.map(fact => ({ claim: fact.claim, url: fact.url, quote: fact.quote, source: "user" as const })),
  ].slice(0, 60).map((fact, index) => ({ id: `F${index + 1}`, ...fact }));
}

export function userFact(claim: string, website: string): Omit<BrandFact, "id"> {
  const text = claim.trim().slice(0, 400);
  return { claim: text, quote: text, url: website || USER_FACT_URL, source: "user" };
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
    ...(previous.style ? { style: previous.style } : {}),
    colors: previous.origin.colors === "user" ? previous.colors : next.colors,
    fonts: previous.origin.fonts === "user" ? previous.fonts : next.fonts,
    look: previous.origin.colors === "user" ? previous.look : next.look,
    handle: previous.handle || next.handle,
    origin: {
      ...next.origin!,
      colors: previous.origin.colors === "user" ? "user" : next.origin!.colors,
      fonts: previous.origin.fonts === "user" ? "user" : next.origin!.fonts,
    },
  };
}

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function fallbackLabel(brandName: string, home: string) {
  try { return `${brandName}: image from ${new URL(home).hostname.replace(/^www\./u, "")}`; } catch { return `${brandName}: image from the website`; }
}

/**
 * Stores up to six large pictures from the home page as brand images. Every file goes through the SafeFetcher and is
 * re-encoded like an upload; small files, duplicates and anything that is not a raster photo are skipped. Images kept
 * from an earlier analysis (hidden or not) are not fetched again.
 */
export async function collectSiteImages(ownerId: string, brand: Pick<Brand, "id" | "name">, home: string, candidates: ImageCandidate[], logoAssetId: string | null): Promise<Asset[]> {
  const existing = (await listAssets(ownerId, { brandId: brand.id })).filter(asset => asset.kind === "image" || asset.kind === "photo" || asset.id === logoAssetId);
  const knownUrls = new Set(existing.flatMap(asset => (asset.meta.url ? [asset.meta.url] : [])));
  const known = new Set<string>();
  for (const asset of existing) {
    const stored = await readAssetBytes(ownerId, asset.id).catch(() => null);
    if (stored) known.add(sha(stored.bytes));
  }
  let room = MAX_SITE_IMAGES - existing.filter(asset => asset.kind === "image" && asset.meta.source === "site").length;
  const started = Date.now();
  const stored: Asset[] = [];
  const fetcher = new SafeFetcher();
  try {
    for (const candidate of candidates) {
      if (room <= 0 || Date.now() - started > SITE_IMAGE_BUDGET_MS) break;
      if (candidate.srcs.some(src => knownUrls.has(src))) continue;
      for (const src of candidate.srcs) {
        let url: URL;
        try { url = new URL(src); } catch { continue; }
        if (url.protocol !== "https:") continue;
        const bytes = await fetchImage(fetcher, url.href, SITE_IMAGE_BYTES);
        if (!bytes || bytes.length < MIN_SITE_IMAGE_BYTES) continue;
        const prepared = await prepareImage(bytes, "photo").catch(() => null);
        if (!prepared || Math.min(prepared.width, prepared.height) < 250 || Math.max(prepared.width, prepared.height) < 400) break;
        const hash = sha(prepared.bytes);
        if (known.has(hash)) break;
        known.add(hash);
        knownUrls.add(url.href);
        const context = cleanLabel(candidate.label);
        await heartbeat();
        stored.push(await createAsset(ownerId, { brandId: brand.id, kind: "image", contentType: prepared.contentType, bytes: prepared.bytes, meta: {
          width: prepared.width, height: prepared.height, label: context || fallbackLabel(brand.name, home), labelBy: "site", ...(context ? { context } : {}), source: "site", url: url.href.slice(0, 2000),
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

export function finishBrief(output: BriefOutput, input: { examples: Brand["examples"]; facts: BrandFact[]; pages: { text: string }[] }): BrandBrief {
  const sources = input.examples.length
    ? input.examples.map(example => example.text)
    : [...input.facts.map(fact => fact.quote), ...input.pages.map(page => page.text)];
  return {
    audience: output.audience.trim(),
    positioning: output.positioning.map(item => item.trim()).filter(Boolean),
    voice: output.voice.trim().slice(0, 600),
    phrases: phrasesFoundIn(output.phrases.map(item => item.trim()), sources),
    avoid: output.avoid.map(item => item.trim()).filter(Boolean),
    constraints: output.constraints.map(item => item.trim()).filter(Boolean),
    opinions: output.opinions.map(item => item.trim()).filter(Boolean),
    voiceBasis: input.examples.length ? "examples" : input.facts.some(fact => fact.source !== "user") ? "site" : "none",
  };
}

function shortfall(brand: Brand, reading: SiteReading | null, siteError: AppError | null, kept: number) {
  if (!brand.website) return new AppError("nothing_to_analyze", "Kely needs something to read. Add your website, or add a few facts about the business below, then analyse again.", 422);
  if (siteError) return new AppError(siteError.code, `${siteError.message} You can also add a few facts about the business below and analyse again; Kely will write from those.`, 422);
  const host = (() => { try { return new URL(reading?.home ?? brand.website).hostname; } catch { return "your site"; } })();
  return new AppError("site_too_thin", `Kely found too little on ${host} to write from (${kept} checked fact${kept === 1 ? "" : "s"}). Add a few facts below: what you sell, to whom, and one concrete detail each. Then analyse again.`, 422);
}

/**
 * The analysis step. Facts come only from quotes found in the fetched pages or from the owner; a short or unreadable
 * site ends in a failed state that asks for material, with whatever was found (kit, a few facts) kept for review.
 */
export async function runAnalysis(ownerId: string, brandId: string, options: { readSite?: typeof readSite; runId?: string; keepOnShortfall?: boolean } = {}): Promise<void> {
  const brand = await requireBrand(ownerId, brandId);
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

  reportStage("pictures", { pages: reading?.pages.length ?? 0 });
  const logo = await chooseLogo(ownerId, brandId, reading?.logos ?? []);
  const siteKit = keepOwnerEdits(buildKit({ name: brand.name, website: reading?.home ?? brand.website, language: brand.language, probe: reading?.probe ?? null, logo }), brand.kit);
  const kit = await refreshPostStyle(ownerId, brandId, siteKit, brand.kit).catch(error => {
    if (error instanceof StaleRun) throw error;
    logFailure("reading the published posts", { step: "analyze", brandId }, error);
    reading?.notes.push("Kely could not read your published posts this time; the look comes from the site.");
    return siteKit;
  });
  const siteImages = reading?.images.length
    ? await collectSiteImages(ownerId, brand, reading.home, reading.images, logo?.assetId ?? null).catch(error => {
      if (error instanceof StaleRun) throw error;
      logFailure("collecting site images", { step: "analyze", brandId }, error);
      reading!.notes.push("Images from the site could not be collected.");
      return [];
    })
    : [];
  const described = await describeSiteImages(ownerId, brand, await listAssets(ownerId, { brandId })).catch(error => {
    if (error instanceof StaleRun) throw error;
    logFailure("describing site images", { step: "analyze", brandId }, error);
    reading?.notes.push("Kely could not look at the site images; their labels come from the page text.");
    return 0;
  });

  reportStage("facts");
  const pages = reading?.pages ?? [];
  const prompted = promptPages(pages);
  let canned = false;
  let proposed = 0;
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
    canned ||= result.canned;
    const urls = new Map(prompted.map(page => [page.id, page.url]));
    const candidates = result.output.facts.map(fact => ({ claim: fact.claim, url: urls.get(fact.page) ?? "", quote: fact.quote }));
    proposed = candidates.length;
    siteFacts = verifyFacts(candidates, pages).kept.slice(0, MAX_SITE_FACTS);
  }

  const facts = numberFacts(siteFacts, userFacts);
  const summary = { canned, siteImages: siteImages.length, imagesDescribed: described, imageCandidates: reading?.images.length ?? 0, pages: pages.length, rendered: pages.filter(page => page.via === "rendered").length, proposed, verified: siteFacts.length, userFacts: userFacts.length, notes: reading?.notes ?? [] };
  if (facts.length < MIN_FACTS) {
    // A confirmed brand keeps what it had when a re-read finds too little.
    if (!options.keepOnShortfall) await updateBrand(ownerId, brandId, { facts, kit, canned }, ["analyzing"], options.runId);
    await appendEvent(ownerId, { brandId, type: "brand_analysis_short", payload: { ...summary, code: siteError?.code ?? "site_too_thin" } });
    throw shortfall(brand, reading, siteError, siteFacts.length);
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
  await updateBrand(ownerId, brandId, { facts, brief, kit, canned, status: "review", progress: null }, ["analyzing"], options.runId);
  await appendEvent(ownerId, { brandId, type: "brand_analyzed", payload: { ...summary, canned, logo: kit.origin?.logo ?? "none" } });
}
