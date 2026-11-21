"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { KelyLogo } from "../identity";

export function StudioAuthForm({ mode, signupEnabled }: { mode: "sign-in" | "sign-up"; signupEnabled: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signingUp = mode === "sign-up";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = { name: String(form.get("name") ?? "").trim(), email: String(form.get("email") ?? "").trim(), password: String(form.get("password") ?? "") };
    setBusy(true);
    setError("");
    const response = await fetch(`/api/auth/${mode}/email`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(signingUp ? values : { email: values.email, password: values.password }),
    }).catch(() => null);
    if (response?.ok) {
      window.location.assign("/studio");
      return;
    }
    const body = await response?.json().catch(() => null);
    setError(body?.message ?? body?.error?.message ?? "We could not reach the studio. Try again.");
    setBusy(false);
  }

  return (
    <main className="studio-auth" id="main-content">
      <section className="studio-card" aria-labelledby="studio-auth-title">
        <KelyLogo />
        <h1 id="studio-auth-title" className="studio-page-title">{signingUp ? "Create your studio account" : "Sign in to the studio"}</h1>
        {signingUp && !signupEnabled ? (
          <p className="studio-alert" role="alert">Account creation is closed. Start the studio with <code>node scripts/studio-dev.mjs</code> to enable local sign-up.</p>
        ) : (
          <form className="studio-form" onSubmit={event => void submit(event)}>
            {signingUp && <label>Name<input name="name" autoComplete="name" required maxLength={100} /></label>}
            <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
            <label>Password<input name="password" type="password" autoComplete={signingUp ? "new-password" : "current-password"} required minLength={10} maxLength={128} /></label>
            {error && <p className="studio-alert" role="alert">{error}</p>}
            <button className="button primary" type="submit" disabled={busy}>{signingUp ? "Create account" : "Sign in"}</button>
          </form>
        )}
        <p className="studio-muted" style={{ marginTop: 16 }}>
          {signingUp ? <>Already have an account? <Link href="/studio/sign-in">Sign in</Link></> : signupEnabled ? <>New here? <Link href="/studio/sign-up">Create an account</Link></> : null}
        </p>
      </section>
    </main>
  );
}
