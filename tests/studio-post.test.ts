import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { AppError } from "../src/server/errors";
import type { ModelCall } from "../src/server/studio/openai";
import type { Brand, CritiqueSpan, PostJob } from "../src/shared/studio";
import { materialItems, sharedContext } from "../src/server/studio/post/material";
import { normalisedEditDistance } from "../src/server/studio/post/measure";
import { toSpans, withStyleSpans } from "../src/server/studio/post/pipeline";
import { applySpans, keepingLength } from "../src/server/studio/post/spans";

const span = (id: string, text: string, replacement: string | null): CritiqueSpan => ({
  id, text, type: "cliche", category: "filler_exposition", reason: "", closest_ref: "", found_in_draft: true, replacement, applied: false,
});

test("removing flagged spans leaves no stray spaces, blank lines or lowercase sentence starts", () => {
  const post = "First line.\n\nIt was not one bad caption. The old pipeline retold sites.\n\nThat was the problem.\n\nIn short, we rebuilt it.";
  const { text, spans } = applySpans(post, [
    span("S1", "It was not one bad caption.", ""),
    span("S2", "That was the problem.", ""),
    span("S3", "In short", ""),
  ]);
  assert.equal(text, "First line.\n\nThe old pipeline retold sites.\n\nWe rebuilt it.");
  assert.ok(spans.every(item => item.applied));
});

test("filler is cut only while the post stays long enough; other flags are always kept", () => {
  const post = "One two three four five. Six seven. Eight nine ten.";
  const flags = [span("S1", "Six seven.", null), span("S2", "Eight nine ten.", null), { ...span("S3", "One two three four five.", null), category: "unsupported" as const }];
  assert.deepEqual(keepingLength(post, flags, 7).map(item => [item.id, item.text]), [["S1", "Six seven."], ["S2", "One two three four five."]]);
});

test("a flag inside a longer one is joined to it, so neither problem is lost", () => {
  const sentence = "Because every master trained in Paris, you get the best cut in town.";
  const flag = (text: string, type: "cliche" | "unsupported", reason: string) => ({ text, type, category: type === "cliche" ? "hype_word" as const : "unsupported" as const, reason, closest_ref: "" });
  const spans = toSpans({ spans: [flag("trained in Paris", "unsupported", "Nobody said Paris."), flag(sentence, "cliche", "Empty praise.")] }, sentence);
  assert.deepEqual(spans.map(({ id, text, type, reason }) => [id, text, type, reason]), [["S1", sentence, "unsupported", "Empty praise. Nobody said Paris."]]);
});

test("a span not present verbatim is ignored and marked unapplied", () => {
  const { text, spans } = applySpans("We shipped it on Monday.", [span("S1", "shipped it on Tuesday", "launched"), span("S2", "on Monday", "this week")]);
  assert.equal(text, "We shipped it this week.");
  assert.deepEqual(spans.map(item => item.applied), [false, true]);
});

test("edit distance is word-level and normalised by the longer text", () => {
  assert.equal(normalisedEditDistance("We built it in May.", "We  built it\nin May."), 0);
  assert.equal(normalisedEditDistance("We built it in May.", "We built it in June."), 0.2);
  assert.equal(normalisedEditDistance("", "Anything new"), 1);
});

test("a company brand's text is checked for the first person, emoji and hashtags; quotes and placeholders are not its voice", () => {
  const company = { person: "company", emoji: "none", hashtags: "none", length: "medium" } as const;
  const text = [
    "I noticed that clients wait too long 🚀",
    "A client told us: \"I finally got my card.\" [NEEDS: how many I saw]",
    "We fixed it in two weeks, #1 in the region. #fintech",
  ].join("\n");
  const spans = withStyleSpans([], text, company, "en");
  assert.deepEqual(spans.map(span => [span.text, span.replacement]), [
    ["I noticed that clients wait too long 🚀", null],
    ["🚀", ""],
    ["#fintech", ""],
  ]);
  assert.equal(applySpans(text, spans).text.split("\n")[2], "We fixed it in two weeks, #1 in the region.");
  assert.deepEqual(withStyleSpans([], "Mir ist aufgefallen, dass Kunden warten. Wir haben das geändert.", company, "de").map(span => span.text), ["Mir ist aufgefallen, dass Kunden warten."]);
  assert.equal(withStyleSpans([], text, { ...company, person: "founder", emoji: "some", hashtags: "few" }, "en").length, 0);
  assert.deepEqual(withStyleSpans([], "We saw a friend sell USDT through P2P three times in one week. We help you pay a friend in seconds.", company, "en").map(span => span.text), ["We saw a friend sell USDT through P2P three times in one week."]);
});

