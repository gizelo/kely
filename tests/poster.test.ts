import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { PosterLine } from "../src/shared/studio";
import { asSlide, layPhoto, pasteChange, photoInPlace, photoLayout, placeLogo, samplePainting, sampleReading } from "../src/server/studio/visual/poster-pixels";
import { compareWords, lineIssue, type PosterReading, type ReadLine } from "../src/server/studio/visual/poster-words";
import { FALLBACK_KIT } from "../src/server/studio/visual/tokens";

const read = (texts: (string | Partial<ReadLine>)[], photo: string[] = []): PosterReading => ({
  photo, lines: texts.map(item => ({ text: "", box: [10, 10, 90, 20], on: "poster", hard_to_read: false, misdrawn: false, ...(typeof item === "string" ? { text: item } : item) })),
});
const lines = (...texts: string[]): PosterLine[] => texts.map((text, index) => ({ role: index ? "support" : "headline", text }));

test("a painted line may be set in its own way, but not with other letters, digits or signs", () => {
  const expected = ["Кава з собою", "€1,250 until 4 January"];
  assert.deepEqual(compareWords(expected, read(["КАВА", "з собою!", "€1 250", "until 4 January"])), { missing: [], extra: [] });
  assert.deepEqual(compareWords(expected, read(["Кава з собю", "€1,250 until 4 January"])).missing, ["Кава з собою"]);
  assert.deepEqual(compareWords(expected, read(["Кава з собою", "€1,250 until 14 January"])).missing, ["€1,250 until 4 January"]);
  assert.deepEqual(compareWords(expected, read(["Кава з собою", "1,250 until 4 January"])).missing, ["€1,250 until 4 January"]);
});

test("a number belongs to its own words: prices that changed places are found", () => {
  const menu = ["Small bowl 12 €", "Large bowl 15 €"];
  assert.deepEqual(compareWords(menu, read(["Small bowl", "12 €", "Large bowl", "15 €"])), { missing: [], extra: [] });
  assert.deepEqual(compareWords(menu, read(["Small bowl", "15 €", "Large bowl", "12 €"])).missing.toSorted(), menu.toSorted());
  assert.deepEqual(compareWords(["Large bowl 15 €"], read(["15 €", "Large bowl"])).missing, ["Large bowl 15 €"]);
  const apart = ["Small bowl", "12 €", "Large bowl", "15 €"];
  assert.deepEqual(compareWords(apart, read(["Small bowl", "Large bowl", "12 €", "15 €"])).missing, []);
  assert.deepEqual(compareWords(apart, read(["Small bowl", "15 €", "Large bowl", "12 €"])).missing, ["12 €", "15 €"]);
  assert.deepEqual(compareWords(apart, read(["Large bowl", "12 €", "Small bowl", "15 €"])).missing, ["12 €", "15 €"]);
});

test("words nobody asked for are found, except those on the real product", () => {
  const label = { text: "Arabica 250 g", on: "object" as const };
  assert.deepEqual(compareWords(["Fresh roast"], read(["Fresh roast", "Shop now"])).extra, ["Shop now"]);
  assert.deepEqual(compareWords(["Fresh roast"], read(["Fresh roast", label])).extra, ["Arabica 250 g"]);
  assert.deepEqual(compareWords(["Fresh roast"], read(["Fresh roast", label], ["ARABICA", "250 g"])).extra, []);
  assert.deepEqual(compareWords(["Fresh roast"], read(["Fresh roast", { text: "-50%", on: "object" }], ["Arabica"])).extra, ["-50%"]);
});

test("a line takes its numbers, dates and addresses from the caption", () => {
  const caption = "From 3 to 5 March every lamp is 20% off, from €49. See lampa.example.";
  for (const fine of ["20% off every lamp", "From €49", "3–5 March", "lampa.example"]) assert.equal(lineIssue(fine, caption, "en"), null, fine);
  for (const invented of ["30% off", "From $49", "3–6 March", "5 April", "Until Friday", "other.example", "Save [NEEDS amount]"]) assert.ok(lineIssue(invented, caption, "en"), invented);
});

