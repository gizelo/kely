"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { api } from "./client";
import { Icon } from "./icons";
import { BrandMark, Button } from "./ui";
import type { BrandRef } from "./view";

export type ShellUser = { name: string; email: string; guest?: boolean };

export function Bar({ home = "/", children }: { home?: string; children?: ReactNode }) {
  return (
    <header className="k-bar">
      <Link className="k-logo" href={home} aria-label={home === "/" ? "Kely home" : "Kely, your posts"}>Kely</Link>
      {children}
    </header>
  );
}

/** A guest has nothing to sign back in with, so signing out would only lose the work. */
function Account({ user }: { user: ShellUser }) {
  const [busy, setBusy] = useState(false);
  if (user.guest) return <span>Your work stays in this browser for 7 days after your last visit.</span>;
  async function signOut() {
    setBusy(true);
    await api.signOut().catch(() => undefined);
    window.location.assign("/");
  }
  return (
    <>
      <span className="k-foot-who"><Icon name="user" size={18} />{user.name || user.email}</span>
      <Button variant="link" icon="leave" busy={busy} busyLabel="Signing out…" onClick={() => void signOut()}>Sign out</Button>
    </>
  );
}

/**
 * The studio frame. The links to posts and the brand appear once the brand is confirmed: before that every one of them
 * would lead back to the same screen. `head` is a row of the page's own under the navigation.
 */
export function StudioShell({ user, brand, at, head, children }: { user: ShellUser; brand?: BrandRef | null; at?: "posts" | "brand"; head?: ReactNode; children: ReactNode }) {
  return (
    <div className="k-page">
      <a className="k-skip" href="#main">Skip to the page</a>
      <Bar home="/studio">
        {brand && (
          <>
            <nav className="k-nav" aria-label="Main">
              <Link href="/studio" aria-current={at === "posts" ? "page" : undefined}><Icon name="posts" />Posts</Link>
              <Link href={`/studio/brand/${brand.id}`} aria-current={at === "brand" ? "page" : undefined} aria-label={`Brand: ${brand.name}`}><BrandMark brand={brand} size={26} /><span className="k-nav-brand">{brand.name}</span></Link>
            </nav>
            {/* A full load, so the composer starts empty even from the page it stands on. */}
            <a className="k-new" href="/studio?new"><Icon name="plus" /><span>New post</span></a>
          </>
        )}
      </Bar>
      {head}
      {children}
      <footer className="k-foot"><Account user={user} /></footer>
    </div>
  );
}
