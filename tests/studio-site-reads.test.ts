import assert from "node:assert/strict";
import { test } from "node:test";
import { Slots } from "../src/server/studio/brand/net";

test("a site read waits its turn, and a waiter that gives up never takes the slot from the next one", async () => {
  const reads = new Slots(1);
  const first = await reads.acquire();
  assert.ok(first);
  assert.equal(await reads.acquire(20), null);
  const next = reads.acquire(1_000);
  first();
  first();
  assert.ok(await next);
  assert.equal(await reads.acquire(20), null, "a second release must not free a slot twice");
});
