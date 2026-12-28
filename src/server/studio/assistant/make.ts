import { gapsIn, PLATFORMS, type Asset, type PageSource, type Post, type PostStatus, type StepError } from "../../../shared/studio";
import { transaction } from "../../db";
import { AppError } from "../../errors";
import { goOnToRender, newRunId, reportStage, runPostStepInBackground, startProgress, type StudioUser } from "../background";
import { findPictures, recheckPages } from "../brand/pages";
import { listMessages, listSources } from "../conversation-store";
import { writePost } from "../post/compose";
import { photoHints } from "../post/photos";
import { assertRoomForPost } from "../spend";
import { appendEvent, firstSlides, getVariant, listAssets, listVariants, replaceVariants, requireBrand, requirePost, updatePost } from "../store";
import { drawSlides, paintsSlides } from "../visual/draw";
import type { DrawNote } from "../visual/poster-run";
import { numbersIn } from "./numbers";
import { withCurrent } from "./rules";
import { slideWords } from "./slides";
import { briefingOf, isFound, isUnconfirmed, languageOf, OFFERS, ownerWords, proposeBriefing, readState, talkOf, type State } from "./state";
import { inLanguage, say, type Listener } from "./tell";

/** Runs `store`, the step's last write, so that a change kept for this moment is taken up right after it. */
export type HandOver = (store: () => Promise<unknown>) => Promise<void>;

const MAX_PHOTOS = 6;
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./u, "");
const listed = (items: string[]) => [...new Set(items)].join(", ");

export const DRAW_NOTES: Record<DrawNote, string> = {
  product_differs: "The picture differs a little from the real photo, so look closely before you publish.",
  product_unchecked: "I couldn't compare the picture with the real photo, so please look closely before you publish.",
  words_unchecked: "I couldn't check every word on the picture, so please read it once.",
  fell_back: "The painted picture did not work out this time, so I made a designed one instead.",
};

/** What the owner is told with a finished post: only what really happened. */
export function readyText(post: Pick<Post, "platform">, { sources, missing, notes }: { sources: PageSource[]; missing: string; notes: DrawNote[] }): string {
  const checked = sources.filter(source => source.opened && source.things.length);
  const shut = sources.filter(source => !source.opened);
  return [
    `Your ${PLATFORMS[post.platform]} post is ready.`,
    ...(checked.length ? [`I checked what it says against ${listed(checked.map(source => hostOf(source.url)))}.`] : []),
    ...(shut.length ? [`${listed(shut.map(source => source.url))} did not open, so I left out what only that page says.`] : []),
    ...(missing ? [`I found no real photo of ${missing}, so the picture does without one. Send me one and I'll use it.`] : []),
    ...notes.map(note => DRAW_NOTES[note]),
  ].join(" ");
}

/** The photos agreed on, else the ones found; without an agreement all the owner sent. A lightened copy stands in for its original. */
export function photosToUse(state: Pick<State, "photos" | "briefing" | "messages">, assets: Asset[]): Asset[] {
  const usable = state.photos.filter(photo => !photo.meta.use && !isUnconfirmed(photo, state.messages));
  const picked = usable.filter(photo => state.briefing?.assetIds.includes(photo.id));
  const own = state.briefing ? [] : usable.filter(photo => !isFound(photo));
  const chosen = picked.length ? picked : own.length ? own : usable.filter(isFound);
  return chosen.slice(0, MAX_PHOTOS).map(photo => assets.find(asset => asset.meta.from === photo.id && asset.meta.lightened) ?? photo);
}

/**
 * The words that were changed on the picture of the same post for another network. A line with a number that this
 * post's text does not have stays out: prices were checked again since.
 */
async function changedWording(user: StudioUser, twinId: string, caption: string): Promise<string | undefined> {
  const [twin, first] = await Promise.all([requirePost(user.id, twinId), firstSlides(user.id, twinId)]);
  if (!first) return undefined;
  const [before, now] = [first, twin.slides].map(slides => slideWords(slides).flat());
  const known = numbersIn(caption);
  const holds = (line: string) => [...numbersIn(line)].every(number => known.has(number));
  const changed = now.filter(line => !before.includes(line) && holds(line));
  if (!changed.length) return undefined;
  const gone = before.filter(line => !now.includes(line) && holds(line));
  return `Changed wording: ${changed.map(line => `"${line}"`).join(", ")}. After changes it stands on the ${PLATFORMS[twin.platform]} picture of this same post${gone.length ? ` in place of ${gone.map(line => `"${line}"`).join(", ")}` : ""}. Where this picture says the same thing, use this wording. The caption still decides every fact.`;
}

const FAILED = "Something went wrong and I didn't finish. Everything so far is saved; press Try again and I'll go on.";

async function tellFailed(to: Listener, error: StepError) {
  await say(to, await inLanguage(to, error.code === "step_failed" ? FAILED : error.message), { kind: "failed", code: error.code });
}

const today = () => new Date().toISOString().slice(0, 10);

