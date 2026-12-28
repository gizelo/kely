import { z } from "zod";
import type { MessageCard } from "../../../shared/studio";
import { transaction } from "../../db";
import { AppError } from "../../errors";
import { logFailure, newRunId, runPostStepInBackground, startProgress } from "../background";
import { reviseCaption } from "../post/changes";
import { appendEvent, applyChange, assertTrialEdit, keptChanges, StaleRun, updatePost } from "../store";
import { changeSlidesFor } from "../visual/draw";
import { DRAW_NOTES, photosToUse, type HandOver } from "./make";
import { numbersIn, staleNumbers } from "./numbers";
import { slideWords } from "./slides";
import { languageOf, readState, talkOf, type State } from "./state";
import { inLanguage, say, type Listener } from "./tell";

const wantedSchema = z.object({
  part: z.enum(["caption", "slides", "both"]),
  /** Zero-based; null for every slide. */
  slide: z.number().int().nullable(),
  request: z.string(),
  /** Photos to put on the pictures. */
  assetIds: z.array(z.string()),
  /** Photos that only show a look to go by. */
  examples: z.array(z.string()),
  /** What the owner wrote. */
  said: z.string(),
  /** Told once the change is made, already in the owner's language. */
  reply: z.string(),
  /** The language the owner asked in; the conversation may still stand in another one. */
  language: z.string().optional(),
  /** Set on the second half of a change: the event of the first, which undo takes back together with it. */
  second: z.string().optional(),
});
export type Wanted = z.infer<typeof wantedSchema>;

const listenerOf = ({ user, post, messages }: State, { language }: Wanted): Listener => ({ ownerId: user.id, postId: post.id, language: language ?? languageOf(messages) });

/** Failures the owner can act on by saying something else; pressing Try again would only repeat them. */
const FINAL = new Set(["nothing_changed", "photo_not_used", "scope_mismatch", "invalid_input", "trial_exhausted", "word_edit_limit_reached", "redesign_limit_reached", "change_limit_reached", "post_changed", "illustration_off"]);

/** What to say when a change did not work; the post is as it was before it. With `first`, the half that was made can still be undone. */
async function notChanged(to: Listener, error: unknown, first?: string): Promise<{ text: string; card: MessageCard | null }> {
  const known = error instanceof AppError;
  const why = known ? error.message : "Something went wrong, and the post is as it was.";
  return {
    text: await inLanguage(to, first ? `Only half of the change is done. ${why}` : why),
    card: first ? { kind: "change", changeId: first } : known && FINAL.has(error.code) ? null : { kind: "failed", code: known ? error.code.slice(0, 60) : "step_failed" },
  };
}

export const keepChange = (ownerId: string, postId: string, wanted: Wanted, client?: Parameters<typeof appendEvent>[2]) => appendEvent(ownerId, { postId, type: "change_kept", payload: wanted }, client);

/** Takes up the changes kept while the post was being made, until one of them draws and the rest have to wait again. */
export async function makeKeptChanges(state: State, handOver: HandOver): Promise<void> {
  for (const event of await keptChanges(state.user.id, state.post.id)) {
    const current = await readState(state.user, state.post.id);
    if (current.post.status !== "ready") return;
    await appendEvent(state.user.id, { postId: state.post.id, type: "change_taken", payload: { kept: event.id } });
    await change(current, wantedSchema.parse(event.payload), handOver);
  }
}

/** The one slide these numbers stand on, or null for several. */
function slideWith(numbers: string[], words: string[][]): number | null {
  const at = words.flatMap((texts, index) => (numbers.some(number => numbersIn(texts.join("\n")).has(number)) ? [index] : []));
  return at.length === 1 ? at[0] : null;
}

/**
 * Changes a finished post. The text is changed at once, pictures in the background. A number replaced in one place is
 * replaced in the other too; such a change counts and is undone as one.
 */
