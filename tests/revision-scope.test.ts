import { test } from "node:test";
import assert from "node:assert/strict";
import { revisionScope } from "../src/components/studio/post/revision-scope";

test("the visible slide is a fallback and prices are not slide ranges", () => {
  assert.equal(revisionScope("Shorten the headline", "2", 3)?.index, 2);
  assert.equal(revisionScope("На слайде 2 замени цену на 10–20", "0", 3)?.index, 1);
  assert.equal(revisionScope("Change the first slide", "2", 3)?.index, 0);
  assert.equal(revisionScope("На втором слайде убери текст", "0", 3)?.index, 1);
  assert.equal(revisionScope("Change slide 8", "0", 3), null);
});
test("preserves requests for more than one slide", () => {
  for (const text of ["slide 1 and slide 2", "slides 1–3", "on every slide", "на всех слайдах"]) {
    assert.equal(revisionScope(text, "1", 3)?.request, text);
  }
});

import { fillGap } from "../src/components/studio/view";
test("skip drops an empty detail label but keeps other sentences", () => {
  const token = "[NEEDS: location]";
  assert.equal(fillGap("Join us.\n\nLocation: " + token, token, ""), "Join us.");
  assert.equal(fillGap("Location: " + token, token, "Kyiv"), "Location: Kyiv");
});
