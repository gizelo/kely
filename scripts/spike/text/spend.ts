import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Model, Usage } from "./pricing";
import { formatUsd } from "./pricing";

export const DEFAULT_LEDGER_PATH = resolve(process.cwd(), ".local/spike-spend.json");
export const DEFAULT_CAP_USD = 7;

export type LedgerEntry = {
  time: string;
  run: string;
  case: string;
  step: string;
  model: Model;
  status: "completed" | "incomplete" | "refused" | "http_error" | "network_error";
  http_status: number | null;
  response_id: string | null;
  usage: Usage | null;
  cost_usd: number;
  // true when the provider may have billed but returned no usage; cost_usd then holds the worst case
  cost_uncertain: boolean;
  note: string;
};

type LedgerFile = { version: 1; entries: LedgerEntry[] };

export class SpendRefused extends Error {}

export function capFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.KELY_SPEND_CAP_USD;
  if (raw === undefined || raw.trim() === "") return DEFAULT_CAP_USD;
  const cap = Number(raw);
  if (!Number.isFinite(cap) || cap < 0) throw new Error(`KELY_SPEND_CAP_USD must be a non-negative number, got "${raw}".`);
  return cap;
}

// File I/O is synchronous on purpose: within one process every read-check-write
// runs without interleaving, so parallel draft calls cannot both pass the guard
// on a stale total.
export class SpendLedger {
  private reserved = new Map<number, number>();
  private nextReservation = 1;

  constructor(readonly path: string = DEFAULT_LEDGER_PATH, readonly capUsd: number = capFromEnv()) {}

  private read(): LedgerFile {
    let raw: string;
    try {
      raw = readFileSync(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, entries: [] };
      throw error;
    }
    const parsed = JSON.parse(raw) as LedgerFile;
    if (parsed.version !== 1 || !Array.isArray(parsed.entries)) throw new Error(`Spend ledger ${this.path} has an unknown format; refusing to continue.`);
    return parsed;
  }

  entries(): LedgerEntry[] {
    return this.read().entries;
  }

  totalUsd(): number {
    return this.read().entries.reduce((sum, entry) => sum + entry.cost_usd, 0);
  }

  private reservedUsd(): number {
    let sum = 0;
    for (const value of this.reserved.values()) sum += value;
    return sum;
  }

  reserve(worstCaseUsd: number, label: string): number {
    const spent = this.totalUsd();
    const pending = this.reservedUsd();
    if (spent + pending + worstCaseUsd > this.capUsd) {
      throw new SpendRefused(`Refused ${label}: spent ${formatUsd(spent)} + in flight ${formatUsd(pending)} + this call's worst case ${formatUsd(worstCaseUsd)} exceeds the cap ${formatUsd(this.capUsd)} (KELY_SPEND_CAP_USD).`);
    }
    const id = this.nextReservation++;
    this.reserved.set(id, worstCaseUsd);
    return id;
  }

  settle(reservation: number, entry: LedgerEntry): void {
    const file = this.read();
    file.entries.push(entry);
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(file, null, 2)}\n`);
    renameSync(temporary, this.path);
    this.reserved.delete(reservation);
  }
}
