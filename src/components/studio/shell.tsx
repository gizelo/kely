"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { postsPath } from "./paths";
import { PlanProvider } from "./plan";
import { Popover } from "./select";
import { BrandMark } from "./ui";
import type { BrandRef } from "./view";

export type ShellUser = { name: string; email: string; guest?: boolean; canRegister?: boolean };
/** A business in the switch menu; `unfinished` says what it still waits for. */
export type MenuBrand = BrandRef & { unfinished?: string };

export function Bar({ home = "/", children }: { home?: string; children?: ReactNode }) {
  return (
    <header className="k-bar">
      <Link className="k-logo" href={home} aria-label={home === "/" ? "Kely home" : "Kely, your posts"}>Kely</Link>
      {children}
    </header>
  );
}

export function initialsOf({ name, email }: ShellUser) {
  const words = (name || email).split(/[\s._-]+/u).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 2).map(word => [...word][0]) : [...(words[0] ?? "")].slice(0, 2);
  return letters.join("").toUpperCase();
}

function BusinessMenu({ brand, brands }: { brand: BrandRef; brands: MenuBrand[] }) {
  return (
    <nav className="k-nav" aria-label="Businesses">
      <Popover label={`Switch business, now ${brand.name}`} className="k-switch" trigger={<><span>{brand.name}</span><Icon name="down" size={16} /></>}>
        {brands.map(item => (
          <Link key={item.id} href={item.unfinished ? `/studio/brand/${item.id}` : postsPath(item.id)} prefetch={false} aria-current={item.id === brand.id ? "true" : undefined}>
            <BrandMark brand={item} size={30} />
            <span>{item.name}{item.unfinished && <small>{item.unfinished}</small>}</span>
            {item.id === brand.id && <Icon name="check" size={18} />}
          </Link>
        ))}
        <hr />
        <Link href="/studio/brand/new"><i><Icon name="plus" size={20} /></i><span>Add business</span></Link>
      </Popover>
    </nav>
  );
}

type ShellProps = {
  user: ShellUser;
  brand?: BrandRef | null;
  pictures?: string[];
  /** With it the header is only a way back, `beside` it a word on where one is. Without it: the logo, the businesses and the account. */
  back?: { href: string; label?: string; beside?: string };
  brands?: MenuBrand[];
  children: ReactNode;
};

export function StudioShell({ user, brand, pictures, back, brands, children }: ShellProps) {
  return (
    <PlanProvider user={user} brand={brand} pictures={pictures}>
      <div className="k-page">
        <a className="k-skip" href="#main">Skip to the page</a>
        {back ? <header className="k-bar is-back">
          <Link className="k-back" href={back.href}><Icon name="back" size={20} />{back.label ?? "All posts"}</Link>
          {back.beside && <span>{back.beside}</span>}
        </header> : <Bar home="/studio">
          {brand && brands && <BusinessMenu brand={brand} brands={brands} />}
          <span className="k-space" />
          <Link className="k-me" href="/studio/account" aria-label="Your account">{user.guest ? <Icon name="user" size={20} /> : initialsOf(user)}</Link>
        </Bar>}
        {children}
      </div>
    </PlanProvider>
  );
}
