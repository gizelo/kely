import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import type { StudioUser } from "@/server/studio/background";
import { studioGuestEnabled, studioSignupEnabled, studioCodesEnabled } from "@/server/studio/env";

export type StudioViewer = StudioUser & { guest: boolean; canRegister: boolean };

export async function studioUser(): Promise<StudioViewer | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session ? { id: session.user.id, name: session.user.name, email: session.user.email, guest: Boolean(session.user.isAnonymous), canRegister: Boolean(session.user.isAnonymous) && studioGuestEnabled() && studioSignupEnabled() && !studioCodesEnabled() } : null;
}

/** Without a session a guest-mode visitor goes to the landing, where the site field starts a guest account. */
export async function requireStudioUser(): Promise<StudioViewer> {
  const user = await studioUser();
  if (!user) redirect(studioGuestEnabled() ? "/" : "/studio/sign-in");
  return user;
}

/** False for guests and for people who sign in with a personal code. */
export async function hasPassword(): Promise<boolean> {
  return (await auth.api.listUserAccounts({ headers: await headers() })).some(account => account.providerId === "credential");
}
