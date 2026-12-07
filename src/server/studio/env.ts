export const DEFAULT_SPEND_CAP_USD = 7;

function cloudRuntime() {
  return process.env.KELY_RUNTIME === "cloud";
}

export function studioSignupEnabled() {
  return !cloudRuntime() && process.env.KELY_STUDIO_SIGNUP === "true";
}

/** Visitors get an anonymous account bound to a browser cookie instead of signing up. Works in the cloud too. */
export function studioGuestEnabled() {
  return process.env.KELY_STUDIO_GUEST === "true";
}

export function studioLive() {
  return process.env.KELY_STUDIO_LIVE === "true";
}

/** Image calls need their own switch on top of live text calls, so a live text session never draws a paid image by accident. */
export function studioImagesLive() {
  return studioLive() && process.env.KELY_STUDIO_IMAGES_LIVE === "true";
}

export function studioAssetRoot() {
  return process.env.KELY_STUDIO_ASSET_ROOT ?? ".local/studio-assets";
}

/** Where new asset bytes go: files under the asset root, or Postgres for hosts whose disk is wiped on restart. */
export function studioAssetStore(): "disk" | "db" {
  const raw = process.env.KELY_STUDIO_ASSET_STORE ?? "disk";
  if (raw !== "disk" && raw !== "db") throw new Error("KELY_STUDIO_ASSET_STORE must be disk or db.");
  return raw;
}

function megabytes(name: string): number | null {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number of megabytes.`);
  return Math.floor(value * 1024 * 1024);
}

/** Stored bytes one owner may hold across every asset kind; 40 MB by default in guest mode, otherwise unlimited. */
export function studioOwnerBytesCap(): number | null {
  return megabytes("KELY_STUDIO_OWNER_MAX_MB") ?? (process.env.KELY_STUDIO_GUEST === "true" ? 40 * 1024 * 1024 : null);
}

/** Stored bytes of all owners together, kept well under the database's size limit (Neon Free: 1 GB with September data). */
export function studioTotalBytesCap(): number {
  return megabytes("KELY_STUDIO_TOTAL_MAX_MB") ?? 600 * 1024 * 1024;
}

/** Site reading opens the site in the sandboxed browser unless switched to static fetch only. */
export function studioSiteRender() {
  return process.env.KELY_STUDIO_SITE_RENDER !== "false";
}

/**
 * Lets only the slide renderer start Chromium without its sandbox, for hosts that forbid user namespaces (a plain
 * Docker container does). Site reading has no such switch.
 */
export function studioRenderNoSandbox() {
  return process.env.KELY_STUDIO_RENDER_NO_SANDBOX === "true";
}

/** The environment Chromium starts with: none of the server's secrets. */
export function chromiumEnv(): Record<string, string> {
  const keep = ["PATH", "HOME", "TMPDIR", "LANG", "TZ", "FONTCONFIG_PATH", "FONTCONFIG_FILE"];
  return Object.fromEntries(keep.flatMap(name => process.env[name] === undefined ? [] : [[name, process.env[name]!]]));
}

export function studioSpendCapUsd() {
  const raw = process.env.KELY_STUDIO_SPEND_CAP_USD;
  if (raw === undefined || raw.trim() === "") return DEFAULT_SPEND_CAP_USD;
  const cap = Number(raw);
  if (!Number.isFinite(cap) || cap < 0) throw new Error("KELY_STUDIO_SPEND_CAP_USD must be a non-negative number.");
  return cap;
}

export const DEFAULT_GUEST_OWNER_CAP_USD = 0.5;

/** Unset means no ceiling per owner, except in guest mode, where one anonymous visitor must not be able to use the whole cap. */
export function studioOwnerCapUsd(): number | null {
  const raw = process.env.KELY_STUDIO_OWNER_CAP_USD;
  if (raw === undefined || raw.trim() === "") return studioGuestEnabled() ? DEFAULT_GUEST_OWNER_CAP_USD : null;
  const cap = Number(raw);
  if (!Number.isFinite(cap) || cap < 0) throw new Error("KELY_STUDIO_OWNER_CAP_USD must be a non-negative number.");
  return cap;
}
