"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { api, messageOf, StudioRequestError } from "../client";
import { Icon } from "../icons";
import { StudioShell, type ShellUser } from "../shell";
import { Button, Problem, Toast } from "../ui";

const ACCOUNT = { href: "/studio/account", label: "Account" };
/** Guests and people with a personal code have a placeholder address, which is never shown. */
const shownEmail = (user: ShellUser) => (user.email.endsWith(".invalid") ? null : user.email);

function Row({ href, title, children }: { href: string; title: string; children: ReactNode }) {
  return <li><Link href={href}><span><b>{title}</b><small>{children}</small></span><Icon name="right" size={18} /></Link></li>;
}

export function AccountHome({ user, hasPassword }: { user: ShellUser; hasPassword: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const email = shownEmail(user);
  async function signOut() {
    setBusy(true);
    try { await api.signOut(); window.location.assign("/"); }
    catch (failure) { setBusy(false); setError(messageOf(failure)); }
  }
  return (
    <StudioShell user={user} back={{ href: "/studio" }}>
      <main id="main" className="acc" tabIndex={-1}>
        {user.guest ? <>
          <h1>You’re a guest</h1>
          <p>Your work stays in this browser for 7 days after your last visit.</p>
          {user.canRegister && <ul>
            <Row href="/studio/sign-up" title="Create an account">Keep your work and open it anywhere</Row>
            <Row href="/studio/sign-in" title="Sign in to another account">Your guest work won’t move there</Row>
          </ul>}
        </> : <>
          <h1>{user.name || "Your account"}</h1>
          {email && <p>{email}</p>}
          {(email || hasPassword) && <ul>
            {email && <Row href="/studio/account/contact" title="Contact information">Name and email</Row>}
            {hasPassword && <Row href="/studio/account/password" title="Password">Change how you sign in</Row>}
          </ul>}
          <div className="acc-out">
            <Button variant="plain" icon="leave" busy={busy} busyLabel="Signing out…" onClick={() => void signOut()}>Sign out</Button>
            {error && <Problem small>{error}</Problem>}
          </div>
        </>}
      </main>
    </StudioShell>
  );
}

export function ContactScreen({ user }: { user: ShellUser }) {
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Enter your name.");
    setBusy(true);
    setError("");
    try { await api.rename(name.trim()); setToast("Name saved."); router.refresh(); }
    catch (failure) { setError(messageOf(failure)); }
    finally { setBusy(false); }
  }
  return (
    <StudioShell user={user} back={ACCOUNT}>
      <main id="main" className="acc" tabIndex={-1}>
        <h1>Contact information</h1>
        <form onSubmit={event => void save(event)} noValidate>
          <label className="k-field"><span className="k-label">Name</span>
            <input className="k-input" autoComplete="name" maxLength={100} readOnly={busy} value={name} onChange={event => { setName(event.target.value); setError(""); }} /></label>
          <div className="k-field"><span className="k-label">Email</span><p>{user.email}</p><small>You sign in with this address. It can’t be changed here yet.</small></div>
          {error && <Problem small>{error}</Problem>}
          <Button type="submit" busy={busy} busyLabel="Saving…" disabled={name.trim() === user.name}>Save</Button>
        </form>
        <Toast message={toast} onDone={() => setToast("")} />
      </main>
    </StudioShell>
  );
}

export function PasswordScreen({ user }: { user: ShellUser }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!current) return setError("Enter your current password.");
    if (next.length < 10) return setError("Use at least 10 characters for the new password.");
    setBusy(true);
    setError("");
    try {
      await api.changePassword({ currentPassword: current, newPassword: next });
      setCurrent("");
      setNext("");
      setToast("Password changed.");
    } catch (failure) {
      setError(failure instanceof StudioRequestError && failure.code === "INVALID_PASSWORD" ? "That isn’t your current password." : messageOf(failure));
    } finally { setBusy(false); }
  }
  return (
    <StudioShell user={user} back={ACCOUNT}>
      <main id="main" className="acc" tabIndex={-1}>
        <h1>Password</h1>
        <form onSubmit={event => void save(event)} method="post" noValidate>
          <input type="hidden" name="email" autoComplete="username" value={user.email} />
          <label className="k-field"><span className="k-label">Current password</span>
            <input className="k-input" type="password" autoComplete="current-password" maxLength={128} readOnly={busy} value={current} onChange={event => { setCurrent(event.target.value); setError(""); }} /></label>
          <label className="k-field"><span className="k-label">New password</span>
            <input className="k-input" type="password" autoComplete="new-password" maxLength={128} readOnly={busy} value={next} onChange={event => { setNext(event.target.value); setError(""); }} />
            <small>At least 10 characters. Other devices will be signed out.</small></label>
          {error && <Problem small>{error}</Problem>}
          <Button type="submit" busy={busy} busyLabel="Saving…">Change password</Button>
        </form>
        <Toast message={toast} onDone={() => setToast("")} />
      </main>
    </StudioShell>
  );
}
