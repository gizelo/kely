import { gapsIn, isDesign, isPlan, MAX_CAPTION_WORD_EDITS, type Asset, type Brand, type ChangeRequest, type ChangeResponse, type PostResponse } from "../../../shared/studio";
import { AppError } from "../../errors";
import { settleCard, listMessages } from "../conversation-store";
import { staleNumbers } from "../assistant/numbers";
import type { StudioUser } from "../background";
import { profilePatch } from "../brand/handlers";
import { learn } from "../brand/profile";
import { STUDIO_MODELS } from "../openai";
import { appendEvent, applyChange, applyKnowledge, assertTrialEdit, captionEditsLeft, getAsset, postView, readAssetBytes, recordReply, requireBrand, requirePost, undoLatestChange } from "../store";
import { reviseSlidesInWords } from "../visual/design-run";
import type { PhotoUse } from "../visual/photo";
import { cannedCaption } from "./canned";
import { readIntent, type Intent } from "./intent";
import { sharedContext, type Talk } from "./material";
import { clip, step } from "./pipeline";
import { captionChangeOutputSchema, captionChangePrompt, composeDeveloper } from "./prompts";

/** `said` is what the owner wrote; `request` is the same made complete, with what was read from a photo in `read`. */
type CaptionChange = {
  said: string; request: string; read?: string; assetIds?: string[]; part?: true; joins?: true;
  talk?: Talk;
  /** The words on the slides: when a number the change replaces also stands there, the slides are to follow. */
  slideWords?: string[];
};
/** `follow`: the replaced numbers that still stand on the slides. */
export type CaptionResult = { changeId: string; before: string; caption: string; follow: string[] } | { question: string };

/**
 * Changes the caption inside the request and leaves the slides alone. When the change needs a fact nobody has given,
 * Kely asks for it in the conversation and the caption stays as it is.
 */
export async function reviseCaption(user: StudioUser, postId: string, { said, request, read, assetIds, part, joins, talk, slideWords }: CaptionChange): Promise<CaptionResult> {
  const post = await requirePost(user.id, postId);
  const before = post.finalText;
  if (post.status !== "ready" || !before) throw new AppError("invalid_state", "Finish the post before changing its caption.", 409);
  if (!joins) await assertTrialEdit(user.id);
  if ((await captionEditsLeft(user.id, postId)) === 0) throw new AppError("word_edit_limit_reached", `This post has used its ${MAX_CAPTION_WORD_EDITS} caption changes by request. You can still edit the caption yourself.`, 409);
  const brand = await requireBrand(user.id, post.brandId);
  const writer = composeDeveloper(post.platform, brand.language, brand.examples.length > 0);
  // Booked before the call, so parallel requests cannot run past the limit by much.
  await appendEvent(user.id, { postId, type: "caption_words_used" });
  const { output, canned } = await step({ ownerId: user.id, post, brand, talk }, "caption", null, STUDIO_MODELS.compose, sharedContext({ brand, post, withInterview: true, talk }), captionChangePrompt(writer, before, request, read), captionChangeOutputSchema, () => cannedCaption(before, request));
  const caption = clip(output.caption, 10_000);
  const question = clip(output.question, 300) || (gapsIn(caption)[0]?.ask ?? "");
  const photo = assetIds?.length ? { assetIds } : {};
  if (question) {
    await recordReply(user.id, postId, { request: said, result: question, ...photo });
    return { question };
  }
  if (!caption || caption === before) throw new AppError("nothing_changed", "I found nothing to change in the caption for this request. Try saying it another way.", 422);
  const follow = staleNumbers(before, caption, slideWords ?? []);
  const first = part || follow.length > 0;
  const changeId = await applyChange(user.id, postId, { finalText: caption, ...(canned ? { canned } : {}) }, {
    request: said, result: `I changed the caption.${first || joins ? "" : " The slides are as they were."}${read ? ` ${checkRead(read)}` : ""}`,
    ...photo, ...(first ? { part: true as const } : {}), ...(joins ? { joins } : {}), before: { finalText: before }, after: { finalText: caption },
  }, ["ready"]);
  return { changeId, before, caption, follow };
}

