"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, messageOf, StudioRequestError } from "../studio/client";
import { startFromSite } from "../studio/onboarding/account";
import { Icon } from "../studio/icons";
import { Button, Problem } from "../studio/ui";
import { normaliseSite, siteHost } from "../studio/view";

export function SiteForm({ codes }: { codes: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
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
    <>
      <form className="butter-url" onSubmit={event => void submit(event)} noValidate>
        <Icon name="globe" />
        <input aria-label="Your website" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false}
          placeholder="Paste your website or social profile" value={value} maxLength={2000} disabled={busy}
          aria-invalid={Boolean(error)} aria-describedby={error ? "site-error" : undefined}
          onChange={event => { setValue(event.target.value); setError(""); }} />
        <Button type="submit" busy={busy} busyLabel="Starting…">Create my first post <Icon name="right" /></Button>
      </form>
      {error && <Problem id="site-error">{error}</Problem>}
    </>
  );
}
