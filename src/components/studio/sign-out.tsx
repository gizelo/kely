"use client";

import { useState } from "react";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => undefined);
    window.location.assign("/studio/sign-in");
  }
  return <button type="button" className="button secondary" style={{ minHeight: 36, padding: "6px 14px" }} disabled={busy} onClick={() => void signOut()}>Sign out</button>;
}
