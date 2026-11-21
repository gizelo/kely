import { notFound } from "next/navigation";
import { z } from "zod";
import { BrandScreen } from "@/components/studio/brand/brand-screen";
import { StudioShell } from "@/components/studio/shell";
import { toBrandVM } from "@/components/studio/view";
import { AppError } from "@/server/errors";
import { brandView, listAssets } from "@/server/studio/store";
import { requireStudioUser } from "../../session";

export const dynamic = "force-dynamic";

export default async function StudioBrandPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStudioUser();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const brand = await brandView(user.id, id.data).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  });
  const assets = (await listAssets(user.id, { brandId: brand.id }))
    .filter(asset => asset.kind === "logo" || asset.kind === "photo" || asset.kind === "image")
    .map(asset => ({ id: asset.id, kind: asset.kind, url: asset.url, meta: asset.meta }));
  return (
    <StudioShell user={user} brand={brand.status === "ready" || brand.brief ? { id: brand.id, name: brand.name } : null} current="brand">
      <BrandScreen initial={toBrandVM(brand)} initialAssets={assets} />
    </StudioShell>
  );
}
