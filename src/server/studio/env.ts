export const DEFAULT_SPEND_CAP_USD = 7;

function cloudRuntime() {
  return process.env.KELY_RUNTIME === "cloud";
}

export function studioSignupEnabled() {
  return !cloudRuntime() && process.env.KELY_STUDIO_SIGNUP === "true";
}

export function studioLive() {
  return process.env.KELY_STUDIO_LIVE === "true";
}

export function studioSpendCapUsd() {
  const raw = process.env.KELY_STUDIO_SPEND_CAP_USD;
  if (raw === undefined || raw.trim() === "") return DEFAULT_SPEND_CAP_USD;
  const cap = Number(raw);
  if (!Number.isFinite(cap) || cap < 0) throw new Error("KELY_STUDIO_SPEND_CAP_USD must be a non-negative number.");
  return cap;
}
