import { PLATFORMS, type Platform } from "../../shared/studio";
import { PLATFORM_ICON } from "./icons";

export const PLATFORM_OPTIONS = (Object.keys(PLATFORMS) as Platform[]).map(value => ({ value, label: PLATFORMS[value], icon: PLATFORM_ICON[value] }));
