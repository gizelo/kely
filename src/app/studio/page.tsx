import Link from "next/link";
import { redirect } from "next/navigation";
import { NewPostForm } from "@/components/studio/new-post";
import { StudioShell } from "@/components/studio/shell";
import { StatusBadge } from "@/components/studio/status";
import { PLATFORMS } from "@/shared/studio";
import { listBrands, listPosts } from "@/server/studio/store";
import { requireStudioUser } from "./session";

export const dynamic = "force-dynamic";

export default async function StudioHome() {
  const user = await requireStudioUser();
  const brands = await listBrands(user.id);
  if (brands.length === 0) redirect("/studio/brand/new");
  const ready = brands.filter(brand => brand.status === "ready");
  if (ready.length === 0) redirect(`/studio/brand/${brands[0].id}`);
  const posts = await listPosts(user.id);
  const brandNames = new Map(brands.map(brand => [brand.id, brand.name]));
  return (
    <StudioShell user={user} current="posts">
      <h1>Posts</h1>
      <p className="studio-lead">Each post goes from a short interview to three variants, your edit, slides and export.</p>
      <div className="studio-stack">
        <NewPostForm brands={ready.map(brand => ({ id: brand.id, name: brand.name }))} />
        <section className="studio-card" aria-labelledby="studio-posts-title">
          <h2 id="studio-posts-title">Your posts</h2>
          {posts.length === 0 ? <p className="studio-muted">No posts yet.</p> : (
            <ul className="studio-list" style={{ marginTop: 12 }}>
              {posts.map(post => (
                <li key={post.id}>
                  <Link href={`/studio/post/${post.id}`}>
                    <span>
                      <strong>{post.idea.length > 90 ? `${post.idea.slice(0, 89)}…` : post.idea}</strong>
                      <span className="studio-muted">{brandNames.get(post.brandId)} · {PLATFORMS[post.platform]} · {post.job}</span>
                    </span>
                    <StatusBadge status={post.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </StudioShell>
  );
}
