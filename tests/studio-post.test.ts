import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { AppError } from "../src/server/errors";
import type { ModelCall } from "../src/server/studio/openai";
import type { Brand, CritiqueSpan, PostJob } from "../src/shared/studio";
import { materialItems, sharedContext } from "../src/server/studio/post/material";
import { normalisedEditDistance } from "../src/server/studio/post/measure";
import { toSpans, withStyleSpans } from "../src/server/studio/post/pipeline";
import { applySpans, withFixes } from "../src/server/studio/post/spans";

const span = (id: string, text: string, replacement: string | null): CritiqueSpan => ({
  id, text, type: "cliche", category: "vague_claim", reason: "", closest_ref: "", found_in_draft: true, replacement, applied: false,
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

test("a fix takes in the sentence that leans on the flagged words; one that cannot be placed leaves its flag open", () => {
  const post = "Your bread rests a full day. Before that we mill the rye. It is the best in town. We won in 2019.";
  const flags = [span("S1", "a full day", null), span("S2", "the best in town", null), { ...span("S3", "We won in 2019.", null), type: "unsupported" as const }];
  const fixed = withFixes(post, flags, [
    { span_ids: ["S1"], passage: "Your bread rests a full day. Before that we mill the rye.", replacement: "We mill the rye, then the bread rests." },
    { span_ids: ["S2"], passage: "It is the best in town.", replacement: "It is the best in town." },
    { span_ids: ["S3"], passage: "We have won in 2019.", replacement: "" },
  ]);
  const { text, spans } = applySpans(post, fixed);
  assert.equal(text, "We mill the rye, then the bread rests. It is the best in town. We won in 2019.");
  assert.deepEqual(spans.map(item => [item.id, item.applied, item.replacement === null]), [["S1", true, false], ["S2", false, false], ["S3", false, true]]);
});

test("a claim is settled only by a fix that names it and changes the words", () => {
  const post = "Our seamless ordering has served 5,000 bakeries since 2019.";
  const flags = [span("S1", "seamless", null), { ...span("S2", "5,000 bakeries", null), type: "unsupported" as const, category: "unsupported" as const }];
  const after = (...fixes: { span_ids: string[]; replacement: string }[]) => withFixes(post, flags, fixes.map(fix => ({ ...fix, passage: post })));
  const open = (spans: typeof flags) => spans.filter(item => item.replacement === null).map(item => item.id);
  assert.deepEqual(open(after({ span_ids: ["S1"], replacement: "Our ordering has served 5,000 bakeries since 2019." })), ["S2"]);
  assert.deepEqual(open(after({ span_ids: ["S1", "S2"], replacement: "Our ordering has served 5,000 bakeries since 2019." })), ["S2"]);
  const both = after({ span_ids: ["S1"], replacement: post }, { span_ids: ["S2"], replacement: "Bakeries order with us since 2019." });
  assert.equal(applySpans(post, both).text, "Bakeries order with us since 2019.");
});

test("a rewritten sentence never eats the start of the next one", () => {
  const { text, spans } = applySpans("We are simply the best. We bake with rye flour from 5,000 farms.", [span("S1", "We are simply the best.", "This is why we bake with rye."), span("S2", "We bake with rye flour from 5,000 farms.", "We bake with rye flour.")]);
  assert.equal(text, "This is why we bake with rye. We bake with rye flour.");
  assert.ok(spans.every(item => item.applied));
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
