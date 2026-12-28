import { Landing } from "../components/landing/landing";
import { studioGuestEnabled, studioCodesEnabled } from "../server/studio/env";
import { studioUser } from "./studio/session";

export const dynamic = "force-dynamic";

export default async function Page() {
  return <Landing guest={studioGuestEnabled()} entry={await studioUser() ? "workspace" : studioCodesEnabled() ? "code" : "email"} />;
}
