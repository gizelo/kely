import { gapsIn, MAX_CAPTION_WORD_EDITS, type PostResponse, type ReviseCaptionRequest } from "../../../shared/studio";
import { AppError } from "../../errors";
import type { StudioUser } from "../background";
import { STUDIO_MODELS } from "../openai";
import { appendEvent, assertTrialEdit, captionEditsLeft, postChanges, postView, recordChange, requireBrand, requirePost, updatePost } from "../store";
import { cannedCaption } from "./canned";
import { sharedContext } from "./material";
import { clip, step } from "./pipeline";
import { captionChangeOutputSchema, captionChangePrompt, composeDeveloper } from "./prompts";

const changedMeanwhile = () => new AppError("post_changed", "This post changed while I was working. Check it and ask again.", 409);

/**
 * POST /api/studio/posts/:id/revise-caption. Runs inside the request and leaves the slides alone. When the change needs
 * a fact nobody has given, Kely asks for it in the conversation and the caption stays as it is.
 */
export async function reviseCaption(user: StudioUser, postId: string, { request }: ReviseCaptionRequest): Promise<PostResponse> {
  const post = await requirePost(user.id, postId);
  const before = post.finalText;
  if (post.status !== "ready" || !before) throw new AppError("invalid_state", "Finish the post before changing its caption.", 409);
  await assertTrialEdit(user.id);
  if ((await captionEditsLeft(user.id, postId)) === 0) throw new AppError("word_edit_limit_reached", `This post has used its ${MAX_CAPTION_WORD_EDITS} caption changes by request. You can still edit the caption yourself.`, 409);
  const brand = await requireBrand(user.id, post.brandId);
  const writer = composeDeveloper(post.platform, brand.language, brand.examples.length > 0);
  // Booked before the call, so parallel requests cannot run past the limit by much.
  await appendEvent(user.id, { postId, type: "caption_words_used" });
  const { output, canned } = await step({ ownerId: user.id, post, brand }, "caption", null, STUDIO_MODELS.compose, sharedContext({ brand, post, withInterview: true }), captionChangePrompt(writer, before, request), captionChangeOutputSchema, () => cannedCaption(before, request));
  const caption = clip(output.caption, 10_000);
  const question = clip(output.question, 300) || (gapsIn(caption)[0]?.ask ?? "");
  if (question) {
    await recordChange(user.id, postId, { request, result: question });
    return { post: await postView(user.id, postId) };
  }
  if (!caption || caption === before) throw new AppError("nothing_changed", "I found nothing to change in the caption for this request. Try saying it another way.", 422);
  if ((await requirePost(user.id, postId)).finalText !== before) throw changedMeanwhile();
  await updatePost(user.id, postId, { finalText: caption, ...(canned ? { canned } : {}) }, ["ready"]);
  await recordChange(user.id, postId, { request, result: "I changed the caption. The slides are as they were.", before: { finalText: before }, after: { finalText: caption } });
  return { post: await postView(user.id, postId) };
}

/** POST /api/studio/posts/:id/undo. Puts back what the latest change replaced; asking again takes back the one before it. */
export async function undoChange(user: StudioUser, postId: string): Promise<PostResponse> {
  const { undo } = await postChanges(user.id, await requirePost(user.id, postId));
  if (!undo) throw new AppError("nothing_to_undo", "There is no change to take back.", 409);
  await updatePost(user.id, postId, undo.before, ["ready"]);
  await appendEvent(user.id, { postId, type: "post_change_undone", payload: { changeId: undo.eventId } });
  return { post: await postView(user.id, postId) };
}
