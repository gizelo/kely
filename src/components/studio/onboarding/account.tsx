"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, messageOf, StudioRequestError } from "../client";
import { Button, FieldError, KelySays, OwnerSays, Wordmark } from "../ui";
import { nameFromSite, normaliseSite, siteHost } from "../view";

/**
 * After an account exists: the one brand is created from the carried site and its reading starts at once.
 * Without a site, or when the account already has a brand, the studio decides where to go.
 */
export async function startFromSite(site: string | null) {
  if (!site) return window.location.assign("/studio");
  const { brands } = await api.listBrands();
  if (brands.length > 0) return window.location.assign("/studio");
  const { brand } = await api.createBrand({ website: site });
  await api.analyzeBrand(brand.id).catch(() => undefined);
  window.location.assign(`/studio/brand/${brand.id}`);
}

const withSite = (path: string, site: string | null) => (site ? `${path}?site=${encodeURIComponent(siteHost(site))}` : path);

function WhatHappensNext({ site }: { site: string | null }) {
  if (!site) {
    return <KelySays>Create your account, then give me your site. I&apos;ll read it, show you what I found, and ask only about what isn&apos;t there.</KelySays>;
  }
  const host = siteHost(site);
  return (
    <>
      <OwnerSays>{host}</OwnerSays>
      <div className="k-wait">
        <div className="k-wait-head"><span>— Kely will read {host}</span><span className="k-wait-time">usually 1–2 min</span></div>
        <ol className="k-stages">
          <li>Open the home page and the pages it links to</li>
          <li>Pick out facts I can quote, each with its page</li>
          <li>Take the colours, logo and pictures</li>
          <li>Write down how {nameFromSite(site)} sounds</li>
        </ol>
        <span className="k-wait-leave">I start the moment your account exists. Until then nothing on {host} is opened.</span>
      </div>
    </>
  );
}

