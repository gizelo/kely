import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import type { StudioUser } from "@/server/studio/background";

export async function studioUser(): Promise<StudioUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session ? { id: session.user.id, name: session.user.name, email: session.user.email } : null;
}

export async function requireStudioUser(): Promise<StudioUser> {
  const user = await studioUser();
  if (!user) redirect("/studio/sign-in");
  return user;
}
