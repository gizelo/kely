"use client";

import { useState, type FormEvent } from "react";
import { api, messageOf } from "../client";
import { Button, Problem } from "../ui";
import { linesToFacts, MAX_FACTS, nameFromSite, normaliseSite, type BrandVM } from "../view";

/**
 * Two ways in: a site address Kely reads, or a few lines about the company when there is no site or it won't open.
 * With `brand` it retries an existing brand; without, it creates the account's one brand. `failed` is how the retry's
 * sentence begins and `detail` the reason given under it.
 */
export function SiteStep({ brand, initialSite = "", failed = "", detail = "" }: { brand?: BrandVM; initialSite?: string; failed?: string; detail?: string }) {
  const known = initialSite || brand?.website.replace(/^https?:\/\//u, "") || "";
  const [way, setWay] = useState<"site" | "words">("site");
  const [site, setSite] = useState(known);
  const [text, setText] = useState("");
  const [name, setName] = useState(brand?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choose = (next: typeof way) => { setWay(next); setError(""); };

  async function start(work: () => Promise<string>) {
    setError("");
    setBusy(true);
    try {
      const id = await work();
      await api.analyzeBrand(id);
      window.location.assign(`/studio/brand/${id}`);
    } catch (failure) {
      setBusy(false);
      setError(messageOf(failure));
    }
  }

  function readSite(event: FormEvent) {
    event.preventDefault();
    const url = normaliseSite(site);
    if (!url) return setError(site.trim() ? "That doesn't look like a web address. Try something like yourcompany.com." : "Type your site's address first, like yourcompany.com.");
    void start(async () => {
      if (!brand) return (await api.createBrand({ website: url })).brand.id;
      await api.updateBrand(brand.id, { website: url });
      return brand.id;
    });
  }

  function readWords(event: FormEvent) {
    event.preventDefault();
    if (!brand && !name.trim()) return setError("What's the company called?");
    if (text.trim().length < 40) return setError("Write a few sentences: what the company does, for whom, and one thing that makes it different.");
    const { facts, rejected } = linesToFacts(text, brand?.facts ?? []);
    if (rejected > 0) return setError(`Only ${facts.length} of those lines fit: a brand holds up to ${MAX_FACTS} facts. Shorten the text and try again.`);
    void start(async () => {
      const id = brand?.id ?? (await api.createBrand({ name: name.trim() || nameFromSite(""), website: "" })).brand.id;
      await api.updateBrand(id, { facts: [...(brand?.facts ?? []), ...facts], ...(brand ? { website: "" } : {}) });
      return id;
    });
  }

  const described = error ? "step-error" : undefined;
  if (way === "words") {
    return (
      <form className="k-box" onSubmit={readWords} noValidate>
        <h1 className="k-h is-m">
          {brand ? `Here's what ${brand.name} does.` : <>We&apos;re called <span className="k-nowrap"><input className="k-f" style={{ width: "9em" }} aria-label="Company name" autoComplete="organization" placeholder="your company" maxLength={100} value={name} aria-describedby={described} onChange={event => { setName(event.target.value); setError(""); }} />,</span> and here&apos;s what we do.</>}
        </h1>
        <div>
          <label className="k-visually-hidden" htmlFor="about">What the company does, for whom, and what makes it different</label>
          <textarea className="k-big is-s" id="about" maxLength={8000} placeholder="We repair vintage watches for collectors, and every repair comes with a two-year guarantee." value={text} aria-describedby={described} onChange={event => { setText(event.target.value); setError(""); }} />
        </div>
        {error && <Problem id="step-error">{error}</Problem>}
        <div className="k-go">
          <Button type="submit" icon="text" busy={busy} busyLabel="Starting…">Read this</Button>
          <Button variant="plain" icon="globe" disabled={busy} onClick={() => choose("site")}>Give a site instead</Button>
          <p>A few lines from your site or pitch deck are enough. I split them into facts.</p>
        </div>
      </form>
    );
  }
  const retry = Boolean(failed);
  return (
    <form className="k-box" onSubmit={readSite} noValidate>
      <h1 className={retry ? "k-h is-m" : "k-h"}>
        {retry ? `${failed} Check ` : "My site is "}
        <span className="k-nowrap"><input className="k-f" style={{ width: `${Math.min(18, Math.max(9.2, site.length * 0.56))}em` }} aria-label="Your website" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} placeholder="yourcompany.com" maxLength={2000} value={site} aria-invalid={error ? true : undefined} aria-describedby={described} onChange={event => { setSite(event.target.value); setError(""); }} />{retry ? "" : "."}</span>
        {retry && <> and try again.</>}
      </h1>
      {error && <Problem id="step-error">{error}</Problem>}
      <div className="k-go">
        <Button type="submit" icon={retry ? "again" : "globe"} busy={busy} busyLabel="Starting…">{retry && site.trim() === known ? "Read it again" : "Read my site"}</Button>
        <Button variant="plain" icon="pen" disabled={busy} onClick={() => choose("words")}>{retry ? "Tell me about it instead" : "I don't have a site"}</Button>
        <p>{detail || "I read the public pages, show you what I found, and then ask only about what isn't there."}</p>
      </div>
    </form>
  );
}
