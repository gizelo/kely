import { z } from "zod";
import { PHOTO_ONLY_IDEA, type Asset, type Brand, type ListedPost, type PageSource, type Post } from "../../../shared/studio";
import type { StudioUser } from "../background";
import { listMessages, listSources, type StoredMessage } from "../conversation-store";
import { notedEarlier, type Talk } from "../post/material";
import { appendEvent, latestPostEvent, listAssets, listPosts, requireBrand, requirePost } from "../store";

/** Values of the options Kely itself offers; pressing one needs no reading. */
export const OFFERS = { useNew: "use_new", updatePicture: "update_picture", updateCaption: "update_caption", leave: "leave_it" } as const;
const STEERS: readonly string[] = ["make", "retry", ...Object.values(OFFERS)];

const briefingSchema = z.object({
  title: z.string(),
  /** The exact product, person or place a real photo is needed of; empty when the post is about none. */
  subject: z.string(),
  points: z.array(z.object({ text: z.string(), url: z.string().nullable() })),
  assetIds: z.array(z.string()),
  /** The finished post this one is made from for another network. */
  twin: z.string().optional(),
  /** What changed on the pages and the owner has accepted; it is not asked about again. */
  accepted: z.array(z.string()).optional(),
});
/** What a post is made from, as last agreed with the owner. */
export type Briefing = z.infer<typeof briefingSchema>;

export const storeBriefing = (ownerId: string, postId: string, briefing: Briefing, client?: Parameters<typeof appendEvent>[2]) => appendEvent(ownerId, { postId, type: "post_briefed", payload: briefingSchema.parse(briefing) }, client);

export async function briefingOf(ownerId: string, postId: string): Promise<(Briefing & { at: string }) | null> {
  const event = await latestPostEvent(ownerId, postId, "post_briefed");
  return event ? { ...briefingSchema.parse(event.payload), at: event.createdAt } : null;
}

/** The content with today's prices, dates and terms, kept until the owner agrees to it. */
export const proposeBriefing = (ownerId: string, postId: string, briefing: Briefing, client?: Parameters<typeof appendEvent>[2]) => appendEvent(ownerId, { postId, type: "post_briefing_proposed", payload: briefing }, client);

export async function acceptProposal(ownerId: string, postId: string) {
  const event = await latestPostEvent(ownerId, postId, "post_briefing_proposed");
  if (event) await storeBriefing(ownerId, postId, briefingSchema.parse(event.payload));
}

export type State = {
  user: StudioUser; post: Post; brand: Brand; messages: StoredMessage[]; sources: PageSource[]; /** Pages read for the business itself, not for this post. */ site: PageSource[]; briefing: (Briefing & { at: string }) | null;
  /** Pictures the post can use or that were sent about it: the owner's first, then those found for it. */
  photos: Asset[];
  recent: ListedPost[];
};

export const isFound = (asset: Asset) => asset.kind === "image" && Boolean(asset.meta.subject);
/** A found photo that is only likely to show its subject, until the owner has said yes to it. */
export const isUnconfirmed = (asset: Asset, messages: StoredMessage[]) => Boolean(asset.meta.unconfirmed) && !messages.some(({ card }) => card?.kind === "consent" && card.chosen === "yes" && card.assetIds.includes(asset.id));

export async function readState(user: StudioUser, postId: string): Promise<State> {
  const post = await requirePost(user.id, postId);
  const [brand, messages, sources, site, briefing, assets, posts] = await Promise.all([
    requireBrand(user.id, post.brandId), listMessages(user.id, postId), listSources(user.id, { postId }), listSources(user.id, { brandId: post.brandId, ofBrand: true }), briefingOf(user.id, postId), listAssets(user.id, { postId }), listPosts(user.id, post.brandId),
  ]);
  const shown = assets.filter(asset => !asset.meta.hidden && !asset.meta.from);
  return {
    user, post, brand, messages, sources, site: site.filter(source => !sources.some(({ url }) => url === source.url)), briefing, photos: [...shown.filter(asset => asset.kind === "photo"), ...shown.filter(isFound)],
    recent: posts.filter(other => other.id !== postId && other.finalText).slice(0, 8),
  };
}

export const isOwn = (message: StoredMessage) => message.author === "owner";
export const openMessages = (state: Pick<State, "messages">) => state.messages.filter(message => isOwn(message) && !message.handled);
/** What the interface sends for a button that has no card; it says nothing about the post. */
export const onlyStarts = (text: string) => /^(?:try again|make the post)$/iu.test(text.trim());
/** What the owner has said about the post, buttons that only start work left out. */
export const ownerWords = (state: Pick<State, "messages" | "post">) => [state.post.idea, ...state.messages.filter(isOwn).map(message => message.text)].filter(text => text && text !== PHOTO_ONLY_IDEA && !onlyStarts(text));

/** The language Kely last answered in; English until the owner has written something. */
export const languageOf = (messages: StoredMessage[]) => messages.findLast(message => message.author === "kely" && message.context.language)?.context.language ?? "en";

/** What the owner said, as material: their words with the question they answer, and what they decided on a card. */
export function saidIn(messages: StoredMessage[], idea: string): Talk["said"] {
  return messages.flatMap((message, index) => {
    if (!isOwn(message) || !message.text || message.text === idea || onlyStarts(message.text)) return [];
    const press = message.context.press;
    const card = press && messages.find(item => item.id === press.messageId)?.card;
    if (card?.kind === "conflict" && card.chosen) return [{ text: `${card.about}: use "${card.chosen === "owner" ? card.owner : card.page}".`, asked: null }];
    if (press?.value === OFFERS.useNew) return [{ text: "Where my earlier words or the agreed points give another price, date or term than the pages say now, the pages are right.", asked: null }];
    if (press && (card?.kind !== "options" || STEERS.includes(press.value))) return [];
    const before = messages[index - 1];
    return [{ text: message.text, asked: before?.context.asked ? before.text : null }];
  });
}

export async function talkOf({ user, post, messages, sources, site, briefing }: Pick<State, "user" | "post" | "messages" | "sources" | "site" | "briefing">): Promise<Talk> {
  const said = saidIn(messages, post.idea);
  const today = new Date().toISOString().slice(0, 10);
  const talk: Talk = { today, said, brief: briefing && briefing.points.length ? { title: briefing.title, points: briefing.points } : null, pages: sources, earlier: notedEarlier(site, today) };
  if (!briefing?.twin) return talk;
  const twin = await requirePost(user.id, briefing.twin);
  const earlier = await talkOf({ user, post: twin, messages: await listMessages(user.id, twin.id), sources: [], site: [], briefing: await briefingOf(user.id, twin.id) });
  return { ...talk, said: [...earlier.said, ...said], ...(twin.finalText ? { twin: { platform: twin.platform, text: twin.finalText } } : {}) };
}