/** The text a post already has and that can go straight to its pictures; one with open gaps has to be written again. */
async function currentText(ownerId: string, post: Post): Promise<{ variantId: string; text: string; writtenAt: string } | null> {
  if (post.status !== "variants_ready" && !post.finalText) return null;
  const variant = post.chosenVariantId ? await getVariant(ownerId, post.id, post.chosenVariantId) : post.status === "variants_ready" ? (await listVariants(ownerId, post.id))[0] : null;
  const text = post.finalText ?? variant?.text;
  return variant && text && !gapsIn(text).length ? { variantId: variant.id, text, writtenAt: variant.createdAt } : null;
}

const STARTABLE: PostStatus[] = ["draft", "questions_ready", "variants_ready", "text_final", "failed"];

/**
 * Makes the post in the background, in one run: pages checked again, photos found, text written and checked, pictures
 * drawn. A run that failed after the text was written goes on from there.
 */
export async function startMake(user: StudioUser, postId: string, handOver: HandOver): Promise<void> {
  const post = await requirePost(user.id, postId);
  if (!STARTABLE.includes(post.status)) throw new AppError("invalid_state", post.status === "ready" ? "This post is finished already." : "I'm already working on this post.", 409);
  if (!ownerWords({ post, messages: await listMessages(user.id, postId) }).length) throw new AppError("idea_missing", "Tell me in a sentence what this post is about, and I'll make it.", 409);
  const briefed = await briefingOf(user.id, postId);
  const current = await currentText(user.id, post);
  const written = current !== null && !(briefed && briefed.at > current.writtenAt);
  const runId = newRunId();
  const progress = written ? startProgress("render") : startProgress("generate", { stage: "check" });
  await updatePost(user.id, postId, { status: written ? "rendering" : "generating", runId, error: null, progress, ...(written ? { chosenVariantId: current.variantId, finalText: current.text } : { chosenVariantId: null, finalText: null, slides: null }) }, [post.status]);
  const to: Listener = { ownerId: user.id, postId, language: languageOf(await listMessages(user.id, postId)) };

  void runPostStepInBackground(user.id, postId, runId, written ? "render" : "generate", async () => {
    if (!written) await assertRoomForPost(user.id, paintsSlides(post) ? "painted" : "designed");
    let state = await readState(user, postId);
    const { brand, briefing } = state;
    const scope = { ownerId: user.id, brand, postId };
    let missing = "";

    const checkedBefore = state.sources;
    const { changed: found } = await recheckPages(scope);
    const changed = found.filter(line => !briefing?.accepted?.includes(line));
    if (changed.length) {
      const now = await listSources(user.id, { postId });
      const text = await inLanguage(to, `Before making the post I opened the pages again, and something is different now. ${changed.join(" ")} Shall I make it with what the page says now?`);
      const proposal = {
        title: briefing?.title ?? post.title ?? post.idea.slice(0, 80), subject: briefing?.subject ?? "", assetIds: briefing?.assetIds ?? state.photos.filter(photo => !photo.meta.use).map(photo => photo.id),
        points: withCurrent(briefing?.points ?? [], checkedBefore, now, today()), accepted: [...(briefing?.accepted ?? []), ...changed], ...(briefing?.twin ? { twin: briefing.twin } : {}),
      };
      await handOver(() => transaction(async client => {
        await updatePost(user.id, postId, { status: "draft", chosenVariantId: null, finalText: null, progress: null }, ["generating", "rendering"], runId, client);
        await proposeBriefing(user.id, postId, proposal, client);
        await say(to, text, { kind: "options", options: [{ value: OFFERS.useNew, label: "Yes, use that" }] }, {}, client);
      }));
      return;
    }

    if (!written) {
      if (post.withPictures && briefing?.subject && !photosToUse(state, []).length) {
        reportStage("pictures");
        const urls = [...briefing.points.flatMap(point => point.url ?? []), ...state.sources.filter(source => source.opened).map(source => source.url)];
        if (!(await findPictures(scope, briefing.subject, [...new Set(urls)])).some(photo => !photo.meta.unconfirmed)) missing = briefing.subject;
      }
      reportStage("write");
      state = await readState(user, postId);
      const { angles, variant, canned } = await writePost({ ownerId: user.id, post: state.post, brand, ...await photoHints(user.id, postId), talk: await talkOf(state) });
      const [stored] = await replaceVariants(user.id, postId, [variant], runId);
      await goOnToRender({ chosenVariantId: stored.id, finalText: stored.text, angles, canned: post.canned || canned });
    }

    const final = await requirePost(user.id, postId);
    const photos = final.withPictures ? photosToUse(state, await listAssets(user.id, { postId })) : [];
    const wording = briefing?.twin ? await changedWording(user, briefing.twin, final.finalText ?? "") : undefined;
    const drawn = await drawSlides(user.id, final, await requireBrand(user.id, post.brandId), photos, wording);
    const text = await inLanguage(to, readyText(final, { sources: await listSources(user.id, { postId }), missing, notes: drawn.notes }));
    await handOver(() => transaction(async client => {
      await updatePost(user.id, postId, { status: "ready", slides: drawn.slides, canned: final.canned || drawn.canned, progress: null }, ["rendering"], runId, client);
      await say(to, text, { kind: "ready" }, {}, client);
      await appendEvent(user.id, { postId, type: "post_made", payload: { photos: photos.length, notes: drawn.notes, resumed: written, canned: final.canned || drawn.canned } }, client);
    }));
  }, progress, error => tellFailed(to, error));
}
