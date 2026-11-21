import { notFound } from "next/navigation";
import { z } from "zod";
import { PostWorkspace } from "@/components/studio/post-workspace";
import { StudioShell } from "@/components/studio/shell";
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
  return (
    <StudioShell user={user} current="posts">
      <PostWorkspace initial={post} brand={brand} />
    </StudioShell>
  );
}
