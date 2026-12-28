import { notFound } from "next/navigation";
import { z } from "zod";
import { BrandScreen } from "@/components/studio/brand/brand-screen";
import { currentThings, toBrandVM } from "@/components/studio/view";
import { AppError } from "@/server/errors";
import { listSources } from "@/server/studio/conversation-store";
import { brandView, countPosts, listAssets, listBrands } from "@/server/studio/store";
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
    .filter(asset => asset.kind === "logo" || asset.kind === "photo" || asset.kind === "image" || asset.kind === "font" || asset.meta.role === "page")
    .map(asset => ({ id: asset.id, kind: asset.kind, url: asset.url, meta: asset.meta }));
  const things = currentThings(await listSources(user.id, { brandId: brand.id }), new Date().toISOString().slice(0, 10))
    .filter((thing, index, all) => all.findIndex(other => other.claim === thing.claim) === index);
  const [posts, brands] = await Promise.all([countPosts(user.id, brand.id), listBrands(user.id)]);
  return <BrandScreen key={brand.id} user={user} posts={posts} others={brands.some(other => other.id !== brand.id && other.status === "ready")} things={things} initial={toBrandVM(brand)} initialAssets={assets} />;
}
