"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import { api, messageOf, StudioRequestError } from "../client";
import { Icon } from "../icons";
import { postsPath } from "../paths";
import { Bar } from "../shell";
import { Button, Problem } from "../ui";
import { normaliseSite, siteHost } from "../view";

/** Reads the site at once in an empty workspace. Otherwise a known site opens its business, and a new one is offered as another business. */
export async function startFromSite(site: string | null) {
  if (!site) return window.location.assign("/studio");
  const { brands } = await api.listBrands();
  const known = brands.find(brand => siteHost(brand.website) === siteHost(site));
  if (known) return window.location.assign(postsPath(known.id));
  if (brands.length > 0) return window.location.assign(withSite("/studio/brand/new", site));
  const { brand } = await api.createBrand({ website: site });
  await api.analyzeBrand(brand.id).catch(() => undefined);
  window.location.assign(`/studio/brand/${brand.id}`);
}

const withSite = (path: string, site: string | null) => site ? `${path}?site=${encodeURIComponent(site)}` : path;

type Entry = "sign-up" | "sign-in" | "upgrade";
type Errors = { email?: string; password?: string; form?: string; signIn?: boolean };

export function EmailForm({ mode, site = null, brandId, stay, leaveGuest, onBusyChange }: { mode: Entry; stay?: boolean; leaveGuest?: boolean; site?: string | null; brandId?: string; onBusyChange?: (busy: boolean) => void }) {
  const signup = mode !== "sign-in";
  const upgrade = mode === "upgrade";
  const id = useId();
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signedUp, setSignedUp] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const email = emailField.current!.value.trim();
    const password = passwordField.current!.value;
    const found: Errors = {};
    if (!/^\S+@\S+\.\S+$/u.test(email) || email.toLowerCase().endsWith(".invalid")) found.email = "Enter a valid email address.";
    if (signup ? password.length < 10 : !password) found.password = signup ? "Use at least 10 characters." : "Enter your password.";
    setErrors(found);
    if (found.email || found.password) {
      (found.email ? emailField : passwordField).current?.focus();
      return;
    }
    setBusy(true);
    onBusyChange?.(true);
    try {
      if (upgrade) {
        await api.upgradeGuest({ email, password });
        // A request typed for a post is waiting there.
        if (stay && window.location.pathname.startsWith("/studio/post/")) return window.location.reload();
        window.location.assign(brandId ? `${postsPath(brandId)}&saved=1` : "/studio?saved=1");
        return;
      }
      if (!signup) {
        await api.signIn({ email, password, leaveGuest: leaveGuest || undefined });
        window.location.assign(site ? withSite("/studio/brand/new", site) : "/studio");
        return;
      }
      await api.signUp({ name: email.split("@")[0].slice(0, 100), email, password });
    } catch (failure) {
      setBusy(false);
      onBusyChange?.(false);
      const code = failure instanceof StudioRequestError ? failure.code : "";
      const status = failure instanceof StudioRequestError ? failure.status : 0;
      if (signup && /ALREADY_EXISTS/iu.test(code)) {
        setErrors(upgrade ? { email: "That email already has an account. Use another email to save this work, or sign in without it.", signIn: true }
          : { email: "There’s already an account for this email.", signIn: true });
        emailField.current?.focus();
      } else if (upgrade && (status === 401 || code === "GUEST_CHANGED")) {
        setErrors({ form: "This guest session has changed. If you already saved your work, sign in to reopen it.", signIn: true });
      } else if (!signup && /INVALID/iu.test(code)) {
        setErrors({ form: "That email and password don’t match. Check both and try again." });
        passwordField.current?.focus();
      } else if (status === 400) {
        setErrors({ form: "Check your email address and password." });
      } else if (status === 429) {
        setErrors({ form: "Too many attempts. Please wait a minute and try again." });
      } else {
        setErrors({ form: messageOf(failure) });
      }
      return;
    }
    try {
      await startFromSite(site);
    } catch {
      setBusy(false);
      onBusyChange?.(false);
      setSignedUp(true);
    }
  }

  if (signedUp) return <><Problem small>Your account is ready, but the site couldn’t be read.</Problem><Link className="k-btn" href="/studio">Open workspace</Link></>;
  return (
    <form className="access-fields" onSubmit={submit} method="post" noValidate onChange={() => setErrors({})}>
      <div>
        <label htmlFor={`${id}-email`}>Email</label>
        <input ref={emailField} id={`${id}-email`} className="k-input" name="email" type="email" autoComplete="email" spellCheck={false} autoCapitalize="none"
          required maxLength={254} readOnly={busy} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? `${id}-email-error` : undefined} />
        {errors.email && <Problem small id={`${id}-email-error`}>{errors.email}</Problem>}
      </div>
      <div>
        <label htmlFor={`${id}-password`}>Password</label>
        <div className="access-password">
          <input ref={passwordField} id={`${id}-password`} className="k-input" name="password" type={visible ? "text" : "password"}
            autoComplete={signup ? "new-password" : "current-password"} required minLength={signup ? 10 : undefined} maxLength={128}
            readOnly={busy} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password || signup ? `${id}-help` : undefined} />
          <button type="button" onClick={() => setVisible(value => !value)} aria-label={visible ? "Hide password" : "Show password"}>
            <Icon name={visible ? "eyeOff" : "eye"} size={20} />
          </button>
        </div>
        {errors.password ? <Problem small id={`${id}-help`}>{errors.password}</Problem> : signup ? <small id={`${id}-help`}>At least 10 characters</small> : null}
      </div>
      {errors.form && <Problem small>{errors.form}</Problem>}
      {errors.signIn ? <Link className="k-btn" href={withSite("/studio/sign-in", site)}>Sign in</Link> :
        <Button type="submit" busy={busy} busyLabel={signup ? "Creating account…" : "Signing in…"}>
          {upgrade ? "Create free account" : signup ? "Create account" : "Sign in"}
        </Button>}
    </form>
  );
}

export function AccountScreen({ mode, site: siteParam, signupEnabled, guest = false, leavingWork = false }: { mode: "sign-up" | "sign-in"; site: string | null; signupEnabled: boolean; guest?: boolean; leavingWork?: boolean }) {
  const site = siteParam ? normaliseSite(siteParam) : null;
  const signup = mode === "sign-up";
  const closed = signup && !signupEnabled;
  return (
    <div className="k-page access-page">
      <a className="k-skip" href="#main">Skip to the form</a>
      <Bar>
        <span className="k-space" />
        {signup ? <Link className="k-link" href={withSite("/studio/sign-in", site)}>Sign in</Link>
          : guest ? <Link className="k-link" href="/">Try Kely free</Link>
          : signupEnabled ? <Link className="k-link" href={withSite("/studio/sign-up", site)}>Create account</Link> : null}
      </Bar>
      <main id="main" className="access-main" tabIndex={-1}>
        <section className="access-content">
          <h1>{closed ? "Sign up is closed" : signup ? "Create your account" : "Welcome back"}</h1>
          {closed ? <p>Already have an account? <Link href="/studio/sign-in">Sign in</Link> to open your workspace.</p> : <>
            <p>{signup ? (site ? `I’ll start by reading ${siteHost(site)}.` : "Save your posts, photos and business details in one place.") : "Sign in to pick up where you left off."}</p>
            {leavingWork && <p>What you made as a guest won’t move to that account. To keep it, <Link href="/studio/sign-up">create a new account</Link> instead.</p>}
            <EmailForm mode={mode} site={site} leaveGuest={leavingWork} />
          </>}
        </section>
      </main>
    </div>
  );
}
