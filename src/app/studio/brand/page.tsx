import { redirect } from "next/navigation";
import { currentBrand, listBrands } from "@/server/studio/store";
import { requireStudioUser } from "../session";

export const dynamic = "force-dynamic";

export default async function StudioBrandIndex() {
  const user = await requireStudioUser();
  const latest = currentBrand(await listBrands(user.id));
  redirect(latest ? `/studio/brand/${latest.id}` : "/studio/brand/new");
}
