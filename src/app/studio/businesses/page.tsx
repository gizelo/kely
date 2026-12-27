import Link from "next/link";
import { Icon } from "@/components/studio/icons";
import { postsPath } from "@/components/studio/paths";
import { StudioShell } from "@/components/studio/shell";
import { BrandMark } from "@/components/studio/ui";
import { brandRef, siteHost } from "@/components/studio/view";
import { listBrands } from "@/server/studio/store";
import { requireStudioUser } from "../session";

export const dynamic = "force-dynamic";

export default async function StudioBusinessesPage() {
  const user = await requireStudioUser();
  const brands = await listBrands(user.id);
  return (
    <StudioShell user={user} at="businesses">
      <main id="main" className="biz" tabIndex={-1}>
        <div className="biz-head">
          <h1>Your businesses</h1>
          <Link className="k-btn" href="/studio/brand/new"><Icon name="plus" size={20} />Add business</Link>
        </div>
        {brands.length ? <ul>
          {brands.map(brand => {
            const ready = brand.status === "ready";
            return (
              <li key={brand.id}>
                <BrandMark brand={brandRef(brand)} size={44} />
                <div>
                  <h2><Link href={ready ? postsPath(brand.id) : `/studio/brand/${brand.id}`}>{brand.name}</Link></h2>
                  <p>{ready ? brand.website && siteHost(brand.website) : brand.status === "analyzing" ? "I’m reading the website…" : "I couldn’t read the website yet"}</p>
                </div>
                <Link className="k-link" href={`/studio/brand/${brand.id}`}>{ready ? "Business profile" : brand.status === "analyzing" ? "See progress" : "Try again"}</Link>
              </li>
            );
          })}
        </ul> : <p>Add a business and I’ll learn its style from its website.</p>}
      </main>
    </StudioShell>
  );
}
