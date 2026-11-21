import Link from "next/link";
import type { ReactNode } from "react";
import { KelyLogo } from "../identity";
import { SignOutButton } from "./sign-out";

export function StudioShell({ user, current, children }: { user: { name: string; email: string }; current?: "posts" | "brand"; children: ReactNode }) {
  return (
    <>
      <header className="studio-header">
        <Link href="/studio" className="brand" aria-label="Kely Studio home"><KelyLogo small /></Link>
        <nav aria-label="Studio navigation">
          <Link href="/studio" aria-current={current === "posts" ? "page" : undefined}>Posts</Link>
          <Link href="/studio/brand" aria-current={current === "brand" ? "page" : undefined}>Brand</Link>
          <span className="studio-user">{user.email}</span>
          <SignOutButton />
        </nav>
      </header>
      <main id="main-content" className="studio-main">{children}</main>
    </>
  );
}
