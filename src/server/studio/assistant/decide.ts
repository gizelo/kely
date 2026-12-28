import { languageName, PLATFORMS } from "../../../shared/studio";
import { fence } from "../brand/prompts";
import { thumbnail } from "../media/vision";
import { callModel, reused, STUDIO_MODELS, type ModelContentPart } from "../openai";
import { isOver, notedEarlier } from "../post/material";
import { readAssetBytes } from "../store";
import { cannedDecision } from "./canned";
import { ASSISTANT_PROMPT, decisionSchema, type Action, type Decision } from "./prompts";
import { slideWords } from "./slides";
import { isFound, isOwn, isUnconfirmed, languageOf, ownerWords, talkOf, type State } from "./state";

export type Step = { action: Action; result: string };

const MESSAGES_SHOWN = 20;
const PHOTOS_SEEN = 4;
const STATUS: Partial<Record<State["post"]["status"], string>> = { generating: "being written now", rendering: "being drawn now", ready: "finished", failed: "stopped with an error; the owner can press Try again" };

function business({ brand }: State): string {
  const { brief } = brand;
  return [
    `The business: ${brand.name}${brand.website ? `, ${brand.website}` : ""}. Its posts are written in ${languageName(brand.language)}.`,
    ...(brief ? [`Customers: ${fence(brief.audience)}`, ...(brief.constraints.length ? ["Always observe:", ...brief.constraints.map(item => `- ${fence(item)}`)] : [])] : []),
    "What you remember about it, read earlier and not checked today:",
    ...(brand.facts.length ? brand.facts.map(fact => `- ${fence(fact.claim)} (${fact.url})`) : ["- nothing yet"]),
  ].join("\n");
}

function aboutPost(state: State, today: string): string {
  const { post, sources, site, briefing, recent } = state;
  const lines = [`Today is ${today}.`, "", `The post: for ${PLATFORMS[post.platform]}, ${STATUS[post.status] ?? "not made yet"}.`];
  if (briefing?.points.length) lines.push("Agreed content:", ...briefing.points.map(point => `- ${fence(point.text)}${point.url ? ` (${point.url})` : ""}`));
  if (post.finalText) lines.push("Its text:", "<post>", fence(post.finalText), "</post>");
  slideWords(post.slides).forEach((words, index) => lines.push(`Words on picture ${index + 1}: ${fence(words.join(" / "))}`));
  if (sources.length) lines.push("", "Pages opened for this post:");
  for (const source of sources) {
    lines.push(`- ${source.url} "${fence(source.title)}", ${source.opened ? `opened ${source.checkedAt.slice(0, 16).replace("T", " ")} UTC` : "did NOT open"}`);
    for (const thing of source.things) lines.push(`  - ${thing.kind}: ${fence(thing.claim)}${thing.starts ? `, from ${thing.starts}` : ""}${thing.ends ? `, until ${thing.ends}${isOver(thing, today) ? " (OVER)" : ""}` : thing.kind === "offer" ? ", no end date given" : ""}`);
  }
  const earlier = notedEarlier(site, today);
  if (earlier.length) lines.push("", "Dated notes from the last reading of the site, not checked since. When one matters for this post, such as a closure or an offer for what it is about, open its page:", ...earlier.map(note => `- ${fence(note.text)} (${note.url}, read ${note.read})`));
  if (recent.length) lines.push("", "Recent posts of this business:", ...recent.map(other => `- ${other.createdAt.slice(0, 10)}, ${PLATFORMS[other.platform]}: ${fence(other.title ?? other.idea.slice(0, 80))}. "${fence(other.finalText!.slice(0, 120).replace(/\s+/gu, " "))}"`));
  return lines.join("\n");
}

