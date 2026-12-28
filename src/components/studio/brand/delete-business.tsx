"use client";

import { useState } from "react";
import { api, messageOf } from "../client";
import { Button, Confirm } from "../ui";

export function DeleteBusiness({ brand, posts, leave = href => window.location.assign(href) }: { brand: { id: string; name: string }; posts: number; leave?: (href: string) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api.deleteBrand(brand.id);
      try { sessionStorage.removeItem(`kely:brief:${brand.id}`); } catch { /* Storage is optional. */ }
      leave("/studio");
    } catch (failure) {
      setBusy(false);
      setError(messageOf(failure));
    }
  }
  return (
    <div className="ob-delete">
      <p>Deletes the business, its posts and photos forever.</p>
      <Button variant="plain" className="is-danger" onClick={() => setAsking(true)}>Delete business</Button>
      {asking && <Confirm title={`Delete ${brand.name} forever?`} keep="Keep it" act="Delete forever" danger busy={busy} busyLabel="Deleting…" error={error}
        onKeep={() => { setAsking(false); setError(""); }} onAct={() => void remove()}>
        Its {posts > 1 ? `${posts} posts, ` : posts ? "post, " : ""}photos and everything I know about it will be deleted. This can’t be undone.
      </Confirm>}
    </div>
  );
}
