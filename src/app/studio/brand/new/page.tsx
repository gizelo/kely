import { redirect } from "next/navigation";
import { SiteStep } from "@/components/studio/onboarding/site-step";
import { StudioShell } from "@/components/studio/shell";
import { normaliseSite, siteHost } from "@/components/studio/view";
import { currentBrand, listBrands } from "@/server/studio/store";
import { requireStudioUser } from "../../session";

export const dynamic = "force-dynamic";

export default async function StudioNewBrandPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireStudioUser();
  // One brand per account in the interface: an existing brand opens instead of a second one.
  const existing = currentBrand(await listBrands(user.id));
  const param = (await searchParams).site;
  const site = typeof param === "string" ? param.slice(0, 2000) : "";
  if (existing) {
    const asked = siteHost(normaliseSite(site) ?? "");
    redirect(`/studio/brand/${existing.id}${asked && asked !== siteHost(existing.website) ? `?asked=${encodeURIComponent(asked)}` : ""}`);
  }
  return (
    <StudioShell user={user}>
      <main id="main" className="k-main" tabIndex={-1}><SiteStep initialSite={site} /></main>
    </StudioShell>
  );
}
