import type { PostSlides } from "../../../shared/studio";
import type { StudioUser } from "../background";
import { listMessages } from "../conversation-store";
import { postEvent, requirePost } from "../store";
import type { DrawNote } from "../visual/poster-run";
import { DRAW_NOTES } from "./make";
import { staleNumbers } from "./numbers";
import { slideWords } from "./slides";
import { languageOf, OFFERS } from "./state";
import { inLanguage, say, tell } from "./tell";

/** After an edit by hand: a number that changed in the text but still stands on a picture is worth a word. */
export async function offerPictureUpdate(user: StudioUser, postId: string, before: string, after: string, slides: PostSlides) {
  const messages = await listMessages(user.id, postId);
  const stale = messages.length ? staleNumbers(before, after, slideWords(slides).flat()) : [];
  if (stale.length) await tell({ ownerId: user.id, postId, language: languageOf(messages) }, `The picture still says ${stale.join(", ")}. Shall I change it to match your text?`, { kind: "options", options: [{ value: OFFERS.updatePicture, label: "Change the picture" }, { value: OFFERS.leave, label: "Leave it" }] });
}

/**
 * After the words on a picture were edited by hand: a message with the change, so it can be taken back, and with what
 * could not be checked; then, when a number that was replaced still stands in the caption, the offer to change it there.
 * `changeId` is what applyChange returned.
 */
export async function afterWordEdit(user: StudioUser, postId: string, changeId: string, notes: DrawNote[]) {
  const [post, messages, event] = await Promise.all([requirePost(user.id, postId), listMessages(user.id, postId), postEvent(user.id, changeId)]);
  const to = { ownerId: user.id, postId, language: languageOf(messages) };
  await say(to, await inLanguage(to, ["I changed the words on the picture.", ...notes.map(note => DRAW_NOTES[note])].join(" ")), { kind: "change", changeId });
  const before = (event?.payload.before as { slides?: PostSlides } | undefined)?.slides ?? null;
  const stale = staleNumbers(slideWords(before).flat().join("\n"), slideWords(post.slides).flat().join("\n"), [post.finalText ?? ""]);
  if (stale.length) await tell(to, `The text under the post still says ${stale.join(", ")}. Shall I change it to match the picture?`, { kind: "options", options: [{ value: OFFERS.updateCaption, label: "Change the text" }, { value: OFFERS.leave, label: "Leave it" }] });
}
