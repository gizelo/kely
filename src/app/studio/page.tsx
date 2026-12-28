import { notFound, redirect } from "next/navigation";
import { PostsHome } from "@/components/studio/post/posts-home";
import { plain } from "@/components/studio/brand/plain";
import { brandRef, toPostRowVM } from "@/components/studio/view";
import { recentIdeas } from "@/server/studio/brand/ideas";
import { currentBrand, listBrands, listPosts, openBrand } from "@/server/studio/store";
import { requireStudioUser } from "./session";

export const dynamic = "force-dynamic";

export default async function StudioHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireStudioUser();
  const { brand: selected, new: empty, saved } = await searchParams;
  const brands = await listBrands(user.id);
  const brand = selected === undefined ? currentBrand(brands) : brands.find(item => item.id === selected);
  if (!brand && selected !== undefined) notFound();
  if (!brand) redirect("/studio/brand/new");
  if (brand.status !== "ready") redirect(`/studio/brand/${brand.id}`);
  const [posts, fresh] = await Promise.all([listPosts(user.id, brand.id), recentIdeas(user.id, brand.id), brand === brands[0] ? null : openBrand(user.id, brand.id)]);
  const menu = brands.map(item => ({ ...brandRef(item), ...(item.status === "ready" ? {} : { unfinished: item.status === "analyzing" ? "Reading the site…" : "Not finished" }) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // Brands read before topics existed offer their shorter facts instead.
  const topics = brand.brief?.topics?.length ? brand.brief.topics : brand.facts.map(fact => plain(fact.claim).replace(/\.$/u, "")).filter(claim => claim.length <= 110).slice(0, 5);
  return <PostsHome saved={saved === "1" && !user.guest} key={brand.id} user={user} brand={brandRef(brand)} brands={menu} topics={topics} fresh={fresh} canLook={Boolean(brand.website)} withPictures={brand.kit?.postStyle?.decisions.picturesDefault ?? true} initialPosts={posts.map(toPostRowVM)} empty={empty !== undefined} />;
}
