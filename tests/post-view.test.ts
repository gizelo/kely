import { test } from "node:test";
import assert from "node:assert/strict";
import { fillGap } from "../src/components/studio/view";

test("skip drops an empty detail label but keeps other sentences", () => {
  const token = "[NEEDS: location]";
  assert.equal(fillGap("Join us.\n\nLocation: " + token, token, ""), "Join us.");
  assert.equal(fillGap("Location: " + token, token, "Kyiv"), "Location: Kyiv");
});
