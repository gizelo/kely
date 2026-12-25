"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { api, messageOf, StudioRequestError } from "../client";
import { Bar } from "../shell";
import { Button, Problem } from "../ui";
import { normaliseSite, siteHost } from "../view";
import { startFromSite } from "./account";

/** The way in with a personal code. A site typed on the landing is read as soon as the workspace opens, if it has no brand yet. */
export function CodeScreen({ site: siteParam }: { site: string | null }) {
  const site = siteParam ? normaliseSite(siteParam) : null;
  const field = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<{ wrongCode: boolean; text: string } | null>(null);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!code.trim()) {
      setError({ wrongCode: false, text: "Type the code from your invitation first." });
      field.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    let signedIn = opened;
    try {
      if (!signedIn) await api.signInWithCode(code.trim());
      signedIn = true;
      setOpened(true);
      await startFromSite(site);
    } catch (failure) {
      setBusy(false);
      const wrongCode = failure instanceof StudioRequestError && failure.code === "CODE_INVALID";
      setError({ wrongCode, text: signedIn ? `Your workspace is open, but I couldn't start reading your site: ${messageOf(failure)}` : messageOf(failure) });
      field.current?.focus();
    }
  }

  return (
    <div className="k-page">
      <a className="k-skip" href="#main">Skip to the form</a>
      <Bar><span className="k-space" /><Link className="k-link" href="/">Back to the start</Link></Bar>
      <main id="main" className="k-main" tabIndex={-1}>
        <form className="k-box" onSubmit={event => void submit(event)} noValidate>
          <h1 className="k-h">
            My code is <span className="k-nowrap"><input ref={field} className="k-f k-code" style={{ width: "9.6em" }} aria-label="Your code" type="text" name="code" autoComplete="one-time-code" autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="KELY-XXXXX-XXXXX"
              value={code} maxLength={100} aria-invalid={error ? true : undefined} aria-describedby={error ? "code-error" : "code-help"} onChange={event => { setCode(event.target.value); setError(null); }} />.</span>
          </h1>
          {error && <Problem id="code-error">{error.wrongCode ? "That code doesn't open a workspace. Check it letter by letter against your invitation." : error.text}</Problem>}
          <div className="k-go">
            <Button type="submit" icon="check" busy={busy} busyLabel="Opening…">{error ? "Try again" : "Open my workspace"}</Button>
            <p id="code-help">{site ? `Once it opens, I start reading ${siteHost(site)}. The code came with your invitation; if you don't have one, ask whoever told you about Kely.` : "The code came with your invitation. It opens the same workspace on any device. No code yet? Ask whoever told you about Kely."}</p>
          </div>
        </form>
      </main>
    </div>
  );
}