const pixels = async (picture: Buffer) => sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true });

test("a reworded line changes nothing outside its own place", async () => {
  const before = await asSlide(await samplePainting(lines("Winter sale", "Until 4 January"), FALLBACK_KIT.colors, null));
  const edited = await asSlide(await samplePainting(lines("Winter sale", "Until 5 January"), FALLBACK_KIT.colors, null));
  const place = sampleReading(lines("Winter sale", "Until 4 January"))[1].box;
  // The model answers with every pixel a little different.
  const drifted = await sharp(edited).modulate({ brightness: 1.01 }).png().toBuffer();
  const pasted = await pasteChange(before, drifted, [place]);
  assert.ok(pasted);
  const [a, b] = [await pixels(before), await pixels(pasted)];
  const { width, height } = a.info;
  let inside = 0;
  let outside = 0;
  for (let at = 0; at < a.data.length; at += 3) {
    if (a.data[at] === b.data[at] && a.data[at + 1] === b.data[at + 1] && a.data[at + 2] === b.data[at + 2]) continue;
    const x = (at / 3 % width) / width * 100;
    const y = Math.floor(at / 3 / width) / height * 100;
    if (x > place[0] - 8 && x < place[2] + 8 && y > place[1] - 6 && y < place[3] + 6) inside += 1; else outside += 1;
  }
  assert.equal(outside, 0);
  assert.ok(inside > 50);
});

test("a person's photo keeps its own pixels on a painted slide, and a copy painted elsewhere is noticed", async () => {
  const face = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#cdb"/><circle cx="300" cy="280" r="150" fill="#a65"/><rect x="120" y="450" width="360" height="350" fill="#235"/></svg>');
  const photo = await sharp(face).jpeg().toBuffer();
  const { picture, area } = await photoLayout(photo);
  const painted = await sharp(picture).modulate({ brightness: 1.06 }).blur(1.5).png().toBuffer();
  assert.equal(await photoInPlace(painted, photo), true);
  assert.equal(await photoInPlace(await sharp(picture).flop().png().toBuffer(), photo), false);
  const wide = await photoLayout(await sharp({ create: { width: 1600, height: 800, channels: 3, background: "#987" } }).png().toBuffer());
  assert.ok(Math.abs((100 - wide.area[1]) * 13.5 - 540) < 20, "a wide photo is shown whole");
  const laid = await layPhoto(painted, photo);
  const inside = { left: Math.ceil(area[0] * 10.8), top: Math.ceil(area[1] * 13.5), width: 400, height: 700 };
  const cut = (from: Buffer) => sharp(from).extract(inside).removeAlpha().raw().toBuffer();
  assert.ok((await cut(laid)).equals(await cut(picture)));
});

test("a logo that would drown in the painting gets a plate, one that stands out does not", async () => {
  const mark = (fill: string) => ({ contentType: "image/svg+xml", bytes: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><rect width="200" height="60" rx="8" fill="${fill}"/></svg>`) });
  const dark = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: "#141414" } }).png().toBuffer();
  const lightPixels = async (logo: Buffer) => { const { data } = await pixels(logo); let count = 0; for (let at = 0; at < data.length; at += 3) if (data[at] > 150) count += 1; return count; };
  const drowned = await placeLogo(dark, mark("#1a1a1a"), FALLBACK_KIT.colors, []);
  const clear = await placeLogo(dark, mark("#ffffff"), FALLBACK_KIT.colors, []);
  assert.ok(drowned && clear);
  assert.ok(await lightPixels(drowned) > 5000);
  const { data, info } = await sharp(clear).trim({ background: "#141414", threshold: 20 }).toBuffer({ resolveWithObject: true });
  assert.ok(data.length && Math.abs(info.width / info.height - 200 / 60) < 0.2);
  assert.equal(await placeLogo(dark, mark("#ffffff"), FALLBACK_KIT.colors, [[0, 0, 100, 100]]), null);
});
