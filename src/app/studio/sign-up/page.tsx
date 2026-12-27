import { redirect } from "next/navigation";
import { AccountScreen } from "@/components/studio/onboarding/account";
import { GuestSignup } from "@/components/studio/onboarding/guest-signup";
import { Bar } from "@/components/studio/shell";
import { studioCodesEnabled, studioGuestEnabled, studioSignupEnabled } from "@/server/studio/env";
import { listBrands } from "@/server/studio/store";
import { studioUser } from "../session";

export const dynamic = "force-dynamic";

const siteParam = (value: string | string[] | undefined) => (typeof value === "string" && value.length <= 2000 ? value : null);

export default async function StudioSignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const site = siteParam(params.site);
  const user = await studioUser();
  if (user?.canRegister) {
    const brands = await listBrands(user.id);
    const selected = brands.find(brand => brand.id === params.brand) ?? brands[0];
    return (
      <div className="k-page access-page">
        <Bar home="/studio" />
        <main id="main" className="access-main">
          <GuestSignup brandId={selected?.id} brandName={selected?.name} form />
        </main>
      </div>
    );
  }
  if (user) redirect(site ? `/studio/brand/new?site=${encodeURIComponent(site)}` : "/studio");
  if (studioGuestEnabled()) redirect("/");
  if (studioCodesEnabled()) redirect(`/studio/sign-in${site ? `?site=${encodeURIComponent(site)}` : ""}`);
  return <AccountScreen mode="sign-up" site={site} signupEnabled={studioSignupEnabled()} />;
}
