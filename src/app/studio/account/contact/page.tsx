import { redirect } from "next/navigation";
import { ContactScreen } from "@/components/studio/account/account-screen";
import { hasPassword, requireStudioUser } from "../../session";

export const dynamic = "force-dynamic";

export default async function StudioContactPage() {
  const user = await requireStudioUser();
  // Whoever has a personal code keeps the name it was made for: it tells the operator whose code is whose.
  if (!(await hasPassword())) redirect("/studio/account");
  return <ContactScreen user={user} />;
}
