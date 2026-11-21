import { redirect } from "next/navigation";
import { StudioAuthForm } from "@/components/studio/auth-form";
import { studioSignupEnabled } from "@/server/studio/env";
import { studioUser } from "../session";

export const dynamic = "force-dynamic";

export default async function StudioSignUpPage() {
  if (await studioUser()) redirect("/studio");
  return <StudioAuthForm mode="sign-up" signupEnabled={studioSignupEnabled()} />;
}
