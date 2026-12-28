import Link from "next/link";
import { Icon, type IconName } from "../studio/icons";
import { Bar } from "../studio/shell";
import { SiteForm } from "./site-form";

/** How a returning visitor gets in, by what this server accepts. */
export type LandingEntry = "workspace" | "code" | "email";

const ENTRY: Record<LandingEntry, { href: string; label: string; icon: IconName }> = {
  workspace: { href: "/studio", label: "Open my workspace", icon: "posts" },
  code: { href: "/studio/sign-in", label: "I have a code", icon: "user" },
  email: { href: "/studio/sign-in", label: "Sign in", icon: "user" },
};

export function Landing({ entry, guest }: { entry: LandingEntry; guest: boolean }) {
  return (
    <div className="k-page butter-landing">
      <a className="k-skip" href="#main">Skip to the page</a>
      <Bar><span className="k-space" /><Link className="k-link" href={ENTRY[entry].href}><Icon name={ENTRY[entry].icon} size={20} />{ENTRY[entry].label}</Link></Bar>
      <main id="main" className="k-main" tabIndex={-1}><h1>Social posts for <mark>your business</mark></h1>
        <p>Kely analyzes your business, then writes and designs posts for your audience.</p>
        <SiteForm codes={entry === "code"} />
        {entry !== "workspace" && <small>{guest ? "First post free · No sign-up needed" : entry === "code" ? "Private beta · Access code required" : "Sign in or create an account to continue"}</small>}
        <img className="examples" src="/landing/example-posts.webp" width="1536" height="586" alt="Example posts for a bakery, software company, running club and car dealership" /></main>
    </div>
  );
}