test("an unavailable model is asked once more on the step's fallback; a request error is not", async () => {
  const { ModelUnavailable, withFallback } = await import("../src/server/studio/openai");
  const call: ModelCall<z.ZodType> = { step: "filter", model: "gpt-6-luna", fallback: "gpt-6.1-terra", effort: "low", maxOutputTokens: 10, messages: [], schema: z.object({}), ownerId: null, canned: () => ({}) };
  const asked: string[] = [];
  const answer = await withFallback(call, async attempt => {
    asked.push(attempt.model);
    if (attempt.model === "gpt-6-luna") throw new ModelUnavailable("The model provider returned HTTP 503.", 503);
    return attempt.note;
  });
  assert.deepEqual(asked, ["gpt-6-luna", "gpt-6.1-terra"]);
  assert.equal(answer, "fallback for gpt-6-luna (HTTP 503)");

  asked.length = 0;
  await assert.rejects(withFallback(call, async attempt => {
    asked.push(attempt.model);
    throw new AppError("model_http_error", "The model provider returned HTTP 400.", 502);
  }), /HTTP 400/u);
  assert.deepEqual(asked, ["gpt-6-luna"]);
});

test("older posts with required questions still need an answer before writing; the others can be skipped", async () => {
  const { unansweredRequired } = await import("../src/server/studio/post/handlers");
  const question = (id: string, required?: boolean) => ({ id, question: "q", purpose: "subject" as const, use: "u", ...(required ? { required } : {}) });
  const fresh = [question("Q1", true), question("Q2", true), question("Q3", true)];
  assert.deepEqual(unansweredRequired({ questions: fresh, answers: [{ questionId: "Q1", answer: "Cards" }, { questionId: "Q2", answer: "  " }] }).map(item => item.id), ["Q2", "Q3"]);
  assert.equal(unansweredRequired({ questions: [question("Q1"), question("Q2")], answers: [{ questionId: "Q1", answer: "", skipped: true }] }).length, 0);
});

test("an answer that finishes a sentence reaches the writer as the whole sentence", () => {
  const items = materialItems({
    idea: "Faster export.",
    questions: [
      { id: "Q1", question: "What changed?", opening: "The biggest change is that", purpose: "detail", use: "u" },
      { id: "Q2", question: "Who is it for?", purpose: "who_for", use: "u" },
    ],
    answers: [{ questionId: "Q1", answer: " export takes 4 seconds " }, { questionId: "Q2", answer: "Agencies" }],
  }, { facts: [] });
  assert.deepEqual(items.map(item => item.text), ["The biggest change is that export takes 4 seconds", "Agencies", "Faster export."]);
});

test("tappable answers survive only when their source text is really in the cited fact or the idea", async () => {
  const { groundedOptions } = await import("../src/server/studio/post/material");
  const facts = [
    { id: "F1", claim: "The card is funded from the Girex USDT balance.", quote: "Fund your card directly from your Girex USDT balance." },
    { id: "F2", claim: "Pay with Apple Pay or Google Pay.", quote: "Pay online or by phone with Apple Pay or Google Pay." },
  ];
  assert.deepEqual(groundedOptions([
    { label: "Aufladen vom USDT-Guthaben", source: "F1", source_text: "fund your card directly from your Girex USDT balance" },
    { label: "Zahlen mit Apple Pay", source: "f2", source_text: "Apple Pay or Google Pay" },
    { label: "5 % Cashback", source: "F2", source_text: "5% cashback" },
    { label: "Virtuelle Karte", source: "F9", source_text: "virtual card" },
    { label: "Karten", source: "idea", source_text: "karten" },
  ], facts, "Neue Funktion für Karten"), ["Aufladen vom USDT-Guthaben", "Zahlen mit Apple Pay", "Karten"]);
});

test("a replacement that already carries the next words does not repeat them", () => {
  const post = "That litter marked the beginning of a new chapter in my life with Labradors. Vasilisa stayed.";
  const { text } = applySpans(post, [span("S1", "marked the beginning of a new chapter", "brought Vasilisa, the puppy I kept, into my life with Labradors")]);
  assert.equal(text, "That litter brought Vasilisa, the puppy I kept, into my life with Labradors. Vasilisa stayed.");
  assert.equal(applySpans("We grew fast in 2024. Then we hired.", [span("S1", "grew fast", "grew by a third")]).text, "We grew by a third in 2024. Then we hired.");
});

test("the material names no kind of post until one is decided, so the stored default cannot sway the decision", () => {
  const brand = { name: "Acme", website: "", language: "en", facts: [], brief: null, examples: [], style: null } as unknown as Brand;
  const context = (job: PostJob | null) => sharedContext({ brand, post: { platform: "linkedin", job, idea: "We launched a card.", questions: [], answers: [] }, withInterview: false });
  assert.doesNotMatch(context(null), /Post job/u);
  assert.match(context("launch"), /Post job: launch/u);
});
