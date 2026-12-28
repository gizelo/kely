import { redirect } from "next/navigation";
import { PasswordScreen } from "@/components/studio/account/account-screen";
import { hasPassword, requireStudioUser } from "../../session";

export const dynamic = "force-dynamic";

export default async function StudioPasswordPage() {
  const user = await requireStudioUser();
  if (!(await hasPassword())) redirect("/studio/account");
  return <PasswordScreen user={user} />;
}
