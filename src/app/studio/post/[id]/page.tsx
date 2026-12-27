import { notFound } from "next/navigation";
import { z } from "zod";
import { PostScreen } from "@/components/studio/post/post-screen";
import { brandForPost, toPostVM } from "@/components/studio/view";
import { AppError } from "@/server/errors";
import { listAssets, postView, requireBrand } from "@/server/studio/store";
import { requireStudioUser } from "../../session";

export const dynamic = "force-dynamic";

export default async function StudioPostPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStudioUser();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const post = await postView(user.id, id.data).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  });
  const brand = await requireBrand(user.id, post.brandId);
  const pictures = (await listAssets(user.id, { brandId: brand.id }))
    .filter(asset => !asset.meta.hidden && (asset.kind === "photo" || (asset.kind === "image" && ["product", "screenshot", "photo"].includes(asset.meta.role ?? ""))))
    .slice(0, 3).map(({ id, kind, url, meta }) => ({ id, kind, url, meta }));
  return <PostScreen user={user} initial={toPostVM(post)} brand={{ ...brandForPost(brand), pictures }} />;
}
