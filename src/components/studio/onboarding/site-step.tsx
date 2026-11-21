"use client";

import { useState } from "react";
import { USER_FACT_URL } from "../../../shared/studio";
import { api, messageOf } from "../client";
import { Button, FieldError } from "../ui";
import { startedAt } from "../tab-signal";
import { factLineCount, linesToFacts, MAX_FACTS, nameFromSite, normaliseSite, type BrandVM } from "../view";

/**
 * Two ways in: a site address Kely reads, or a few lines about the product when there is no site or it won't open.
 * With `brand` it retries an existing brand; without, it creates the account's one brand.
 */
export function SiteStep({ brand, initialSite = "", tryAgainLabel = "Read my site" }: { brand?: BrandVM; initialSite?: string; tryAgainLabel?: string }) {
  const [site, setSite] = useState(initialSite || brand?.website.replace(/^https?:\/\//u, "") || "");
  const [text, setText] = useState("");
  const [name, setName] = useState(brand?.name ?? "");
  const [busy, setBusy] = useState<"" | "site" | "text">("");
  const [errors, setErrors] = useState<{ site?: string; text?: string; name?: string; form?: string }>({});

  async function readSite() {
    const url = normaliseSite(site);
    if (!url) return setErrors({ site: site.trim() ? "That doesn't look like a web address. Try something like yourproduct.com." : "Type your site's address, like yourproduct.com." });
    setErrors({});
    setBusy("site");
    try {
      let id = brand?.id;
      if (id) await api.updateBrand(id, { website: url });
      else id = (await api.createBrand({ name: nameFromSite(url), website: url, language: "en", examples: [] })).brand.id;
      startedAt.mark(`brand:${id}`);
      await api.analyzeBrand(id);
      window.location.assign(`/studio/brand/${id}`);
    } catch (failure) {
      setBusy("");
      setErrors({ form: messageOf(failure) });
    }
  }

  async function readText() {
    const found: typeof errors = {};
    if (text.trim().length < 40) found.text = "Write a few sentences: what the product does, for whom, and one thing that makes it different.";
    if (!brand && !name.trim()) found.name = "What's the product or company called?";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy("text");
    try {
      const url = normaliseSite(site) ?? "";
      const id = brand?.id ?? (await api.createBrand({ name: name.trim() || nameFromSite(url), website: url && brand ? url : "", language: "en", examples: [] })).brand.id;
      const facts = linesToFacts(text, brand?.facts ?? [], "", USER_FACT_URL);
      if (facts.length < factLineCount(text)) throw new Error(`Only ${facts.length} of those lines fit: a brand holds up to ${MAX_FACTS} facts. Shorten the text and try again.`);
      await api.updateBrand(id, { facts: [...(brand?.facts ?? []), ...facts], ...(brand ? { website: "" } : {}) });
      startedAt.mark(`brand:${id}`);
      await api.analyzeBrand(id);
      window.location.assign(`/studio/brand/${id}`);
    } catch (failure) {
      setBusy("");
      setErrors({ form: messageOf(failure) });
    }
  }

  return (
    <div className="s-sheet s-stack" style={{ gap: 14 }}>
      <form className="s-stack" style={{ gap: 14 }} onSubmit={event => { event.preventDefault(); void readSite(); }} noValidate>
        <div className="k-field">
          <label className="k-label" htmlFor="site">Website</label>
          <input className="k-input" id="site" inputMode="url" autoComplete="url" spellCheck={false} placeholder="yourproduct.com" maxLength={2000} value={site}
            onChange={event => { setSite(event.target.value); setErrors({}); }} aria-invalid={errors.site ? true : undefined} aria-describedby={errors.site ? "site-error" : undefined} />
          {errors.site && <FieldError id="site-error">{errors.site}</FieldError>}
        </div>
        <Button type="submit" variant={brand ? "secondary" : "primary"} busy={busy === "site"} busyLabel="Starting…" disabled={Boolean(busy)} style={{ alignSelf: "flex-start" }}>{tryAgainLabel}</Button>
      </form>
      <hr className="s-hr" />
      <form className="s-stack" style={{ gap: 14 }} onSubmit={event => { event.preventDefault(); void readText(); }} noValidate>
        {!brand && (
          <div className="k-field">
            <label className="k-label" htmlFor="brand-name">No site yet? What&apos;s it called?</label>
            <input className="k-input" id="brand-name" autoComplete="organization" maxLength={100} value={name} onChange={event => { setName(event.target.value); setErrors({}); }}
              aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "name-error" : undefined} />
            {errors.name && <FieldError id="name-error">{errors.name}</FieldError>}
          </div>
        )}
        <div className="k-field">
          <label className="k-label" htmlFor="about">{brand ? "Or paste what your product does" : "Then paste what your product does"}</label>
          <textarea className="k-textarea" id="about" maxLength={8000} placeholder="A few lines from your landing page or pitch deck. I'll split it into facts." value={text}
            onChange={event => { setText(event.target.value); setErrors({}); }} aria-invalid={errors.text ? true : undefined} aria-describedby={errors.text ? "about-error" : undefined} />
          {errors.text && <FieldError id="about-error">{errors.text}</FieldError>}
        </div>
        <Button type="submit" variant={brand ? "primary" : "secondary"} busy={busy === "text"} busyLabel="Starting…" disabled={Boolean(busy)} style={{ alignSelf: "flex-start" }}>Read this instead</Button>
      </form>
      {errors.form && <p className="k-field-error" role="alert">{errors.form}</p>}
    </div>
  );
}
