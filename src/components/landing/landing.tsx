import Link from "next/link";
import { Bar } from "../studio/shell";
import { SiteForm } from "./site-form";

/** How a returning visitor gets in, by what this server accepts. */
export type LandingEntry = "workspace" | "code" | "email";

const ENTRY: Record<LandingEntry, { href: string; label: string }> = {
  workspace: { href: "/studio", label: "Open my workspace" },
  code: { href: "/studio/sign-in", label: "I have a code" },
  email: { href: "/studio/sign-in", label: "Sign in" },
};

const SLIDES = [
  "Meet the Girex card, with a drawing of the card",
  "One week of paying for groceries in crypto, set as a receipt",
  "Your card has its own balance",
  "Now it's one button, with a phone screen",
  "Getting started, in three steps",
];

export function Landing({ entry }: { entry: LandingEntry }) {
  return (
    <div className="k-page">
      <a className="k-skip" href="#main">Skip to the page</a>
      <Bar><Link className="k-link" href={ENTRY[entry].href}>{ENTRY[entry].label}</Link></Bar>
      <main id="main" className="k-main l-main" tabIndex={-1}><SiteForm codes={entry === "code"} /></main>
      <div className="l-strip" role="group" aria-label="Slides made by Kely" tabIndex={0}>
        {SLIDES.map((slide, index) => <img key={slide} src={`/landing/slide-${index + 1}.webp`} alt={slide} width={560} height={700} />)}
      </div>
    </div>
  );
}
