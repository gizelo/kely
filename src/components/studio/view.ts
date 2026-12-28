import {
  NEEDS_PATTERN, PHOTO_ONLY_IDEA, POST_IN_PROGRESS,
  type Asset, type Brand, type BrandView, type ListedPost, type MessageCard, type PageSource, type Post, type PostMessage, type PostStatus, type PostView, type SlideCheck,
} from "../../shared/studio";

export type AssetVM = Pick<Asset, "id" | "kind" | "url" | "meta">;
type PostAssetVM = AssetVM & Pick<Asset, "createdAt">;
/**
 * What the screens use from a post. Pages map the server view into this shape before it reaches the browser, so the
 * pipeline's internals (angle checks, critique reasons, rejected angles) are not part of the interface's contract.
 */
export type PostVM = Pick<PostView, "id" | "brandId" | "platform" | "versionOf" | "title" | "progress" | "idea" | "status" | "questions" | "answers" | "finalText" | "error" | "canned" | "createdAt" | "updatedAt"
  | "slides" | "changes" | "canUndo" | "trial" | "messages" | "thinking" | "sources" | "versions"> & {
  /** The text an unfinished older post stopped at, and when its first text was written. */
  draft: { text: string; createdAt: string } | null;
  assets: PostAssetVM[];
};
export type PostRowVM = Pick<Post, "id" | "idea" | "title" | "platform" | "status" | "createdAt" | "updatedAt"> & { cover: string | null };
export type BrandVM = Omit<BrandView, "examples"> & { exampleCount: number; voiceSample: string | null };

export function toPostVM(post: PostView): PostVM {
  const [first] = post.variants;
  return {
    id: post.id, brandId: post.brandId, platform: post.platform, versionOf: post.versionOf, title: post.title, progress: post.progress, idea: post.idea, status: post.status,
    questions: post.questions, answers: post.answers, finalText: post.finalText, error: post.error, canned: post.canned, createdAt: post.createdAt, updatedAt: post.updatedAt,
    slides: post.slides, changes: post.changes, canUndo: post.canUndo, trial: post.trial, messages: post.messages, thinking: post.thinking, sources: post.sources, versions: post.versions,
    draft: first ? { text: first.text, createdAt: first.createdAt } : null,
    assets: post.assets.map(asset => ({ id: asset.id, kind: asset.kind, url: asset.url, meta: asset.meta, createdAt: asset.createdAt })),
  };
}

export const assetUrl = (assetId: string) => `/api/studio/assets/${assetId}`;

export const toPostRowVM = (post: ListedPost): PostRowVM => ({
  id: post.id, idea: post.idea, title: post.title, platform: post.platform, status: post.status,
  createdAt: post.createdAt, updatedAt: post.updatedAt, cover: post.slides?.assetIds[0] ? assetUrl(post.slides.assetIds[0]) : null,
});

