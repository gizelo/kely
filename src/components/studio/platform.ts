import { PLATFORMS, platformSchema, type Platform } from "../../shared/studio";

export const PLATFORM_OPTIONS = (Object.keys(PLATFORMS) as Platform[]).map(value => ({ value, label: PLATFORMS[value] }));

const KEY = "kely-platform";

/** The platform named on the landing waits in this browser until the first post; storage may be blocked, then it is lost. */
export function rememberPlatform(platform: Platform) {
  try { localStorage.setItem(KEY, platform); } catch { /* Blocked storage. */ }
}

export function rememberedPlatform(): Platform | null {
  try { return platformSchema.safeParse(localStorage.getItem(KEY)).data ?? null; } catch { return null; }
}
