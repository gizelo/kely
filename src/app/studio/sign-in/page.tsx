import { redirect } from "next/navigation";
import { AccountScreen } from "@/components/studio/onboarding/account";
import { CodeScreen } from "@/components/studio/onboarding/code";
import { studioCodesEnabled, studioGuestEnabled, studioSignupEnabled } from "@/server/studio/env";
import { studioUser } from "../session";

export const dynamic = "force-dynamic";

const siteParam = (value: string | string[] | undefined) => (typeof value === "string" && value.length <= 2000 ? value : null);

export default async function StudioSignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const site = siteParam((await searchParams).site);
  const user = await studioUser();
  if (user && !user.canRegister) redirect(site ? `/studio/brand/new?site=${encodeURIComponent(site)}` : "/studio");
  if (studioCodesEnabled()) return <CodeScreen site={site} />;
  return <AccountScreen mode="sign-in" site={site} signupEnabled={studioSignupEnabled()} guest={studioGuestEnabled()} leavingWork={Boolean(user)} />;
}