async function conversation(state: State): Promise<string> {
  const { messages, photos, briefing } = state;
  const numberOf = (id: string) => photos.findIndex(photo => photo.id === id) + 1;
  const earlier = briefing?.twin ? (await talkOf(state)).said.map(item => `Owner, beside the first version of this post: ${fence(item.text)}`) : [];
  return ["The conversation:", ...earlier, ...messages.slice(-MESSAGES_SHOWN).map(message => {
    const sent = message.assetIds.map(numberOf).filter(Boolean).map(number => `photo ${number}`).join(", ");
    const { card } = message;
    const shown = !card ? "" : card.kind === "options" ? ` [offered: ${card.options.map(option => option.label).join(" | ")}]` : "chosen" in card && card.chosen ? ` [card ${card.kind}: ${card.chosen}]` : ` [card ${card.kind}${card.kind === "change" && card.undone ? ", undone" : ""}]`;
    const where = typeof message.context.slide === "number" && state.post.slides ? ` (looking at picture ${message.context.slide + 1})` : "";
    return `${isOwn(message) ? "Owner" : "You"}${message.context.press ? " pressed the button" : ""}${where}: ${fence(message.text) || "(no words)"}${sent ? ` [sent ${sent}]` : ""}${shown}`;
  })].join("\n");
}

async function pictures({ user, photos, messages }: State): Promise<ModelContentPart[]> {
  if (!photos.length) return [{ type: "input_text", text: "Photos: none." }];
  const lines = photos.map((photo, index) => `- photo ${index + 1}: ${isFound(photo) ? `found on the business's pages, ${isUnconfirmed(photo, messages) ? "MAY show" : "shows"} ${fence(photo.meta.subject!)}` : `sent by the owner${photo.meta.label ? `, ${fence(photo.meta.label)}` : ""}`}${photo.meta.reads ? `, text in it: ${fence(photo.meta.reads)}` : ""}`);
  const seen = photos.map((photo, index) => ({ photo, number: index + 1 })).slice(-PHOTOS_SEEN);
  const parts = await Promise.all(seen.map(async ({ photo, number }): Promise<ModelContentPart[]> => [{ type: "input_text", text: `Photo ${number}:` }, await thumbnail((await readAssetBytes(user.id, photo.id)).bytes)]));
  return [{ type: "input_text", text: ["Photos:", ...lines].join("\n") }, ...parts.flat()];
}

/** Asks for the one next action. The business comes first and the turn's own steps last, so that the calls of a conversation share their beginning. */
export async function decide(state: State, steps: Step[], today: string): Promise<{ decision: Decision; canned: boolean }> {
  const wordless = !ownerWords(state).length;
  const content: ModelContentPart[] = [
    reused(business(state)),
    { type: "input_text", text: aboutPost(state, today) },
    ...await pictures(state),
    { type: "input_text", text: [
      await conversation(state),
      ...(wordless ? ["", state.photos.length ? "The owner has sent a photo and not a word about it yet. Say what you see and ask what it is for." : "The owner wanted to send a photo, but it did not arrive. Ask for it again, or for a sentence on what the post is about."] : []),
      ...(steps.length ? ["", "What you did in this turn:", ...steps.map((step, index) => `${index + 1}. ${JSON.stringify(step.action)}\nResult: ${step.result}`)] : []),
      ...(state.messages.findLast(isOwn)?.context.press && state.messages.length > 1 ? ["", `The owner pressed a button. You go on writing in ${languageName(languageOf(state.messages))}, reply and card alike.`] : []),
      "", steps.length ? "Choose the next action." : "Choose the first action for what the owner wrote last.",
    ].join("\n") },
  ];
  const { output, canned } = await callModel({
    step: "assistant", ...STUDIO_MODELS.assistant, ownerId: state.user.id, postId: state.post.id, brandId: state.brand.id, cacheKey: `studio-assistant-${state.post.id}`,
    messages: [{ role: "developer", content: [reused(ASSISTANT_PROMPT)] }, { role: "user", content }], schema: decisionSchema, canned: () => cannedDecision(state, steps),
  });
  return { decision: output, canned };
}
