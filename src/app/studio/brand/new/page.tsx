import { redirect } from "next/navigation";
import { SiteStep } from "@/components/studio/onboarding/site-step";
import { StudioShell } from "@/components/studio/shell";
import { KelySays } from "@/components/studio/ui";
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
      <h1 className="s-title">Which site should I read?</h1>
      <KelySays>Give me your product&apos;s site. I&apos;ll read it, show you what I found, and then ask only about what isn&apos;t there.</KelySays>
      <SiteStep initialSite={typeof site === "string" ? site.slice(0, 2000) : ""} />
    </StudioShell>
  );
}
