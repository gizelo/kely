import { AccountHome } from "@/components/studio/account/account-screen";
import { hasPassword, requireStudioUser } from "../session";

export const dynamic = "force-dynamic";

export default async function StudioAccountPage() {
  const user = await requireStudioUser();
  return <AccountHome user={user} hasPassword={await hasPassword()} />;
}
