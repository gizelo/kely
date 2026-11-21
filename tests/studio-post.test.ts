import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { AppError } from "../src/server/errors";
import type { ModelCall } from "../src/server/studio/openai";
import type { Angle, AngleForm, CritiqueSpan } from "../src/shared/studio";
import { normalisedEditDistance } from "../src/server/studio/post/measure";
import { selectAngles } from "../src/server/studio/post/select";
import { withStyleSpans } from "../src/server/studio/post/pipeline";
import { applySpans } from "../src/server/studio/post/spans";

const check = { specific: true, specific_reason: "", grounded: true, grounded_reason: "", duplicate: false, duplicate_of: "", duplicate_reason: "" };
const angle = (id: string, ref_id: string, form: AngleForm, passed = true): Angle => ({
  id, idea: id, hook: id, ref_id, ref_quote: "q", takeaway: "t", missing: "", check: { ...check, specific: passed }, passed, kept: false, keep_note: "", form,
});
const purposes: Record<string, string> = { I1: "what_happened", I2: "result", I3: "number", I4: "what_went_wrong" };
const purposeOf = (ref: string) => purposes[ref] ?? "fact";

test("angle selection spreads across answers and purposes instead of taking the first three that passed", () => {
  const angles = [angle("A1", "I1", "story"), angle("A2", "I1", "steps"), angle("A3", "I1", "opinion"), angle("A4", "F1", "story"), angle("A5", "I3", "result_first"), angle("A6", "I2", "detail_zoom")];
  const { kept } = selectAngles(angles, purposeOf);
  assert.deepEqual(kept.map(item => item.ref_id), ["I1", "I3", "I2"]);
  assert.match(kept[1].keep_note, /^slot 2: passed; new item I3, new form result_first, new purpose number/u);
});

test("angle selection fills missing slots with non-specific angles and says so", () => {
  const angles = [angle("A1", "I1", "story"), angle("A2", "I2", "steps", false), angle("A3", "I1", "opinion")];
  const { kept, angles: marked } = selectAngles(angles, purposeOf);
  assert.deepEqual(kept.map(item => item.id), ["A1", "A3", "A2"]);
  assert.match(marked.find(item => item.id === "A2")!.keep_note, /FAILED the specificity check/u);
});

test("an angle on a used item in a used form is a near copy and is left out, even if the set stays short", () => {
  const { kept } = selectAngles([angle("A1", "I1", "story"), angle("A2", "I1", "story"), angle("A3", "I2", "story")], purposeOf);
  assert.deepEqual(kept.map(item => item.id), ["A1", "A3"]);
});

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
  assert.deepEqual(withStyleSpans([], "Я заметил, что клиенты ждут. Мы это исправили.", company, "ru").map(span => span.text), ["Я заметил, что клиенты ждут."]);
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

test("required questions need a non-empty answer before writing; older questions can still be skipped", async () => {
  const { unansweredRequired } = await import("../src/server/studio/post/handlers");
  const question = (id: string, required?: boolean) => ({ id, question: "q", purpose: "subject" as const, use: "u", ...(required ? { required } : {}) });
  const fresh = [question("Q1", true), question("Q2", true), question("Q3", true)];
  assert.deepEqual(unansweredRequired({ questions: fresh, answers: [{ questionId: "Q1", answer: "Cards" }, { questionId: "Q2", answer: "  " }] }).map(item => item.id), ["Q2", "Q3"]);
  assert.equal(unansweredRequired({ questions: [question("Q1"), question("Q2")], answers: [{ questionId: "Q1", answer: "", skipped: true }] }).length, 0);
});

test("tappable answers survive only when their source text is really in the cited fact or the idea", async () => {
  const { groundedOptions } = await import("../src/server/studio/post/material");
  const facts = [
    { id: "F1", claim: "The card is funded from the Girex USDT balance.", quote: "Fund your card directly from your Girex USDT balance." },
    { id: "F2", claim: "Pay with Apple Pay or Google Pay.", quote: "Pay online or by phone with Apple Pay or Google Pay." },
  ];
  assert.deepEqual(groundedOptions([
    { label: "Пополнение с баланса USDT", source: "F1", source_text: "fund your card directly from your Girex USDT balance" },
    { label: "Оплата через Apple Pay", source: "f2", source_text: "Apple Pay or Google Pay" },
    { label: "Кэшбэк 5%", source: "F2", source_text: "5% cashback" },
    { label: "Виртуальная карта", source: "F9", source_text: "virtual card" },
    { label: "Карты", source: "idea", source_text: "карт" },
  ], facts, "Фича с картами"), ["Пополнение с баланса USDT", "Оплата через Apple Pay", "Карты"]);
});

test("a variant keeps its form label only when it is built that way", async () => {
  const { formHeld } = await import("../src/server/studio/post/select");
  assert.equal(formHeld("steps", "Do this.\n1. Create a card.\n2. Fund it.\n3. Pay.", "steps"), "steps");
  assert.equal(formHeld("steps", "Create a card. Fund it. Pay with your phone.", "steps"), undefined);
  assert.equal(formHeld("story", "Text", "result_first"), undefined);
  assert.equal(formHeld("story", "Text", "story"), "story");
});

test("a replacement that already carries the next words does not repeat them", () => {
  const post = "That litter marked the beginning of a new chapter in my life with Labradors. Vasilisa stayed.";
  const { text } = applySpans(post, [span("S1", "marked the beginning of a new chapter", "brought Vasilisa, the puppy I kept, into my life with Labradors")]);
  assert.equal(text, "That litter brought Vasilisa, the puppy I kept, into my life with Labradors. Vasilisa stayed.");
  assert.equal(applySpans("We grew fast in 2024. Then we hired.", [span("S1", "grew fast", "grew by a third")]).text, "We grew by a third in 2024. Then we hired.");
});
