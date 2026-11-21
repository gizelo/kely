"use client";

import { useEffect, useState } from "react";
import { ARCHETYPE_SLOTS, type LookId, type SlideCheck, type SlideSpec } from "../../../shared/studio";
import { studioApi } from "../api";
import type { PostPanelProps } from "../types";
import { IllustrationOffer } from "./illustration-offer";
import { PostImages } from "./post-images";
import styles from "./visual.module.css";

const LOOK_LABELS: Record<LookId, string> = { editorial: "Editorial", index: "Index", block: "Block" };
const ARCHETYPE_LABELS: Record<SlideSpec["archetype"], string> = { cover: "Cover", number: "Number", quote: "Quote", list: "List", cta: "Closing", image: "Photo" };
const SLOT_LABELS: Record<string, string> = {
  eyebrow: "Label above", headline: "Headline", sub: "Supporting line", value: "Number", context: "Unit", label: "What it counts",
  value2: "Second number", context2: "Second unit", label2: "What the second counts", body: "Body", quote: "Quote", attribution: "Attribution",
  title: "Title", items: "Points", action: "Action", caption: "Caption",
};

const length = (text: string) => [...text].length;

function worst(checks: SlideCheck[] | undefined) {
  const errors = checks?.filter(check => check.severity === "error").length ?? 0;
  const warnings = checks?.filter(check => check.severity === "warning").length ?? 0;
  return errors ? { severity: "error", count: errors } : warnings ? { severity: "warning", count: warnings } : null;
}

