"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { api } from "./client";
import { Button } from "./ui";

export type ShellUser = { name: string; email: string; guest?: boolean };

/** The row every page starts with. `children` go to the right end, on a phone to a row of their own when `breaks`. */
export function Bar({ home = "/", lead, breaks, children }: { home?: string; lead?: ReactNode; breaks?: boolean; children?: ReactNode }) {
  return (
    <header className="k-bar">
      <Link className="k-logo" href={home} aria-label={home === "/" ? "Kely home" : "Kely, your posts"}>Kely</Link>
      {lead}
      {children && <span className={`k-space${breaks ? " is-break" : ""}`} />}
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
      <span>Signed in as {user.name || user.email}</span>
      <Button variant="link" busy={busy} busyLabel="Signing out…" onClick={() => void signOut()}>Sign out</Button>
    </>
  );
}

/**
 * The studio frame. `title` names the post on its own screens, as the page's heading when `heading`; elsewhere the brand
 * stands there and leads to its page.
 */
export function StudioShell({ user, brand, title, heading, aside, breaks = true, children }: { user: ShellUser; brand?: { id: string; name: string } | null; title?: string; heading?: boolean; aside?: ReactNode; breaks?: boolean; children: ReactNode }) {
  const lead = title
    ? heading ? <h1 className="k-bar-title">{title}</h1> : <span className="k-bar-title">{title}</span>
    : brand ? <Link className="k-link" href={`/studio/brand/${brand.id}`}>{brand.name}</Link> : null;
  return (
    <div className="k-page">
      <a className="k-skip" href="#main">Skip to the page</a>
      <Bar home="/studio" lead={lead} breaks={breaks}>{aside}</Bar>
      {children}
      <footer className="k-foot"><Account user={user} />{title && brand && <Link className="k-link" href={`/studio/brand/${brand.id}`}>About {brand.name}</Link>}</footer>
    </div>
  );
}
