"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PLATFORMS, type Platform } from "../../shared/studio";
import { api, messageOf, StudioRequestError } from "../studio/client";
import { startFromSite } from "../studio/onboarding/account";
import { PLATFORM_OPTIONS, rememberPlatform } from "../studio/platform";
import { Icon, PLATFORM_ICON } from "../studio/icons";
import { Button, Pick, Problem, SiteFrame } from "../studio/ui";
import { normaliseSite, siteHost } from "../studio/view";

const SLIDES = [
  "Meet the Girex card, with a drawing of the card",
  "One week of paying for groceries in crypto, set as a receipt",
  "Your card has its own balance",
  "Now it's one button, with a phone screen",
  "Getting started, in three steps",
];

/**
 * With guest access on, the submit creates a guest account and the reading starts at once. Otherwise nothing is fetched
 * for an anonymous visitor: the address is carried to the code or sign-up screen and read once an account is open.
 * Below the form stands what goes in, the visitor's own address as they type it, and a real post that came out.
 */
export function SiteForm({ codes }: { codes: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [platform, setPlatform] = useState<Platform>("linkedin");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const site = normaliseSite(value);
    if (!site) {
      setError(value.trim() ? "That doesn't look like a web address. Try something like yourcompany.com." : "Type your site's address first, like yourcompany.com.");
      return;
    }
    setBusy(true);
    rememberPlatform(platform);
    try {
      await api.startGuest();
    } catch (failure) {
      if (failure instanceof StudioRequestError && failure.code === "GUEST_CLOSED") {
        router.push(`/studio/${codes ? "sign-in" : "sign-up"}?site=${encodeURIComponent(siteHost(site) === site ? site : site.replace(/^https:\/\//u, ""))}`);
        return;
      }
      setBusy(false);
      setError(messageOf(failure));
      return;
    }
    try {
      await startFromSite(site);
    } catch (failure) {
      setBusy(false);
      setError(`I couldn't start reading your site: ${messageOf(failure)}`);
    }
  }

  const host = siteHost(normaliseSite(value) ?? "") || "yourcompany.com";
  return (
    <>
      <form className="k-box" onSubmit={event => void submit(event)} noValidate>
        <h1 className="k-h">
          I run <input className="k-f" style={{ width: "9.2em" }} aria-label="Your website" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} placeholder="yourcompany.com" value={value} maxLength={2000}
            aria-invalid={error ? true : undefined} aria-describedby={error ? "site-error" : undefined} onChange={event => { setValue(event.target.value); setError(""); }} />{" "}
          and I need a post for <span className="k-nowrap"><Pick label="Where the post goes" value={platform} options={PLATFORM_OPTIONS} onChange={setPlatform} />.</span>
        </h1>
        {error && <Problem id="site-error">{error}</Problem>}
        <div className="k-go">
          <Button type="submit" icon="globe" busy={busy}>Read my site</Button>
          <p>Kely takes your words, colours and pictures from it, asks what only you know, and gives you the text and the slides.{codes && " Next, it asks for the code from your invitation."}</p>
        </div>
      </form>
      <section className="l-made" aria-label="What goes in and what comes out">
        <div className="l-in">
          <h2><Icon name="globe" />Your site goes in</h2>
          <SiteFrame host={host} />
        </div>
        <div className="l-out">
          <h2><Icon name={PLATFORM_ICON[platform]} />A post for {PLATFORMS[platform]} comes out</h2>
          <div className="l-strip" role="group" aria-label="Slides Kely made for Girex" tabIndex={0}>
            {SLIDES.map((slide, index) => <img key={slide} src={`/landing/slide-${index + 1}.webp`} alt={slide} width={560} height={700} />)}
          </div>
          <p className="k-small">Real slides, made with Kely for Girex.</p>
        </div>
      </section>
    </>
  );
}
