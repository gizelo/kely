"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { normaliseSite } from "../studio/view";

/** Nothing is fetched for an anonymous visitor: the address is carried into sign-up and read once the account exists. */
export function SiteForm({ button = "dark", note }: { button?: "dark" | "primary"; note?: string }) {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const site = normaliseSite(value);
    if (!site) {
      setError(value.trim() ? "That doesn't look like a web address. Try something like yourproduct.com." : "Type your site's address first, like yourproduct.com.");
      return;
    }
    setBusy(true);
    router.push(`/studio/sign-up?site=${encodeURIComponent(site.replace(/^https:\/\//u, ""))}`);
  }

  return (
    <>
      <form className="l-siteform" onSubmit={submit} noValidate>
        <label className="k-visually-hidden" htmlFor={id}>Your website</label>
        <input id={id} type="text" inputMode="url" autoComplete="url" spellCheck={false} placeholder="yourproduct.com" value={value} maxLength={2000}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} onChange={event => { setValue(event.target.value); setError(""); }} />
        <button className={`k-btn k-btn-${button} k-btn-large`} type="submit" disabled={busy} aria-busy={busy || undefined}>{busy ? <span className="k-spin" aria-hidden="true" /> : null}Read my site</button>
      </form>
      {error ? <p className="k-field-error l-siteform-error" id={`${id}-error`} role="alert">{error}</p> : note ? <p className="ui-small l-siteform-note">{note}</p> : null}
    </>
  );
}
