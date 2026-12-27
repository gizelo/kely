import { POST_IN_PROGRESS } from "../../../shared/studio";
import { CANNED } from "../post/canned";
import type { Action, Decision } from "./prompts";
import { isOwn, openMessages, ownerWords, type State } from "./state";

const LINK = /https?:\/\/[^\s<>"')]+/u;

/**
 * Stands in for the model by matching a few English words, so that every card and path can be walked through without a
 * call. `steps` are the actions of this turn so far.
 */
export function cannedDecision(state: State, steps: { action: Action; result: string }[]): Decision {
  const decide = (reply: string, action: Action): Decision => ({ language: "en", reply: reply && `${CANNED} ${reply}`, action });
  const { post, messages, photos } = state;
  const open = openMessages(state);
  const asks = ({ context: { press } }: (typeof messages)[number]) => press?.value !== "retry";
  const last = open.findLast(asks) ?? messages.findLast(message => isOwn(message) && asks(message));
  const text = last?.text ?? "";
  const has = (words: RegExp) => words.test(text);
  const sent = photos.flatMap((photo, index) => (open.some(message => message.assetIds.includes(photo.id)) ? [index + 1] : []));
  const refused = steps.some(step => step.result.startsWith("Not done"));
  if (refused) return decide("I can't do that right now. Tell me more about the post.", { do: "say" });
  if (has(/weather|football|joke/iu)) return decide("That one is beyond me; I'm here for your posts. What is new with you?", { do: "say" });
  if (has(/from now on|always|no longer/iu)) return decide("Shall I keep this for later posts too?", { do: "remember", words: text, was: null, now: text });

  if (post.status === "ready" || POST_IN_PROGRESS.includes(post.status)) {
    const other = has(/linkedin/iu) ? "linkedin" as const : has(/instagram/iu) ? "instagram" as const : null;
    if (other && other !== post.platform) return decide("I'm making it. It is a post of its own.", { do: "make_version", words: text, platform: other });
    if (has(/undo|take (?:it|that) back/iu)) return decide("I took the last change back.", { do: "undo", words: text });
    const picture = sent.length > 0 || has(/slide|picture|headline|title|photo|colou?r/iu);
    const caption = has(/caption|text|hashtag/iu);
    if (picture || caption || has(/change|price|shorter|awful|replace/iu)) {
      return decide(`I made this change: ${text || "your photo"}`, { do: "change_post", words: text, part: picture && caption ? "both" : picture ? "slides" : "caption", slide: Number(text.match(/(?:slide|picture) (\d)/iu)?.[1]) || (last?.context.slide ?? 0) + 1, request: text || "Put this photo on the picture.", photos: sent, examples: [] });
    }
    return decide("No model wrote this answer.", { do: "say" });
  }

  if (!ownerWords(state).length && !photos.length) return decide("No photo has arrived. Send it again, or tell me what the post is about.", { do: "ask", options: [] });
  const link = text.match(LINK)?.[0];
  if (link && !steps.length && !state.sources.some(source => source.url === link)) return decide("", { do: "open_page", url: link });
  if ((sent.length || photos.length) && !ownerWords(state).length) return decide("I see a photo. What is it for?", { do: "ask", options: ["A new product", "Something that happened"] });
  if (sent.length && has(/client|customer/iu)) return decide("May I publish this photo of your client?", { do: "consent", photos: sent });
  const priced = state.sources.flatMap(source => source.things.map(thing => ({ thing, url: source.url }))).find(({ thing }) => thing.kind === "price");
  if (priced && has(/but it costs/iu)) return decide("The page says something else. Which is right?", { do: "conflict", about: "Price", owner: text, page: priced.thing.claim, url: priced.url });
  const answered = messages.some(message => message.context.asked);
  if (!answered && text && text.split(/\s+/u).length < 4) return decide("What is new about it?", { do: "ask", options: ["It is new", "It is back"] });
  const made = {
    title: `${CANNED} ${post.idea}`.slice(0, 60), subject: "", photos: photos.map((_, index) => index + 1).slice(0, 6),
    points: [{ text: post.idea.slice(0, 280), url: null }, ...state.sources.filter(source => source.opened).flatMap(source => source.things.slice(0, 2).map(thing => ({ text: thing.claim.slice(0, 280), url: source.url }))), ...(answered && text && text !== post.idea ? [{ text: text.slice(0, 280), url: null }] : [])].slice(0, 6),
  };
  if (has(/^(?:make|write) (?:it|the post)|make the post|just make/iu)) return decide("I'm starting.", { do: "make_post", words: text, ...made });
  return decide("This is what I would make the post from.", { do: "brief", ...made });
}
