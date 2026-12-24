import { redirect } from "next/navigation";
import { SiteStep } from "@/components/studio/onboarding/site-step";
import { StudioShell } from "@/components/studio/shell";
import { listBrands } from "@/server/studio/store";
import { requireStudioUser } from "../../session";

export const dynamic = "force-dynamic";

export default async function StudioNewBrandPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireStudioUser();
  // One brand per account in the interface: an existing brand opens instead of a second one.
  const [existing] = await listBrands(user.id);
  if (existing) redirect(`/studio/brand/${existing.id}`);
  const site = (await searchParams).site;
  return (
    <StudioShell user={user}>
      <main id="main" className="k-main" tabIndex={-1}><SiteStep initialSite={typeof site === "string" ? site.slice(0, 2000) : ""} /></main>
    </StudioShell>
  );
}
