import { redirect } from "next/navigation";
import { PostsHome } from "@/components/studio/post/posts-home";
import { StudioShell } from "@/components/studio/shell";
import { toPostRowVM } from "@/components/studio/view";
import { listBrands, listPosts } from "@/server/studio/store";
import { requireStudioUser } from "./session";

export const dynamic = "force-dynamic";

export default async function StudioHome() {
  const user = await requireStudioUser();
  const [brand] = await listBrands(user.id);
  if (!brand) redirect("/studio/brand/new");
  if (brand.status !== "ready") redirect(`/studio/brand/${brand.id}`);
  const posts = await listPosts(user.id, brand.id);
  return (
    <StudioShell user={user} brand={{ id: brand.id, name: brand.name }} current="posts">
      <PostsHome brand={{ id: brand.id, name: brand.name }} initialPosts={posts.map(toPostRowVM)} />
    </StudioShell>
  );
}
