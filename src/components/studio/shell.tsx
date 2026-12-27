"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { api, messageOf } from "./client";
import { Icon } from "./icons";
import { postsPath } from "./paths";
import { PlanProvider } from "./plan";
import { Popover } from "./select";
import { Button, Problem } from "./ui";
import type { BrandRef } from "./view";

export type ShellUser = { name: string; email: string; guest?: boolean; canRegister?: boolean };

export function Bar({ home = "/", children }: { home?: string; children?: ReactNode }) {
  return (
    <header className="k-bar">
      <Link className="k-logo" href={home} aria-label={home === "/" ? "Kely home" : "Kely, your posts"}>Kely</Link>
      {children}
    </header>
  );
}

function Account({ user, brand }: { user: ShellUser; brand?: BrandRef | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function signOut() {
    setBusy(true);
    try { await api.signOut(); window.location.assign("/"); }
    catch (failure) { setBusy(false); setError(messageOf(failure)); }
  }
  return <>
    <Popover label="Account" align="right" className="k-profile" disabled={busy} trigger={user.guest ? <Icon name="user" size={20}/> : (user.name || user.email).slice(0, 2).toUpperCase()}>
      {user.guest ? <>
        <p>Your work stays in this browser for 7 days after your last visit.</p>
        {user.canRegister && <Link href={brand ? `/studio/sign-up?brand=${brand.id}` : "/studio/sign-up"}><Icon name="user" size={18}/>Create an account</Link>}
        {user.canRegister && <Link href="/studio/sign-in"><Icon name="leave" size={18}/>Sign in to another account</Link>}
      </> : <>
        <p>{user.email.endsWith(".invalid") ? user.name : user.email}</p>
        <Button variant="link" icon="leave" onClick={() => void signOut()}>Sign out</Button>
      </>}
    </Popover>
    {error && <Problem>{error}</Problem>}
  </>;
}

export function StudioShell({ user, brand, pictures, at, head, children }: { user: ShellUser; brand?: BrandRef | null; pictures?: string[]; at?: "posts" | "brand" | "businesses"; head?: ReactNode; children: ReactNode }) {
  return (
    <PlanProvider user={user} brand={brand} pictures={pictures}>
      <div className="k-page">
        <a className="k-skip" href="#main">Skip to the page</a>
        <Bar home={brand ? postsPath(brand.id) : "/studio"}>
          <nav className="k-nav" aria-label="Main">
            {brand ? <Popover label={brand.name} trigger={<><span>{brand.name}</span><Icon name="down" size={16} /></>}>
              {at !== "posts" && <Link href={postsPath(brand.id)}><Icon name="posts" size={18}/>All posts</Link>}
              <Link href={`/studio/brand/${brand.id}`} aria-current={at === "brand" ? "page" : undefined}><Icon name="pen" size={18}/>Business profile</Link>
              <Link href="/studio/businesses"><Icon name="slides" size={18}/>Switch business</Link>
              <Link href="/studio/brand/new"><Icon name="plus" size={18}/>Add business</Link>
            </Popover> : <Link href="/studio/businesses">Businesses</Link>}
          </nav>
          <span className="k-space" />
          <Account user={user} brand={brand} />
        </Bar>
        {head}
        {children}
      </div>
    </PlanProvider>
  );
}