const checkRead = (read: string) => `I read this in your photo, please check it: ${read}`;

function photoUse(intent: Pick<Intent, "photo" | "lighten" | "subject" | "scene">): PhotoUse | undefined {
  switch (intent.photo) {
    case "place": case "cut_out": case "new_background": return { as: "place", cut: intent.photo === "cut_out", ...(intent.photo === "new_background" ? { scene: intent.scene } : {}), lighten: intent.lighten };
    case "illustrate": return { as: "illustrate", subject: intent.subject };
    case "example": return { as: "example" };
    case "read": case "shown": return { as: "shown" };
  }
}

/** What the owner chose on a button needs no reading. */
function chosenIntent({ request, slide, assetIds, choice }: ChangeRequest): Intent | null {
  const base = { request, slides: [slide + 1], every_slide: false, photo: assetIds.length ? "shown" as const : "no_photo" as const, lighten: false, read: "", subject: "", scene: "", business: "no" as const, reply: "" };
  if (choice === "caption" || choice === "slides") return { ...base, target: choice };
  if (choice === "place" || choice === "example") return { ...base, target: "slides", photo: choice };
  return null;
}

/** Changes what Kely knows about the business; the post at hand stays as it is. */
export async function rememberForBusiness(user: StudioUser, postId: string, brand: Brand, said: string): Promise<{ changeId: string; said: string } | { question: string }> {
  const learned = await learn(user.id, brand, said, postId);
  if ("question" in learned) {
    await recordReply(user.id, postId, { request: said, result: learned.question });
    return learned;
  }
  const changeId = await applyKnowledge(user.id, postId, brand, profilePatch(brand, learned.profile), { request: said, result: `${learned.said} I’ll use this in every new post; this one stays as it is.` });
  return { changeId, said: learned.said };
}

const PLACE_IT = "Put this photo on the slide.";
const FOLLOW_IT = "Bring this slide closer to the example I sent.";

/**
 * POST /api/studio/posts/:id/change. One message in the conversation with a finished post. Kely reads what it is about,
 * then changes the caption, the slides or both, or only answers. When it cannot tell, nothing changes and `ask` names
 * the choice the interface offers; the same request comes back with `choice`.
 */
