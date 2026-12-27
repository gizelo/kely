import { PLATFORMS, type Platform } from "../../shared/studio";

export const PLATFORM_OPTIONS = (Object.keys(PLATFORMS) as Platform[]).map(value => ({ value, label: PLATFORMS[value] }));

/** One shared post. An explicit destination wins over this business’s last choice. */
export function channelFor(idea: string, last: Platform | null): Platform {
  const instagram = /(?<!\p{L})(?:instagram|insta|инстаграм[ае]?|інстаграм[іу]?)(?!\p{L})/iu.test(idea);
  const linkedin = /(?<!\p{L})(?:linked\s?in|линкедин[ае]?|лінкедін[іу]?)(?!\p{L})/iu.test(idea);
  if (instagram !== linkedin) return instagram ? "instagram" : "linkedin";
  return last ?? "instagram";
}
