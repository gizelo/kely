"use client";

import { useState, type FormEvent } from "react";
import { api, messageOf } from "../client";
import { Icon } from "../icons";
import { Button, Problem } from "../ui";
import { linesToFacts, MAX_FACTS, MIN_FACTS, normaliseSite, sentenceLines, toBrandVM, type BrandVM } from "../view";

type SiteStepProps = {
  brand?: BrandVM;
  initialSite?: string;
  failed?: string;
  detail?: string;
  onReading?: (brand: BrandVM) => void;
};

/** Keep the same business and any pending post when a public page needs another try. */
export function SiteStep({ brand, initialSite = "", failed = "", detail = "", onReading }: SiteStepProps) {
  const known = initialSite || brand?.website || "";
  const [way, setWay] = useState<"site" | "words">(brand && !known ? "words" : "site");
  const [site, setSite] = useState(known);
  const [text, setText] = useState("");
  const [name, setName] = useState(brand?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(brand?.id);
  const words = way === "words";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const url = normaliseSite(site);
    if (!words && !url) return setError("Enter a public link, like yourcompany.com.");
    if (words && !name.trim()) return setError("Enter your business name.");
    const saved = brand?.facts.filter(fact => fact.source === "user") ?? [];
    const { facts, rejected } = linesToFacts(sentenceLines(text), saved);
    const short = MIN_FACTS - saved.length - facts.length;
    if (words && short > 0) return setError(`Add ${short === 1 ? "one more sentence" : `${short} more sentences`}. Try what you offer, who it’s for and what makes it special.`);
    if (words && rejected) return setError(`I can keep up to ${MAX_FACTS} details. Remove ${rejected} lines and try again.`);

    setError("");
    setBusy(true);
    try {
      const fields = words ? { name: name.trim(), website: "" } : { website: url! };
      const id = created ?? (await api.createBrand(fields)).brand.id;
      setCreated(id);
      if (created || words) await api.updateBrand(id, words ? { ...fields, facts: [...saved, ...facts] } : fields);
      const next = await api.analyzeBrand(id);
      if (onReading) onReading(toBrandVM(next.brand));
      else window.location.assign(`/studio/brand/${id}`);
    } catch (failure) {
      setBusy(false);
      setError(messageOf(failure));
    }
  }

  return (
    <form className="ob-site" onSubmit={event => void submit(event)} noValidate>
      <h1>{words ? "Tell me about your business" : failed || "Add a business"}</h1>
      <p>{words ? "A few sentences are enough. I’ll use them to suggest your first post."
        : detail || "Share a website or a public social profile. I’ll look for your products, photos and writing style."}</p>
      {words ? <>
        <label className="k-field">
          <span className="k-label">Business name</span>
          <input className="k-input" autoComplete="organization" placeholder="Alba Bakery" maxLength={100} disabled={busy}
            value={name} onChange={event => { setName(event.target.value); setError(""); }} />
        </label>
        <label className="k-field">
          <span className="k-label">What you do</span>
          <textarea className="k-textarea" rows={5} maxLength={8000} disabled={busy}
            placeholder={"We bake sourdough and pastries.\nWe serve our neighborhood in Bristol.\nOur pistachio croissants are only available on Saturdays."}
            value={text} onChange={event => { setText(event.target.value); setError(""); }} />
        </label>
      </> : <label className="ob-url">
        <Icon name="globe" />
        <input aria-label="Your website" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} disabled={busy}
          placeholder="Paste your website or social profile" maxLength={2000} value={site} onChange={event => { setSite(event.target.value); setError(""); }} />
      </label>}
      {error && <Problem id="step-error">{error}</Problem>}
      <div className="k-go">
        <Button type="submit" busy={busy} busyLabel="Starting…">{!words && failed && site.trim() === known ? "Try again" : "Continue"} <Icon name="right" size={18} /></Button>
        <Button variant="link" disabled={busy} onClick={() => { setWay(words ? "site" : "words"); setError(""); }}>
          {words ? "Use a link instead" : failed ? "Describe my business instead" : "I don’t have a website"}
        </Button>
      </div>
    </form>
  );
}
