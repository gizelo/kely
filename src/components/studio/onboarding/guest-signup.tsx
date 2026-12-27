"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "../icons";
import { postsPath } from "../paths";
import { Button } from "../ui";
import { EmailForm } from "./account";

type Props = {
  brandId?: string;
  brandName?: string;
  onBack?: () => void;
  form?: boolean;
  dialog?: boolean;
  onBusyChange?: (busy: boolean) => void;
};

export function GuestSignup({ brandId, brandName, onBack, form = false, dialog, onBusyChange }: Props) {
  const [creating, setCreating] = useState(form);
  const [busy, setBusy] = useState(false);
  const memory = brandName ? `I’ll remember ${brandName}’s style for next time.` : "I’ll remember your business’s style for next time.";

  if (!creating && onBack) return (
    <section className="access-content access-offer">
      <div role="status"><span><Icon name="check" size={16} /></span> Download started</div>
      <h2>Want to save this post?</h2>
      <p>Create a free account to keep your edits and photos. {memory}</p>
      <div className="access-actions">
        <Button onClick={() => setCreating(true)}>Create free account</Button>
        <Button variant="link" onClick={onBack}>Maybe later</Button>
      </div>
    </section>
  );
  return (
    <section className="access-content">
      {!dialog && (onBack ? <Button variant="link" icon="back" onClick={onBack} disabled={busy}>Back to post</Button> :
        <Link className="k-link" href={brandId ? postsPath(brandId) : "/studio"} aria-disabled={busy} onClick={event => { if (busy) event.preventDefault(); }}><Icon name="back" size={18} />Back to workspace</Link>)}
      {onBack ? <h2>{dialog ? "Save your work" : "Save your first post"}</h2> : <h1>Save your workspace</h1>}
      <p>{dialog ? "You’ve used your free post and changes. Create an account to keep this work. New posts and changes come with membership, which isn’t open yet." : memory}</p>
      <EmailForm mode="upgrade" stay={dialog} brandId={brandId} onBusyChange={value => { setBusy(value); onBusyChange?.(value); }} />
      {dialog && <Button variant="link" onClick={onBack} disabled={busy}>Back to my work</Button>}
    </section>
  );
}
