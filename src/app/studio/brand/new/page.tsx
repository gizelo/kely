import { redirect } from "next/navigation";
import { BrandSetupPanel } from "@/components/studio/brand/brand-setup-panel";
import { listBrands } from "@/server/studio/store";
import { StudioShell } from "@/components/studio/shell";
import { requireStudioUser } from "../../session";
import "../brand.css";

export const dynamic = "force-dynamic";

export default async function StudioNewBrandPage() {
  const user = await requireStudioUser();
  // One company per account for now: a second brand is not offered, the existing one opens instead.
  const [existing] = await listBrands(user.id);
  if (existing) redirect(`/studio/brand/${existing.id}`);
  return (
    <StudioShell user={user} current="brand">
      <h1>Set up your brand</h1>
      <p className="studio-lead">Two minutes now: Kely reads your site, you check what it found, and every post is written from that.</p>
      <BrandSetupPanel />
    </StudioShell>
  );
}
