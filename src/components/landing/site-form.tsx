"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PLATFORMS, type Platform } from "../../shared/studio";
import { api, messageOf, StudioRequestError } from "../studio/client";
import { startFromSite } from "../studio/onboarding/account";
import { PLATFORM_OPTIONS, rememberPlatform } from "../studio/platform";
import { Button, Pick, Problem } from "../studio/ui";
import { normaliseSite, siteHost } from "../studio/view";

/**
 * With guest access on, the submit creates a guest account and the reading starts at once. Otherwise nothing is fetched
 * for an anonymous visitor: the address is carried to the code or sign-up screen and read once an account is open.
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

  return (
    <form onSubmit={event => void submit(event)} noValidate>
      <h1 className="k-h">
        I run <input className="k-f" style={{ width: "9.2em" }} aria-label="Your website" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} placeholder="yourcompany.com" value={value} maxLength={2000}
          aria-invalid={error ? true : undefined} aria-describedby={error ? "site-error" : undefined} onChange={event => { setValue(event.target.value); setError(""); }} />{" "}
        and I need a post for <span className="k-nowrap"><Pick label="Where the post goes" value={platform} options={PLATFORM_OPTIONS} onChange={setPlatform} />.</span>
      </h1>
      {error && <Problem id="site-error">{error}</Problem>}
      <div className="k-go">
        <Button type="submit" busy={busy}>Read my site</Button>
        <p>Kely reads it, asks you to finish three sentences, and gives you the text and the slides{platform === "instagram" ? ` for ${PLATFORMS[platform]}` : ""}.</p>
      </div>
    </form>
  );
}
