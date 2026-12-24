import { redirect } from "next/navigation";
import { AccountScreen } from "@/components/studio/onboarding/account";
import { studioCodesEnabled, studioGuestEnabled, studioSignupEnabled } from "@/server/studio/env";
import { studioUser } from "../session";

export const dynamic = "force-dynamic";

const siteParam = (value: string | string[] | undefined) => (typeof value === "string" && value.length <= 2000 ? value : null);

export default async function StudioSignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const site = siteParam((await searchParams).site);
  if (await studioUser()) redirect(site ? `/studio/brand/new?site=${encodeURIComponent(site)}` : "/studio");
  // With guest access the landing's site field is the way in; there is no account to create.
  if (studioGuestEnabled()) redirect("/");
  if (studioCodesEnabled()) redirect(`/studio/sign-in${site ? `?site=${encodeURIComponent(site)}` : ""}`);
  return <AccountScreen mode="sign-up" site={site} signupEnabled={studioSignupEnabled()} />;
}