export type BrandRef = { id: string; name: string; logoUrl: string | null };
/** The day in the viewer's words and time zone. */
export function dayOf(at: string, now = new Date()): string {
  const day = new Date(at);
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const ago = Math.round((midnight(now) - midnight(day)) / 86_400_000);
  return ago === 0 ? "today" : ago === 1 ? "yesterday" : day.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(day.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}
/** "2026-12-31" → "31 Dec 2026": a calendar day, the same in every time zone. */
export const calendarDay = (isoDay: string) => new Date(`${isoDay}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const brandRef = (brand: Pick<Brand, "id" | "name" | "kit">): BrandRef => ({ id: brand.id, name: brand.name, logoUrl: brand.kit?.logo.assetId ? assetUrl(brand.kit.logo.assetId) : null });


export function toBrandVM(brand: BrandView): BrandVM {
  const { examples, ...rest } = brand;
  const sample = examples.find(example => example.text.trim())?.text.trim() ?? null;
  return { ...rest, exampleCount: examples.length, voiceSample: sample ? firstSentences(sample, 220) : null };
}

// ---------- Text ----------

export function firstSentences(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > max * 0.4 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : max).trim()}…`;
}

/** The title Kely wrote with the questions, or the idea's first clause before that. */
export const titleOf = (post: Pick<Post, "title" | "idea">) => post.title || postTitle(post.idea);

export function postTitle(idea: string): string {
  const first = idea.replace(/\s+/gu, " ").trim().split(/(?<=[.!?])\s|:\s|\s[—–]\s/u)[0] ?? idea;
  return first.length <= 64 ? first.replace(/[.:]$/u, "") : `${first.slice(0, first.lastIndexOf(" ", 62) > 20 ? first.lastIndexOf(" ", 62) : 62)}…`;
}

/** Older drafts mark a detail only the owner knows with [NEEDS: …]; a reader sees a gap. */
export const withoutGaps = (text: string) => text.replace(NEEDS_PATTERN, "…");

// ---------- The conversation ----------

export type ThreadEntry = { key: string; author: PostMessage["author"]; text: string; assetIds: string[]; card: MessageCard | null; undone?: boolean };

/** What was said before posts had messages: the idea, the answered questions and the changes made since. */
function earlierThread(post: PostVM): ThreadEntry[] {
  const { idea, messages, changes } = post;
  const [first] = messages;
  if (post.versionOf || idea === PHOTO_ONLY_IDEA || (first?.author === "owner" && first.text === idea)) return [];
  const claimed = new Set([...messages.flatMap(message => message.assetIds), ...changes.flatMap(change => change.assetIds ?? [])]);
  const photos = post.assets.filter(asset => asset.kind === "photo" && !asset.meta.hidden && !asset.meta.from && !claimed.has(asset.id) && (!post.draft || asset.createdAt < post.draft.createdAt));
  const sent = (questionId?: string) => photos.filter(asset => asset.meta.replyTo === questionId).map(asset => asset.id);
  const owner = (key: string, text: string, assetIds: string[] = []): ThreadEntry => ({ key, author: "owner", text, assetIds, card: null });
  const kely = (key: string, text: string, undone?: boolean): ThreadEntry => ({ key, author: "kely", text, assetIds: [], card: null, undone });
  // Changes made in the conversation have a message of their own.
  const before = changes.slice(0, Math.max(0, changes.length - messages.filter(message => message.card?.kind === "change").length));
  return [
    owner("idea", idea, sent()),
    ...post.questions.flatMap(question => {
      const answer = post.answers.find(item => item.questionId === question.id && !item.skipped)?.answer.trim() ?? "";
      const assetIds = sent(question.id);
      return answer || assetIds.length ? [kely(`${question.id}-asked`, question.question), owner(question.id, answer && question.opening ? `${question.opening} ${answer}` : answer, assetIds)] : [];
    }),
    ...before.flatMap(({ request, result, assetIds, undone }, index) => [
      ...(request || assetIds?.length ? [owner(`change-${index}`, request, assetIds)] : []),
      kely(`result-${index}`, result, undone),
    ]),
  ];
}

export const threadOf = (post: PostVM): ThreadEntry[] => [
  ...earlierThread(post),
  ...post.messages.map(({ id, author, text, assetIds, card }) => ({ key: id, author, text, assetIds, card })),
];

const settled = (card: MessageCard) => "chosen" in card && card.chosen !== undefined;

/** Whether the card under this message still takes a press. A newer card of the same kind or the owner's own words can overtake it. */
export function isOpen(post: Pick<PostVM, "messages" | "status" | "canUndo">, messageId: string): boolean {
  const at = post.messages.findIndex(message => message.id === messageId);
  const card = post.messages[at]?.card;
  if (!card || settled(card)) return false;
  const later = post.messages.slice(at + 1);
  const overtaken = later.some(message => message.card?.kind === card.kind);
  switch (card.kind) {
    case "options": return !later.some(message => message.author === "owner");
    case "brief": return !overtaken && (post.status === "draft" || post.status === "questions_ready" || post.status === "failed");
    case "failed": return !overtaken && !later.some(message => message.card?.kind === "ready");
    case "change": return !card.undone && post.canUndo && post.status === "ready" && !later.some(message => message.card?.kind === "change" && !message.card.undone);
    case "ready": return false;
    default: return true;
  }
}

// ---------- Checks ----------

const PLAIN_CHECK: Partial<Record<SlideCheck["kind"], string>> = {
  limit: "Some words may not fit.", overflow: "Some words may not fit.", margin: "Something stands close to the edge.",
  contrast: "Some words may be hard to read.", font: "The font did not load.", image: "A photo did not load.",
};

/** The checks word some notes as orders to the painter; the owner only needs to know where to look. */
const plainNote = (message: string) => message.replace(/ is hard to read:.*$/su, " may be hard to read.").replace(/^a letter in (.+) is malformed$/su, "Check the letters in $1.").replace(/ stands too close to the edge$/u, " stands close to the edge.");

/** What to look at before publishing, in words for the owner: faults, and what could not be checked. */
export function thingsToCheck(checks: SlideCheck[][] = []) {
  const said = (wanted: (check: SlideCheck) => boolean) => [...new Set(checks.flatMap((found, index) => found.filter(wanted)
    .map(check => `${checks.length > 1 ? `Picture ${index + 1}: ` : ""}${PLAIN_CHECK[check.kind] ?? plainNote(check.message)}`)))];
  return { faults: said(check => check.severity === "error"), notes: said(check => check.severity === "warning" && (check.kind === "text" || check.kind === "product")) };
}

// ---------- Statuses ----------

export const isMaking = (post: Pick<Post, "status">) => POST_IN_PROGRESS.includes(post.status);

/** One word for a list. */
export const POST_STATUS_WORD: Record<PostStatus, string> = {
  draft: "Draft", questions_ready: "Draft", variants_ready: "Draft", text_final: "Draft", generating: "Writing", rendering: "Drawing", ready: "Ready", failed: "Stopped",
};

/** What Kely is doing right now while a post is being made or its picture changed. */
export function makingLine(post: Pick<PostVM, "status" | "progress" | "slides">): string {
  const { step, stage } = post.progress ?? {};
  if (post.status === "generating" && step !== "render") {
    return stage === "pictures" ? "Looking for the right photo" : stage === "write" ? "Writing the caption" : stage === "check" ? "Checking the details" : "Getting everything together";
  }
  if (stage === "render") return "Checking the picture";
  return post.slides?.assetIds.length ? "Changing the picture" : stage === "plan" ? "Planning the picture" : "Painting the picture";
}

// ---------- Sites ----------

/** What pages say that still holds on `today`, an ISO day. A page that did not open vouches for nothing. */
export const currentThings = (sources: PageSource[], today: string) => sources.filter(source => source.opened)
  .flatMap(source => source.things.filter(thing => thing.kind !== "detail" && (!thing.ends || thing.ends >= today)).map(thing => ({ ...thing, url: source.url, checkedAt: source.checkedAt })));
export type CurrentThingVM = ReturnType<typeof currentThings>[number];

/** "fieldnote.app/x" or "https://www.fieldnote.app" → "https://fieldnote.app/x"; null when it can't be an address. */
export function normaliseSite(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const withScheme = /^https?:\/\//iu.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (!/^https?:$/u.test(url.protocol) || !url.hostname.includes(".") || url.username || /\s/u.test(raw)) return null;
    return url.href.replace(/\/$/u, "");
  } catch {
    return null;
  }
}

export const siteHost = (site: string) => {
  try { return new URL(site).hostname.replace(/^www\./u, ""); } catch { return site; }
};

export { gapsIn, linesToFacts, MAX_FACTS, MIN_FACTS, sentenceLines } from "../../shared/studio";

/** The stored reason for a failed step, without the catch-all sentence that only repeats what the screen already says. */
export function errorDetail(error: { code: string; message: string } | null | undefined): string {
  return !error || error.code === "step_failed" ? "" : error.message;
}
