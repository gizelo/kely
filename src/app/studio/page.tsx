import { redirect } from "next/navigation";
import { PostsHome } from "@/components/studio/post/posts-home";
import { plain } from "@/components/studio/brand/plain";
import { brandRef, toPostRowVM } from "@/components/studio/view";
import { currentBrand, listBrands, listPosts } from "@/server/studio/store";
import { requireStudioUser } from "./session";

export const dynamic = "force-dynamic";

export default async function StudioHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireStudioUser();
  const brand = currentBrand(await listBrands(user.id));
  if (!brand) redirect("/studio/brand/new");
  if (brand.status !== "ready") redirect(`/studio/brand/${brand.id}`);
  const posts = await listPosts(user.id, brand.id);
  // Brands read before topics existed offer their shorter facts instead.
  const topics = brand.brief?.topics?.length ? brand.brief.topics : brand.facts.map(fact => plain(fact.claim).replace(/\.$/u, "")).filter(claim => claim.length <= 110).slice(0, 5);
  return <PostsHome user={user} brand={brandRef(brand)} topics={topics} withPictures={brand.kit?.postStyle?.decisions.picturesDefault ?? true} initialPosts={posts.map(toPostRowVM)} empty={(await searchParams).new !== undefined} />;
}
