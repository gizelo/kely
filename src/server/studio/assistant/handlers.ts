import type { z } from "zod";
import { PHOTO_ONLY_IDEA, POST_IN_PROGRESS, type PostResponse, type sendMessageRequestSchema, type VersionRequest } from "../../../shared/studio";
import { AppError } from "../../errors";
import type { StudioUser } from "../background";
import { addMessage, listMessages, settleCard } from "../conversation-store";
import { getAsset, postView, requirePost, updatePost } from "../store";
import { openChoice, settled } from "./rules";
import { OFFERS, onlyStarts } from "./state";
import { startTurn } from "./turn";
import { makeVersion } from "./version";

/**
 * POST /api/studio/posts/:id/messages. Stores the message and returns at once; Kely answers in the background. A press
 * settles its card here, so a second press of the same card changes nothing.
 */
export async function sendMessage(user: StudioUser, postId: string, input: z.output<typeof sendMessageRequestSchema>): Promise<PostResponse> {
  const { text, assetIds, slide, press } = input;
  const post = await requirePost(user.id, postId);
  const photos = await Promise.all(assetIds.map(id => getAsset(user.id, id)));
  if (photos.some(photo => photo?.postId !== postId || photo.kind !== "photo")) throw new AppError("not_found", "That photo is not part of this post.", 404);
  const messages = await listMessages(user.id, postId);
  if (press) {
    const card = messages.find(message => message.id === press.messageId)?.card;
    if (!card) throw new AppError("not_found", "That message does not exist.", 404);
    const answer = settled(card, press.value);
    if (!answer) throw new AppError("invalid_input", "This is not one of the choices.", 400);
    if (card.kind === "brief" && !("chosen" in card && card.chosen)) {
      if (openChoice(messages)) throw new AppError("choice_open", "Please answer Kely's last question first.", 409);
      const later = messages.slice(messages.findIndex(message => message.id === press.messageId) + 1);
      if (later.some(message => message.card?.kind === "brief" || (message.card?.kind === "options" && !message.card.chosen && message.card.options.some(option => option.value === OFFERS.useNew)))) throw new AppError("choice_open", "Something has changed since then. Please answer Kely's last message.", 409);
      if (post.status === "ready" || POST_IN_PROGRESS.includes(post.status)) throw new AppError("invalid_state", "This post is already made or being made.", 409);
    }
    if (!(await settleCard(user.id, press.messageId, answer))) return { post: await postView(user.id, postId) };
  }
  // After a failed upload the idea comes again as a message; it is waiting already.
  const waiting = !press && !assetIds.length && messages.some(message => message.author === "owner" && !message.handled && message.text === text);
  if (!waiting) await addMessage(user.id, postId, { author: "owner", text, assetIds, context: { slide, ...(press ? { press } : {}) } });
  if (text && !press && !onlyStarts(text) && post.idea === PHOTO_ONLY_IDEA) await updatePost(user.id, postId, { idea: text });
  await startTurn(user, postId);
  return { post: await postView(user.id, postId) };
}

/** POST /api/studio/posts/:id/version. */
export async function startVersion(user: StudioUser, postId: string, { platform }: VersionRequest): Promise<PostResponse> {
  const version = await makeVersion(user, postId, platform);
  return { post: await postView(user.id, version.id) };
}
