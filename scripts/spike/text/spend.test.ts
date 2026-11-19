import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { LedgerEntry } from "./spend";
import { SpendLedger, SpendRefused } from "./spend";

const entry = (cost: number): LedgerEntry => ({
  time: new Date().toISOString(), run: "r", case: "c", step: "s", model: "gpt-6-luna", status: "completed",
  http_status: 200, response_id: "resp", usage: null, cost_usd: cost, cost_uncertain: false, note: "",
});

test("spend guard accumulates across runs and refuses a call whose worst case would cross the cap", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kely-spend-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "ledger.json");

  const first = new SpendLedger(path, 1);
  first.settle(first.reserve(0.5, "a"), entry(0.4));

  const second = new SpendLedger(path, 1);
  assert.equal(second.totalUsd(), 0.4);
  const inFlight = second.reserve(0.5, "b");
  assert.throws(() => second.reserve(0.2, "c"), SpendRefused);
  second.settle(inFlight, entry(0.5));

  const third = new SpendLedger(path, 1);
  assert.equal(third.entries().length, 2);
  assert.throws(() => third.reserve(0.11, "d"), SpendRefused);
  third.reserve(0.05, "e");
});
