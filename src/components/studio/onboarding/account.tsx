"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, messageOf, StudioRequestError } from "../client";
import { Bar } from "../shell";
import { Button, Problem } from "../ui";
import { normaliseSite, siteHost } from "../view";

/**
 * After an account exists: the one brand is created from the carried site and its reading starts at once.
 * Without a site the studio decides where to go; when the account already has a brand, its page says why the site was not read.
 */
export async function startFromSite(site: string | null) {
  if (!site) return window.location.assign("/studio");
  const { brands } = await api.listBrands();
  if (brands.length > 0) return window.location.assign(`/studio/brand/new?site=${encodeURIComponent(siteHost(site))}`);
  const { brand } = await api.createBrand({ website: site });
  await api.analyzeBrand(brand.id).catch(() => undefined);
  window.location.assign(`/studio/brand/${brand.id}`);
}

const withSite = (path: string, site: string | null) => (site ? `${path}?site=${encodeURIComponent(siteHost(site))}` : path);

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
  const field = (key: keyof typeof values, label: string, input: { type: string; autoComplete: string; maxLength: number }, help?: string) => (
    <div className="k-field">
      <label className="k-label" htmlFor={key}>{label}</label>
      <input className="k-input" id={key} {...input} value={values[key]} onChange={set(key)} aria-invalid={errors[key] ? true : undefined} aria-describedby={errors[key] ? `${key}-error` : help ? `${key}-help` : undefined} />
      {errors[key] ? <Problem small id={`${key}-error`}>{errors[key]}</Problem> : help ? <span className="k-small" id={`${key}-help`}>{help}</span> : null}
    </div>
  );
  return (
    <div className="k-page">
      <a className="k-skip" href="#main">Skip to the form</a>
      <Bar>
        <span className="k-space" />
        {signingUp ? <Link className="k-link" href={withSite("/studio/sign-in", site)}>I have an account</Link>
          : guest ? <Link className="k-link" href="/">Start with my site, no account needed</Link>
          : signupEnabled ? <Link className="k-link" href={withSite("/studio/sign-up", site)}>Create an account</Link> : null}
      </Bar>
      <main id="main" className="k-main" tabIndex={-1}>
        <section className="k-box k-door">
          <h1 className="k-h is-s">{signingUp ? (site ? `Create your account and I'll start reading ${siteHost(site)}.` : "Create your account, then give me your site.") : "Sign in, and your brand and posts are where you left them."}</h1>
          {closed ? (
            <p>New accounts are closed on this server. Start it with <code>node scripts/studio-dev.mjs</code> to allow local sign-up, or sign in.</p>
          ) : (
            <form className="k-stack" onSubmit={event => void submit(event)} noValidate>
              {signingUp && field("name", "Your name", { type: "text", autoComplete: "name", maxLength: 100 })}
              {field("email", "Email", { type: "email", autoComplete: "email", maxLength: 254 })}
              {field("password", "Password", { type: "password", autoComplete: signingUp ? "new-password" : "current-password", maxLength: 128 }, signingUp ? "At least 10 characters." : undefined)}
              {errors.form && <Problem small>{errors.form}</Problem>}
              <div className="k-go">
                {emailTaken ? (
                  <>
                    <Link className="k-btn" href={withSite("/studio/sign-in", site)}>Sign in instead</Link>
                    <Button variant="link" onClick={() => { setValues(current => ({ ...current, email: "" })); setEmailTaken(false); setErrors({}); document.getElementById("email")?.focus(); }}>Use another email</Button>
                  </>
                ) : (
                  <Button type="submit" busy={busy} busyLabel={signingUp ? (site ? "Creating, then reading…" : "Creating…") : "Signing in…"}>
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
