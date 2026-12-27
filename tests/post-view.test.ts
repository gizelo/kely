import { test } from "node:test";
import assert from "node:assert/strict";
import type { MessageCard, PostMessage } from "../src/shared/studio";
import { currentThings, isOpen, threadOf, type PostVM } from "../src/components/studio/view";

const at = "2026-12-27T10:00:00.000Z";
const post = (over: Partial<PostVM>): PostVM => ({
  id: "p", brandId: "b", platform: "instagram", versionOf: null, title: null, progress: null, idea: "New oven", status: "ready", questions: [], answers: [], finalText: "Text", error: null,
  canned: true, createdAt: at, updatedAt: at, slides: null, changes: [], canUndo: false, trial: null, messages: [], thinking: false, sources: [], versions: [], draft: null, assets: [], ...over,
});
const said = (id: string, author: PostMessage["author"], text: string, card: MessageCard | null = null): PostMessage => ({ id, author, text, assetIds: [], card, createdAt: at });
const change = (undone?: true): MessageCard => ({ kind: "change", changeId: "c", ...(undone ? { undone } : {}) });

test("a post from before the conversation keeps its history, and nothing is said twice", () => {
  const older = post({
    questions: [{ id: "Q1", question: "What changed?", opening: "Now we", purpose: "detail", use: "x" }], answers: [{ questionId: "Q1", answer: "bake at night" }],
    changes: [{ request: "Shorter", result: "Done." }, { request: "Warmer", result: "Warmer now." }],
    messages: [said("1", "owner", "Warmer"), said("2", "kely", "Warmer now.", change())],
  });
  assert.deepEqual(threadOf(older).map(entry => entry.text), ["New oven", "What changed?", "Now we bake at night", "Shorter", "Done.", "Warmer", "Warmer now."]);
  assert.deepEqual(threadOf(post({ messages: [said("1", "owner", "New oven")] })).map(entry => entry.text), ["New oven"]);
});

test("only the card that still matters can be pressed", () => {
  const options: MessageCard = { kind: "options", options: [{ value: "a", label: "A" }] };
  assert.equal(isOpen(post({ messages: [said("1", "kely", "Which?", options)] }), "1"), true);
  assert.equal(isOpen(post({ messages: [said("1", "kely", "Which?", options), said("2", "owner", "Neither")] }), "1"), false);
  assert.equal(isOpen(post({ messages: [said("1", "kely", "Which?", { ...options, chosen: "a" })] }), "1"), false);

  const changes = [said("1", "kely", "One", change()), said("2", "kely", "Two", change())];
  assert.deepEqual(["1", "2"].map(id => isOpen(post({ canUndo: true, messages: changes }), id)), [false, true]);
  // With the second one taken back, the first is the latest again.
  assert.deepEqual(["1", "2"].map(id => isOpen(post({ canUndo: true, messages: [changes[0], said("2", "kely", "Two", change(true))] }), id)), [true, false]);
});

test("an ended offer and a page that did not open are not shown as true", () => {
  const thing = (claim: string, ends: string | null) => ({ kind: "offer" as const, claim, quote: claim, quoted: true, starts: null, ends });
  const source = { id: "s", brandId: "b", postId: null, url: "https://example.com/", title: "", checkedAt: at };
  assert.deepEqual(currentThings([
    { ...source, opened: true, things: [thing("ended", "2026-12-26"), thing("last day", "2026-12-27"), thing("open", null)] },
    { ...source, opened: false, things: [thing("unseen", null)] },
  ], "2026-12-27").map(item => item.claim), ["last day", "open"]);
});