export async function changePost(user: StudioUser, postId: string, input: ChangeRequest): Promise<ChangeResponse> {
  const view = await postView(user.id, postId);
  const slides = view.slides;
  if (view.status !== "ready" || !view.finalText || !slides) throw new AppError("invalid_state", "Finish the post before changing it.", 409);
  const count = slides.assetIds.length;
  if (input.slide >= count) throw new AppError("invalid_input", "This slide does not exist.", 400);
  await assertTrialEdit(user.id);

  const isNew = input.assetIds.length > 0;
  const said = input.request;
  if (input.choice === "shown" && !said) {
    await recordReply(user.id, postId, { request: "", result: "Got it. What should I change?", assetIds: input.assetIds });
    return { post: await postView(user.id, postId) };
  }
  const sent = await Promise.all((isNew ? input.assetIds : view.changes.findLast(change => change.assetIds)?.assetIds ?? []).map(id => getAsset(user.id, id)));
  const photos = sent.filter(asset => asset !== null && asset.postId === postId && asset.kind === "photo" && !asset.meta.hidden) as Asset[];
  if (isNew && photos.length < sent.length) throw new AppError("not_found", "That photo is not part of this post.", 404);

  const brand = await requireBrand(user.id, view.brandId);
  if (input.choice === "always") {
    await rememberForBusiness(user, postId, brand, said);
    return { post: await postView(user.id, postId) };
  }
  const intent = chosenIntent(input) ?? await readIntent(user.id, {
    brand, post: await requirePost(user.id, postId), changes: view.changes, request: said, visible: input.slide,
    texts: !isPlan(slides) ? slides.texts : slides.slides.map(slide => Object.values(slide.slots).flat().filter(text => typeof text === "string")),
    photos: await Promise.all(photos.map(async photo => (await readAssetBytes(user.id, photo.id)).bytes)), isNew, showing: input.choice === "shown", onlyHere: input.choice === "post",
  });
  if (input.choice === "shown" && intent.photo !== "read") intent.photo = "shown";
  if (!photos.length) intent.photo = "no_photo";
  if (input.choice !== "post" && said) {
    if (intent.business === "unclear") return { post: view, ask: "scope" };
    if (intent.business === "lasting") {
      await rememberForBusiness(user, postId, brand, said);
      if (intent.target === "none" || intent.target === "unclear") return { post: await postView(user.id, postId) };
    }
  }
  const onSlide = ["place", "cut_out", "new_background", "example", "illustrate"].includes(intent.photo);
  if (intent.photo === "unclear" && isNew) return { post: view, ask: "photo" };
  if (onSlide && intent.target !== "both") intent.target = intent.target === "caption" ? "both" : "slides";
  if (intent.photo === "read" && intent.target === "unclear") intent.target = "both";
  if (intent.target === "unclear") return { post: view, ask: "target" };

  const assetIds = isNew || onSlide ? photos.map(photo => photo.id) : [];
  const reply = async (result: string): Promise<PostResponse> => {
    await recordReply(user.id, postId, { request: said, result, ...(assetIds.length ? { assetIds } : {}) });
    return { post: await postView(user.id, postId) };
  };
  if (intent.target === "none") return reply(clip(intent.reply, 500) || "Got it. Tell me what you’d like to change.");

  const wrong = intent.slides.find(slide => slide < 1 || slide > count);
  if (intent.target !== "caption" && wrong !== undefined) return reply(`This post has ${count} ${count === 1 ? "slide" : "slides"}. Which one do you mean?`);
  const read = intent.photo === "read" ? clip(intent.read, 600) : "";
  if (intent.photo === "read" && !read) return reply("I can’t read that in your photo with certainty. Please type it for me.");
  const request = clip(intent.request, 1_000) || said || (intent.photo === "example" ? FOLLOW_IT : PLACE_IT);

  let caption: CaptionResult | "same" = "same";
  if (intent.target !== "slides") {
    caption = await reviseCaption(user, postId, { said, request, read, assetIds, ...(intent.target === "both" ? { part: true } : {}) }).catch(error => {
      if (intent.target === "both" && error instanceof AppError && error.code === "nothing_changed") return "same" as const;
      throw error;
    });
    if ((caption !== "same" && "question" in caption) || intent.target === "caption") return { post: await postView(user.id, postId) };
  }
  const slidesMeant = intent.every_slide ? undefined : [...new Set(intent.slides.length ? intent.slides.map(slide => slide - 1) : [input.slide])].sort();
  const use = photoUse(intent);
  // After a caption change the conversation already shows the request, its photos and what was read.
  const shown = caption !== "same" ? { said: "", joins: true as const } : { said, assetIds, ...(read ? { note: checkRead(read) } : {}) };
  const { post } = await reviseSlidesInWords(user, postId, { request, ...shown, slides: slidesMeant, ...(photos.length && use ? { photos, use } : {}), ...(read ? { read } : {}) });
  return { post, slide: slidesMeant?.[0] ?? input.slide };
}

/** POST /api/studio/posts/:id/undo. Puts back what the latest change replaced; asking again takes back the one before it. */
export async function undoChange(user: StudioUser, postId: string, changeId?: string): Promise<PostResponse> {
  const undone = new Set(await undoLatestChange(user.id, postId, changeId));
  for (const { id, card } of await listMessages(user.id, postId)) {
    if (card?.kind === "change" && undone.has(card.changeId)) await settleCard(user.id, id, { ...card, undone: true });
  }
  return { post: await postView(user.id, postId) };
}
