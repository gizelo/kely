import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import type { MessageCard, PageSource } from "../src/shared/studio";
import { staleNumbers } from "../src/server/studio/assistant/numbers";
import { readyText } from "../src/server/studio/assistant/make";
import { knownAddress, openChoice, questionsSinceBrief, saidByOwner, saysAll, settled, unsupportedPoint, withCurrent } from "../src/server/studio/assistant/rules";
import { saidIn } from "../src/server/studio/assistant/state";
import type { MessageContext, StoredMessage } from "../src/server/studio/conversation-store";

const message = (author: "owner" | "kely", text: string, context: MessageContext = {}, card: MessageCard | null = null): StoredMessage =>
  ({ id: randomUUID(), author, text, assetIds: [], context, card, handled: true, createdAt: new Date().toISOString() }) as StoredMessage;
const source = (over: Partial<PageSource> & Pick<PageSource, "things">): PageSource => ({ url: "https://salon.example/offers", title: "Offers", opened: true, checkedAt: "2026-12-27T09:00:00.000Z", ...over }) as PageSource;
const offer = (claim: string, ends: string | null) => ({ kind: "offer" as const, claim, quote: claim, quoted: true, starts: null, ends });

test("a number in a point has to come from the owner or from a page that opened and still holds", () => {
  const evidence = { owner: ["A cut is 35 € until 31.12."], sources: [source({ things: [offer("Colour 20% off", null), offer("Beard trim 15 €", "2026-11-30")] })], read: ["Open since 2009"], facts: ["We have 4 chairs", "Shave 25 €"], today: "2026-12-27" };
  for (const fine of ["Cut for 35 € until 31 December", "Colour is 20% off", "Open since 2009", "4 chairs", "A warm welcome"]) assert.equal(unsupportedPoint(fine, evidence), null, fine);
  assert.match(unsupportedPoint("Beard trim 15 €", evidence)!, /ended on 2026-11-30/u);
  assert.match(unsupportedPoint("Shave 25 €", evidence)!, /Nobody said 25/u);
  assert.match(unsupportedPoint("Colour 20% off", { ...evidence, sources: [source({ opened: false, things: evidence.sources[0].things })] })!, /Nobody said 20/u);
});

test("a step the owner has to ask for needs their own words", () => {
  assert.ok(saidByOwner("make the post", ["Good. Make the post, please"]));
  assert.ok(!saidByOwner("publish it now", ["Good. Make the post, please"]));
  assert.ok(!saidByOwner("", ["Good"]));
});

test("only an address from the owner or from what was read is opened, and never one that merely looks like it", () => {
  assert.equal(knownAddress("https://salon.example/offers/", ["See salon.example/offers."], []), "https://salon.example/offers");
  assert.equal(knownAddress("https://www.salon.example/menu", [], ["https://salon.example/menu"]), "https://salon.example/menu");
  assert.equal(knownAddress("https://salon.example/offers?to=evil", ["See salon.example/offers"], []), null);
  assert.equal(knownAddress("https://salon.example.evil.test/", ["salon.example"], []), null);
});

test("questions count from the last brief, and an open choice is closed by a press or by words", () => {
  const conflict: MessageCard = { kind: "conflict", about: "Price", owner: "40 €", page: "35 €", url: "https://salon.example/" };
  const asked = [message("kely", "Which?", { asked: true }), message("owner", "The cut"), message("kely", "Since when?", { asked: true })];
  assert.equal(questionsSinceBrief(asked), 2);
  assert.equal(questionsSinceBrief([...asked, message("kely", "", {}, { kind: "brief", title: "Cut", points: [], assetIds: [] })]), 0);
  assert.ok(openChoice([message("kely", "Which is right?", {}, conflict)]));
  assert.equal(openChoice([message("kely", "Which is right?", {}, conflict), message("owner", "Mine")]), null);
  assert.equal(openChoice([message("kely", "Which is right?", {}, settled(conflict, "page")!)]), null);
  assert.equal(settled(conflict, "make"), null);
});

test("the choice on a card reaches the writer as a fact, and a press that only starts work does not", () => {
  const conflict = message("kely", "Which is right?", {}, { kind: "conflict", about: "Price", owner: "40 €", page: "35 €", url: "https://salon.example/", chosen: "page" });
  const brief = message("kely", "From this:", {}, { kind: "brief", title: "Cut", points: [], assetIds: [], chosen: "make" });
  const said = saidIn([
    message("owner", "A new cut"), message("kely", "For whom?", { asked: true }), message("owner", "For men"),
    conflict, message("owner", "35 €", { press: { messageId: conflict.id, value: "page" } }), brief, message("owner", "Make the post", { press: { messageId: brief.id, value: "make" } }),
  ], "A new cut");
  assert.deepEqual(said, [{ text: "For men", asked: "For whom?" }, { text: 'Price: use "35 €".', asked: null }]);
});

test("a replaced price is found where it still stands, however it is written", () => {
  assert.deepEqual(staleNumbers("Cut 1 200,00 UAH, 30 min", "Cut 1300 UAH, 30 min", ["Only 1,200", "30 min"]), ["1200"]);
  assert.deepEqual(staleNumbers("Cut 35 €", "Cut 40 €", ["Cut 40 €"]), []);
});

test("a finished post says what was not checked and what was not found", () => {
  const text = readyText({ platform: "instagram" }, { sources: [source({ things: [offer("20% off", null)] }), source({ url: "https://salon.example/menu", opened: false, things: [] })], missing: "the red chair", notes: ["product_differs"] });
  assert.match(text, /against salon\.example\./u);
  assert.match(text, /https:\/\/salon\.example\/menu did not open/u);
  assert.match(text, /no real photo of the red chair/u);
  assert.match(text, /differs a little from the real photo/u);
});

test("only a page that opened and says every number itself backs a value", () => {
  const prices = source({ things: [offer("Cut 35 €", null)] });
  assert.ok(saysAll("Cut 35 €", prices, [], "2026-12-27"));
  assert.ok(!saysAll("Cut 40 €", prices, [], "2026-12-27"));
  assert.ok(!saysAll("Cut 35 €, 30 minutes", prices, [], "2026-12-27"));
  assert.ok(!saysAll("Cut 35 €", { ...prices, opened: false }, [], "2026-12-27"));
});

test("what the pages say now takes the place of agreed points they no longer support", () => {
  const url = "https://salon.example/offers";
  const before = [source({ things: [offer("Cut 35 €", null), offer("Colour 20% off", "2026-12-20")] })];
  const now = [source({ things: [offer("Cut 40 €", null), offer("Colour 20% off", "2026-12-20"), { ...offer("A cut takes 35 minutes", null), kind: "detail" }] })];
  const points = [{ text: "A men's cut for 35 €", url }, { text: "Colour is 20% off", url }, { text: "We have 4 chairs", url: null }];
  assert.deepEqual(withCurrent(points, before, now, "2026-12-27").map(point => point.text), ["We have 4 chairs", "Cut 40 €"]);
  assert.deepEqual(withCurrent(points, before, [{ ...now[0], opened: false, things: [] }], "2026-12-27").map(point => point.text), ["We have 4 chairs"]);
});