export function AccountScreen({ mode, site: siteParam, signupEnabled, guest = false }: { mode: "sign-up" | "sign-in"; site: string | null; signupEnabled: boolean; guest?: boolean }) {
  const site = siteParam ? normaliseSite(siteParam) : null;
  const signingUp = mode === "sign-up";
  const [values, setValues] = useState({ name: "", email: "", password: "" });
  const [errors, setErrors] = useState<{ email?: string; password?: string; name?: string; form?: string }>({});
  const [emailTaken, setEmailTaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement>) => { setValues(current => ({ ...current, [key]: event.target.value })); setErrors({}); setEmailTaken(false); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: typeof errors = {};
    if (signingUp && !values.name.trim()) found.name = "Tell me your name; it's how the account greets you.";
    if (!/^\S+@\S+\.\S+$/u.test(values.email.trim())) found.email = "Type the email you'll sign in with, like maya@yourproduct.com.";
    if (signingUp ? values.password.length < 10 : !values.password) found.password = signingUp ? "Use at least 10 characters." : "Type your password.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      if (signingUp) await api.signUp({ name: values.name.trim(), email: values.email.trim(), password: values.password });
      else await api.signIn({ email: values.email.trim(), password: values.password });
    } catch (failure) {
      setBusy(false);
      const code = failure instanceof StudioRequestError ? failure.code : "";
      if (signingUp && /ALREADY_EXISTS/iu.test(code)) {
        setEmailTaken(true);
        setErrors({ email: site ? `There's already an account for this email. Sign in instead, and I'll offer to read ${siteHost(site)} for it.` : "There's already an account for this email. Sign in instead." });
      } else if (!signingUp && /INVALID/iu.test(code)) {
        setErrors({ form: "That email and password don't match an account. Check both, or create an account." });
      } else {
        setErrors({ form: messageOf(failure) });
      }
      return;
    }
    if (!signingUp) {
      // Signing in never starts a reading by itself: the site screen asks first.
      window.location.assign(site ? `/studio/brand/new?site=${encodeURIComponent(siteHost(site))}` : "/studio");
      return;
    }
    try {
      await startFromSite(site);
    } catch (failure) {
      setBusy(false);
      setErrors({ form: `You're signed in, but I couldn't start reading your site: ${messageOf(failure)} Open the studio to try again.` });
    }
  }

  const closed = signingUp && !signupEnabled;
  return (
    <div className="s-page">
      <a className="k-skip" href="#main">Skip to the form</a>
      <header className="k-topbar" style={{ maxWidth: 1100 }}>
        <Wordmark href="/" />
        <span className="ui-small muted">
          {signingUp
            ? <>Already have an account? <Link className="k-link" href={withSite("/studio/sign-in", site)}>Sign in</Link></>
            : guest ? <>New here? <Link className="k-link" href="/">Start with your site, no account needed</Link></>
            : signupEnabled ? <>New here? <Link className="k-link" href={withSite("/studio/sign-up", site)}>Create an account</Link></> : null}
        </span>
      </header>
      <main id="main" className="s-account" style={{ maxWidth: 1100, margin: "0 auto" }} tabIndex={-1}>
        <div className="s-stack" style={{ gap: 16 }}>
          {signingUp ? <WhatHappensNext site={site} /> : (
            <KelySays>{site ? `Welcome back. If your account has no brand yet, I'll ask whether to read ${siteHost(site)} once you're in.` : "Welcome back. Your brand and posts are where you left them."}</KelySays>
          )}
        </div>
        <section className="s-sheet s-stack" style={{ gap: 18 }} aria-labelledby="account-title">
          <h1 id="account-title" className="s-title">{signingUp ? (site ? "Create your account and I'll start reading." : "Create your account.") : "Sign in to Kely."}</h1>
          {closed ? (
            <p className="ui-body muted">New accounts are closed on this server. Start it with <code>node scripts/studio-dev.mjs</code> to allow local sign-up, or sign in.</p>
          ) : (
            <form className="s-stack" style={{ gap: 18 }} onSubmit={event => void submit(event)} noValidate>
              {signingUp && <p className="ui-body muted">Your brand and posts stay in this account. One brand for now.</p>}
              {signingUp && (
                <div className="k-field">
                  <label className="k-label" htmlFor="name">Your name</label>
                  <input className="k-input" id="name" autoComplete="name" maxLength={100} value={values.name} onChange={set("name")} aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "name-error" : undefined} />
                  {errors.name && <FieldError id="name-error">{errors.name}</FieldError>}
                </div>
              )}
              <div className="k-field">
                <label className="k-label" htmlFor="email">{signingUp ? "Work email" : "Email"}</label>
                <input className="k-input" id="email" type="email" autoComplete="email" maxLength={254} value={values.email} onChange={set("email")} aria-invalid={errors.email ? true : undefined} aria-describedby={errors.email ? "email-error" : undefined} />
                {errors.email && <FieldError id="email-error">{errors.email}</FieldError>}
              </div>
              <div className="k-field">
                <label className="k-label" htmlFor="password">Password</label>
                <input className="k-input" id="password" type="password" autoComplete={signingUp ? "new-password" : "current-password"} maxLength={128} value={values.password} onChange={set("password")}
                  aria-invalid={errors.password ? true : undefined} aria-describedby={errors.password ? "password-error" : signingUp ? "password-help" : undefined} />
                {errors.password ? <FieldError id="password-error">{errors.password}</FieldError> : signingUp ? <span className="k-help" id="password-help">At least 10 characters.</span> : null}
              </div>
              {errors.form && <p className="k-field-error" role="alert">{errors.form}</p>}
              <div className="s-row">
                {emailTaken ? (
                  <>
                    <Link className="k-btn k-btn-primary" href={withSite("/studio/sign-in", site)}>Sign in instead</Link>
                    <Button onClick={() => { setValues(current => ({ ...current, email: "" })); setEmailTaken(false); setErrors({}); document.getElementById("email")?.focus(); }}>Use another email</Button>
                  </>
                ) : (
                  <Button type="submit" variant="primary" busy={busy} busyLabel={signingUp ? (site ? "Creating, then reading…" : "Creating…") : "Signing in…"}>
                    {signingUp ? (site ? "Create account and read my site" : "Create account") : "Sign in"}
                  </Button>
                )}
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
