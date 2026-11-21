import { notFound } from "next/navigation";
import { z } from "zod";
import { BrandFlow } from "@/components/studio/brand/brand-flow";
import { StudioShell } from "@/components/studio/shell";
import { brandView, listAssets } from "@/server/studio/store";
import { AppError } from "@/server/errors";
import { requireStudioUser } from "../../session";
import "../brand.css";

export const dynamic = "force-dynamic";

export default async function StudioBrandPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStudioUser();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const brand = await brandView(user.id, id.data).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  });
  const assets = (await listAssets(user.id, { brandId: brand.id })).filter(asset => asset.kind === "logo" || asset.kind === "photo" || asset.kind === "image");
  return (
    <StudioShell user={user} current="brand">
      <BrandFlow initial={brand} initialAssets={assets} />
    </StudioShell>
  );
}
