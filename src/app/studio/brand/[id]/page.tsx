import { notFound } from "next/navigation";
import { z } from "zod";
import { BrandScreen } from "@/components/studio/brand/brand-screen";
import { normaliseSite, siteHost, toBrandVM } from "@/components/studio/view";
import { AppError } from "@/server/errors";
import { brandView, listAssets } from "@/server/studio/store";
import { requireStudioUser } from "../../session";

export const dynamic = "force-dynamic";

export default async function StudioBrandPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireStudioUser();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const brand = await brandView(user.id, id.data).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  });
  const assets = (await listAssets(user.id, { brandId: brand.id }))
    .filter(asset => asset.kind === "logo" || asset.kind === "photo" || asset.kind === "image" || asset.meta.role === "page")
    .map(asset => ({ id: asset.id, kind: asset.kind, url: asset.url, meta: asset.meta }));
  // A site the owner typed on the landing while this brand already existed.
  const param = (await searchParams).asked;
  const asked = typeof param === "string" ? siteHost(normaliseSite(param.slice(0, 200)) ?? "") : "";
  return <BrandScreen asked={asked} user={user} initial={toBrandVM(brand)} initialAssets={assets} />;
}
