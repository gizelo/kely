"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "./client";
import { Button, Wordmark } from "./ui";
import { initials } from "./view";

export type ShellUser = { name: string; email: string; guest?: boolean };

function AccountMenu({ user }: { user: ShellUser }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const close = (event: MouseEvent | KeyboardEvent) => {
      const details = menu.current;
      if (!details?.open) return;
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !details.contains(event.target as Node)) {
        details.open = false;
        if (event instanceof KeyboardEvent) details.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", close); };
  }, []);
  async function signOut() {
    setBusy(true);
    await api.signOut().catch(() => undefined);
    window.location.assign("/");
  }
  return (
    <details className="k-account s-menu" ref={menu}>
      <summary className="k-avatar" aria-label={`Account, ${user.name || user.email}`}>{initials(user.name, user.email)}</summary>
      <div className="k-account-menu">
        <span className="ui-small muted" style={{ overflowWrap: "anywhere" }}>Signed in as {user.email}</span>
        <Button variant="quiet" size="small" busy={busy} busyLabel="Signing out…" onClick={() => void signOut()}>Sign out</Button>
      </div>
    </details>
  );
}

/** A guest has no email and nothing to sign back in with, so signing out would only lose the work. */
function GuestNote() {
  return <span className="ui-small muted">Your work stays in this browser for 7 days after your last visit.</span>;
}

/** The studio frame: wordmark, Posts and the one brand, the account; then the page. */
export function StudioShell({ user, brand, current, wide, children }: { user: ShellUser; brand?: { id: string; name: string } | null; current?: "posts" | "brand"; wide?: boolean; children: ReactNode }) {
  return (
    <div className="s-page">
      <a className="k-skip" href="#main">Skip to the page</a>
      <header className={`k-topbar${wide ? " is-wide" : ""}`}>
        <div className="k-topbar-left">
          <Wordmark href="/studio" label="Kely, posts" />
          {brand && (
            <nav className="k-topbar-nav" aria-label="Main">
              <Link href="/studio" aria-current={current === "posts" ? "page" : undefined}>Posts</Link>
              <Link href={`/studio/brand/${brand.id}`} aria-current={current === "brand" ? "page" : undefined}>{brand.name}</Link>
            </nav>
          )}
        </div>
        {user.guest ? <GuestNote /> : <AccountMenu user={user} />}
      </header>
      <main id="main" className={`s-col${wide ? " is-wide" : ""}`} tabIndex={-1}>{children}</main>
    </div>
  );
}