export async function change(state: State, wanted: Wanted, handOver: HandOver): Promise<void> {
  const { user, post } = state;
  const to = listenerOf(state, wanted);
  const words = slideWords(post.slides);
  const { part, request, said, assetIds, second } = wanted;
  let made: string | undefined;
  try {
    if (!second) await assertTrialEdit(user.id);
    if (wanted.slide !== null && part !== "caption" && !words[wanted.slide]) throw new AppError("invalid_input", `This post has ${words.length} ${words.length === 1 ? "picture" : "pictures"}. Which one do you mean?`, 400);
    let slides = { slide: wanted.slide, request };
    if (part !== "slides") {
      const result = await reviseCaption(user, post.id, { said, request, assetIds, talk: await talkOf(state), slideWords: words.flat(), ...(part === "both" ? { part: true as const } : {}), ...(second ? { joins: true as const } : {}) }).catch(error => {
        if (part === "both" && error instanceof AppError && error.code === "nothing_changed") return null;
        throw error;
      });
      if (result && "question" in result) { await say(to, result.question, null, { asked: true }); return; }
      made = result?.changeId;
      if (part === "caption") {
        if (!result!.follow.length || second) {
          await say(to, wanted.reply || await inLanguage(to, "I changed the text."), { kind: "change", changeId: result!.changeId });
          return;
        }
        slides = { slide: slideWith(result!.follow, words), request: `${request}\n\nThe text under the post is already changed. Where the pictures still say ${result!.follow.join(", ")}, replace that to match this text, and change nothing else:\n${result!.caption}` };
      }
    }
    await changePictures(state, wanted, slides, made, handOver);
  } catch (error) {
    if (error instanceof StaleRun) throw error;
    // The text may already say what the pictures now say.
    if (second && error instanceof AppError && error.code === "nothing_changed") { await say(to, wanted.reply, { kind: "change", changeId: second }); return; }
    logFailure("changing a post", { step: "change", postId: post.id }, error);
    const { text, card } = await notChanged(to, error, made ?? second);
    await say(to, text, card);
  }
}

async function changePictures(state: State, wanted: Wanted, slides: { slide: number | null; request: string }, first: string | undefined, handOver: HandOver): Promise<void> {
  const { user, brand } = state;
  const postId = state.post.id;
  const to = listenerOf(state, wanted);
  const runId = newRunId();
  const progress = startProgress("render");
  const post = await updatePost(user.id, postId, { status: "rendering", runId, error: null, progress }, ["ready"]);
  const before = post.slides;
  const sent = [...wanted.assetIds, ...wanted.examples];
  void runPostStepInBackground(user.id, postId, runId, "render", async () => {
    try {
      if (!before) throw new AppError("invalid_state", "This post has no pictures to change.", 409);
      const pick = (ids: string[]) => state.photos.filter(photo => ids.includes(photo.id));
      const examples = pick(wanted.examples);
      const photos = [...new Map([...pick(wanted.assetIds), ...photosToUse(state, state.photos)].filter(photo => !examples.includes(photo)).map(photo => [photo.id, photo])).values()];
      const drawn = await changeSlidesFor(user.id, post, brand, photos, { ...slides, place: pick(wanted.assetIds), examples });
      const follow = first ? [] : staleNumbers(slideWords(before).flat().join("\n"), slideWords(drawn.slides).flat().join("\n"), [post.finalText ?? ""]);
      const reply = [wanted.reply || await inLanguage(to, "I changed the picture."), await inLanguage(to, drawn.notes.map(note => DRAW_NOTES[note]).join(" "))].filter(Boolean).join(" ");
      const { problem: _problem, ...clean } = before;
      await handOver(() => applyChange(user.id, postId, { slides: drawn.slides, status: "ready", progress: null, canned: post.canned || drawn.canned }, {
        request: first ? "" : wanted.said, result: reply.slice(0, 1000), ...(sent.length ? { assetIds: sent } : {}),
        ...(first ? { joins: true as const } : follow.length ? { part: true as const } : {}), before: { slides: clean as typeof before }, after: { assetIds: drawn.slides.assetIds },
      }, ["rendering"], runId, async (client, changeId) => {
        if (!follow.length) return say(to, reply, { kind: "change", changeId }, {}, client);
        const now = slideWords(drawn.slides).flat().join(" / ");
        return keepChange(user.id, postId, { ...wanted, part: "caption", reply, second: changeId, request: `${wanted.request}\n\nThe pictures are already changed and now say: ${now}\nWhere the text still says ${follow.join(", ")}, replace that to match, and change nothing else.` }, client);
      }));
    } catch (error) {
      if (error instanceof StaleRun) throw error;
      logFailure("changing the pictures", { step: "render", postId, runId }, error);
      const { text, card } = await notChanged(to, error, first);
      await handOver(() => transaction(async client => {
        await updatePost(user.id, postId, { status: "ready", progress: null }, ["rendering"], runId, client);
        await say(to, text, card, {}, client);
      }));
    }
  }, progress);
}
