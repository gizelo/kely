"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, messageOf } from "./client";
import { Icon } from "./icons";
import { Button, Problem } from "./ui";
import { GuestSignup } from "./onboarding/guest-signup";
import type { ShellUser } from "./shell";
import type { BrandRef } from "./view";

const PlanContext = createContext<() => void>(() => {});
export const usePlan = () => useContext(PlanContext);

export function PlanProvider({ user, brand, pictures = [], children }: { user: ShellUser; brand?: BrandRef | null; pictures?: string[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [requested, setRequested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    ref.current?.showModal();
    ref.current?.querySelector<HTMLElement>("input, section .k-btn")?.focus();
  }, [open]);
  function close() { ref.current?.close(); setOpen(false); }
  async function join() {
    setBusy(true);
    setError("");
    try { await api.requestAccess(); setRequested(true); }
    catch (failure) { setError(messageOf(failure)); }
    finally { setBusy(false); }
  }
  return <PlanContext.Provider value={() => setOpen(true)}>
    {children}
    {open && <dialog ref={ref} className="k-plan" aria-label={user.canRegister ? "Save your work" : "Kely membership"}
      onCancel={close} onClick={event => { if (event.target === ref.current) close(); }}>
      <div>
        <button className="k-plan-close" aria-label="Close" onClick={close}><Icon name="x" size={20} /></button>
        {user.canRegister ? <GuestSignup brandId={brand?.id} brandName={brand?.name} onBack={close} form dialog /> :
          <section className="is-offer">
            {pictures.length > 0 && <div className="k-plan-photos" aria-hidden="true">{pictures.slice(0, 3).map(url => <img key={url} src={url} alt="" />)}</div>}
            <h2>{requested ? "You’re on the list" : `Keep creating for ${brand?.name ?? "your business"}`}</h2>
            {requested ? <p role="status">I’ll email you when membership opens. Your posts stay here, ready to copy and download.</p> : <>
              <p>You’ve used your free post and changes. Your work is saved and you can always download it.</p>
              <ul>{["New posts whenever you have news", "Your photos, style and feedback in every post", "Changes to captions and slides in chat"].map(line =>
                <li key={line}><Icon name="check" size={18} />{line}</li>)}</ul>
              <p>Membership isn’t open yet. Join the waitlist, it’s free.</p>
              {error && <Problem>{error}</Problem>}
              <Button busy={busy} busyLabel="Saving…" onClick={() => void join()}>Join the waitlist</Button>
            </>}
            <Button variant="link" onClick={close}>{requested ? "Back to my work" : "Maybe later"}</Button>
          </section>}
      </div>
    </dialog>}
  </PlanContext.Provider>;
}
