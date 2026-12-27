import { notFound } from "next/navigation";
import { z } from "zod";
import { PostScreen } from "@/components/studio/post/post-screen";
import { brandRef, toPostVM } from "@/components/studio/view";
import { AppError } from "@/server/errors";
import { postView, requireBrand } from "@/server/studio/store";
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
  return <PostScreen key={post.id} user={user} initial={toPostVM(post)} brand={brandRef(brand)} />;
}