function SlotEditor({ slide, onCancel, onSave, disabled }: { slide: SlideSpec; onCancel: () => void; onSave: (slots: SlideSpec["slots"]) => void; disabled: boolean }) {
  const rules = ARCHETYPE_SLOTS[slide.archetype];
  const [draft, setDraft] = useState<SlideSpec["slots"]>(() => {
    const initial: SlideSpec["slots"] = {};
    for (const [name, rule] of Object.entries(rules)) initial[name] = slide.slots[name] ?? (rule.items ? [] : "");
    return initial;
  });
  const problems = Object.entries(rules).flatMap(([name, rule]) => {
    const value = draft[name];
    if (Array.isArray(value)) {
      const filled = value.filter(item => item.trim());
      if (rule.items && (filled.length < rule.items[0] || filled.length > rule.items[1])) return [`${SLOT_LABELS[name] ?? name}: ${rule.items[0]}–${rule.items[1]} needed`];
      return value.some(item => length(item.trim()) > rule.maxChars) ? [`${SLOT_LABELS[name] ?? name}: too long`] : [];
    }
    if (rule.required && !value.trim()) return [`${SLOT_LABELS[name] ?? name}: required`];
    return length(value.trim()) > rule.maxChars ? [`${SLOT_LABELS[name] ?? name}: too long`] : [];
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (problems.length) return;
    const slots: SlideSpec["slots"] = {};
    for (const [name, value] of Object.entries(draft)) {
      if (Array.isArray(value)) {
        const items = value.map(item => item.trim()).filter(Boolean);
        if (items.length) slots[name] = items;
      } else if (value.trim()) slots[name] = value.trim();
    }
    onSave(slots);
  }

  const counter = (text: string, max: number) => <span className={styles.count} data-over={length(text.trim()) > max}>{length(text.trim())}/{max}</span>;

  return (
    <form className={styles.edit} onSubmit={submit} aria-label="Edit slide text">
      {Object.entries(rules).map(([name, rule]) => {
        const value = draft[name];
        const label = `${SLOT_LABELS[name] ?? name}${rule.required ? "" : " (optional)"}`;
        if (Array.isArray(value) && rule.items) {
          const [min, max] = rule.items;
          return (
            <fieldset key={name} className={styles.items} style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className={styles.label}>{label}, {min}–{max}</legend>
              {value.map((item, position) => (
                <div key={position} className={styles.itemRow}>
                  <label className={styles.field}>
                    <input aria-label={`Point ${position + 1}`} value={item} aria-invalid={length(item.trim()) > rule.maxChars} onChange={event => setDraft({ ...draft, [name]: value.map((old, index) => (index === position ? event.target.value : old)) })} />
                    {counter(item, rule.maxChars)}
                  </label>
                  <button type="button" className="button secondary" disabled={value.length <= min} onClick={() => setDraft({ ...draft, [name]: value.filter((_, index) => index !== position) })} aria-label={`Remove point ${position + 1}`}>Remove</button>
                </div>
              ))}
              {value.length < max && <button type="button" className="button secondary" onClick={() => setDraft({ ...draft, [name]: [...value, ""] })}>Add point</button>}
            </fieldset>
          );
        }
        const text = typeof value === "string" ? value : "";
        return (
          <label key={name} className={styles.field}>
            {label}
            {rule.maxLines > 1
              ? <textarea rows={Math.min(4, rule.maxLines)} value={text} aria-invalid={length(text.trim()) > rule.maxChars} onChange={event => setDraft({ ...draft, [name]: event.target.value })} />
              : <input value={text} aria-invalid={length(text.trim()) > rule.maxChars} onChange={event => setDraft({ ...draft, [name]: event.target.value })} />}
            {counter(text, rule.maxChars)}
          </label>
        );
      })}
      {problems.length > 0 && <p className="studio-muted" role="status">{problems.join(" · ")}</p>}
      <div className="studio-actions" style={{ marginTop: 0 }}>
        <button type="submit" className="button primary" disabled={disabled || problems.length > 0}>Save and re-render</button>
        <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Slide preview, look switcher, per-slide checks and inline text editing. Re-renders never call a model unless "Plan again" is used. */
export function SlidesPanel({ post, busy, update }: PostPanelProps) {
  const [current, setCurrent] = useState(0);
  const [editing, setEditing] = useState(false);
  const failedHere = post.status === "failed" && post.error?.step === "render";
  const plan = post.slides;
  const total = plan?.slides.length ?? 0;
  useEffect(() => { if (current >= total && total > 0) setCurrent(total - 1); }, [current, total]);
  if (!["text_final", "rendering", "ready"].includes(post.status) && !failedHere) return null;

  const rendering = post.status === "rendering";
  const locked = busy || rendering;
  const assets = plan ? plan.assetIds.map(id => post.assets.find(asset => asset.id === id)) : [];
  const rendered = plan !== null && assets.length === total && assets.every(Boolean);
  const slide = plan?.slides[current];
  const checks = plan?.checks?.[current] ?? [];
  const render = (input: Parameters<typeof studioApi.render>[1]) => void update(() => studioApi.render(post.id, input));

  return (
    <section className="studio-card" aria-labelledby="slides-title">
      <h2 id="slides-title">Slides</h2>
      {!plan && !rendering && (
        <>
          <p className="studio-muted">Kely picks a layout for each slide and fills it with lines from your final text, without adding anything new. Then you can switch the look and edit any slide by hand.</p>
          <div className="studio-actions">
            <button className="button primary" disabled={locked} onClick={() => render({})}>Design slides</button>
          </div>
          <div style={{ marginTop: 20 }}><PostImages post={post} disabled={locked} update={update} /></div>
        </>
      )}
      {rendering && <p role="status" className="studio-muted">{plan ? "Rendering slides…" : "Planning and rendering slides…"}</p>}
      {plan && (
        <p className="studio-muted">
          {total === 1 ? "Single image" : `Carousel of ${total} slides`} · {LOOK_LABELS[plan.look]} look
          {failedHere ? " · showing the last good render" : ""}
        </p>
      )}

      {plan && rendered && slide && (
        <div className={styles.layout}>
          <div className={styles.stage}>
            <div className={styles.frame} data-busy={rendering}>
              <img src={assets[current]!.url} alt={`Slide ${current + 1} of ${total}: ${ARCHETYPE_LABELS[slide.archetype]}`} width={1080} height={1350} />
            </div>
            {total > 1 && (
              <>
                <div className={styles.nav}>
                  <button className="button secondary" onClick={() => { setEditing(false); setCurrent(current - 1); }} disabled={current === 0} aria-label="Previous slide">←</button>
                  <span className="studio-muted" aria-live="polite">Slide {current + 1} of {total} · {ARCHETYPE_LABELS[slide.archetype]}</span>
                  <button className="button secondary" onClick={() => { setEditing(false); setCurrent(current + 1); }} disabled={current === total - 1} aria-label="Next slide">→</button>
                </div>
                <ol className={styles.thumbs} aria-label="All slides">
                  {assets.map((asset, index) => {
                    const flag = worst(plan.checks?.[index]);
                    return (
                      <li key={asset!.id}>
                        <button aria-current={index === current} aria-label={`Slide ${index + 1}${flag ? `, ${flag.count} ${flag.severity === "error" ? "problem" : "warning"}${flag.count > 1 ? "s" : ""}` : ""}`} onClick={() => { setEditing(false); setCurrent(index); }}>
                          <img src={asset!.url} alt="" />
                          {flag && <span className={styles.badge} data-severity={flag.severity} aria-hidden="true">{flag.count}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </div>

          <div className={styles.side}>
            <fieldset className={styles.looks} disabled={locked}>
              <legend>Look</legend>
              {(Object.keys(LOOK_LABELS) as LookId[]).map(look => (
                <button key={look} type="button" className="button secondary" aria-pressed={plan.look === look} onClick={() => plan.look !== look && render({ look })}>{LOOK_LABELS[look]}</button>
              ))}
            </fieldset>

            <div>
              <div className={styles.label}>Checks for this slide</div>
              {checks.length === 0
                ? <p className={styles.ok}>Within limits, no overflow, readable size, contrast passes WCAG, inside safe margins.</p>
                : (
                  <ul className={styles.checks}>
                    {checks.map((check, index) => (
                      <li key={index} data-severity={check.severity}>
                        <strong>{check.severity === "error" ? "Problem" : check.severity === "warning" ? "Warning" : "Note"}</strong>
                        {check.slot ? ` · ${SLOT_LABELS[check.slot.replace(/\[\d+\]$/u, "")] ?? check.slot}` : ""}: {check.message}
                      </li>
                    ))}
                  </ul>
                )}
            </div>

            <div>
              <div className={styles.label}>Text on this slide</div>
              {editing
                ? <SlotEditor key={`${current}-${plan.assetIds[current]}`} slide={slide} disabled={locked} onCancel={() => setEditing(false)} onSave={slots => {
                    setEditing(false);
                    render({ slides: plan.slides.map((spec, index) => (index === current ? { ...spec, slots } : spec)) });
                  }} />
                : <button className="button secondary" disabled={locked} onClick={() => setEditing(true)}>Edit text</button>}
            </div>

            <div>
              <div className={styles.label}>Layout</div>
              <p className="studio-muted" style={{ margin: "0 0 8px" }}>Planning again picks new layouts and lines from the final text and replaces your hand edits.</p>
              <button className="button secondary" disabled={locked} onClick={() => render({ replan: true })}>Plan slides again</button>
            </div>

            <PostImages post={post} disabled={locked} update={update} />
            <IllustrationOffer post={post} disabled={locked} update={update} />
          </div>
        </div>
      )}

      {failedHere && !rendered && (
        <div className="studio-actions">
          <button className="button primary" disabled={locked} onClick={() => render({})}>{plan ? "Render again" : "Design slides again"}</button>
        </div>
      )}
      {failedHere && rendered && (
        <div className="studio-actions">
          <button className="button secondary" disabled={locked} onClick={() => render({})}>Render again</button>
        </div>
      )}
    </section>
  );
}
