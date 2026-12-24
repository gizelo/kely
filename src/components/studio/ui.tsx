"use client";

import { useEffect, useId, useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { clock, useElapsed, useNotificationOffer } from "./tab-signal";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary: the one next step, in the accent. plain: a smaller choice beside it. link: a quiet way out. */
  variant?: "primary" | "plain" | "link";
  small?: boolean;
  busy?: boolean;
  busyLabel?: string;
};

export function Button({ variant = "primary", small, busy, busyLabel, children, className, disabled, ...rest }: ButtonProps) {
  const look = variant === "link" ? "k-link" : `k-btn${variant === "plain" ? " is-plain" : ""}${small ? " is-small" : ""}`;
  return (
    <button type="button" {...rest} className={`${look}${className ? ` ${className}` : ""}`} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy && variant !== "link" && <span className="k-spin" aria-hidden="true" />}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}

const flat = (text: string) => text.replace(/\s+/gu, " ");

/**
 * An underlined part of the sentence that the owner types over; it wraps with the sentence, which an input cannot do.
 * The browser owns the text while it is edited, so React renders only the first value and later ones are written by hand.
 */
export function Blank({ label, value, onChange, placeholder, onEnter, maxLength, disabled, invalid, describedBy, id }: { label: string; value: string; onChange: (value: string) => void; maxLength: number; placeholder?: string; onEnter?: () => void; disabled?: boolean; invalid?: boolean; describedBy?: string; id?: string }) {
  const field = useRef<HTMLSpanElement>(null);
  const first = useRef(value);
  useEffect(() => {
    // Browsers without plaintext-only throw or ignore it and stay on plain editing; pasted text is flattened either way.
    try { if (field.current && !disabled) field.current.contentEditable = "plaintext-only"; } catch { /* Stays "true". */ }
  }, [disabled]);
  useEffect(() => {
    if (field.current && flat(field.current.textContent ?? "") !== flat(value)) field.current.textContent = value;
  }, [value]);
  return (
    <span ref={field} id={id} className="k-f k-blank" role="textbox" tabIndex={disabled ? -1 : 0} contentEditable={!disabled} suppressContentEditableWarning spellCheck={false}
      aria-label={label} aria-placeholder={placeholder} aria-disabled={disabled || undefined} aria-invalid={invalid || undefined} aria-describedby={describedBy} data-placeholder={placeholder}
      onInput={event => {
        const typed = flat(event.currentTarget.textContent ?? "");
        const text = typed.slice(0, maxLength);
        if (text !== typed) {
          event.currentTarget.textContent = text;
          window.getSelection()?.selectAllChildren(event.currentTarget);
          window.getSelection()?.collapseToEnd();
        }
        // A leftover <br> would keep the placeholder away.
        if (!text.trim()) event.currentTarget.textContent = "";
        onChange(text.trim() ? text : "");
      }}
      onPaste={event => { event.preventDefault(); document.execCommand("insertText", false, flat(event.clipboardData.getData("text/plain"))); }}
      onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); onEnter?.(); } }}>{first.current}</span>
  );
}

/** A textarea as tall as its text; browsers without `field-sizing` are measured by hand. */
export function GrowingText({ fieldRef, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "ref"> & { fieldRef?: Ref<HTMLTextAreaElement> }) {
  const own = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!own.current || CSS.supports("field-sizing", "content")) return;
    own.current.style.height = "auto";
    own.current.style.height = `${own.current.scrollHeight + 6}px`;
  }, [rest.value]);
  return <textarea rows={1} {...rest} ref={node => { own.current = node; if (typeof fieldRef === "function") fieldRef(node); else if (fieldRef) fieldRef.current = node; }} />;
}

/** An underlined part of the sentence with a few fixed choices: the system's own list opens over the words. */
export function Pick<V extends string>({ label, value, options, onChange, disabled }: { label: string; value: V; options: { value: V; label: string }[]; onChange: (value: V) => void; disabled?: boolean }) {
  return (
    <span className="k-f k-pick">
      <span aria-hidden="true">{options.find(option => option.value === value)?.label ?? value}</span>
      <select aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value as V)}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </span>
  );
}

export type Stage = { label: string; state?: "done" | "now" | "todo" };

const STAGE_ICONS: Record<NonNullable<Stage["state"]>, ReactNode> = {
  done: <path d="M5 14l5.5 5.5L21 8" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />,
  now: <circle cx="13" cy="13" r="9.5" fill="var(--accent)" stroke="currentColor" strokeWidth="3" />,
  todo: <circle cx="13" cy="13" r="8" fill="none" stroke="currentColor" strokeWidth="2.5" />,
};
const STAGE_WORDS: Record<NonNullable<Stage["state"]>, string> = { done: "Done: ", now: "Now: ", todo: "Later: " };

export function Steps({ stages }: { stages: Stage[] }) {
  return (
    <ul className="k-steps" role="status">
      {stages.map(({ label, state = "todo" }) => (
        <li key={label} className={state}>
          <svg viewBox="0 0 26 26" aria-hidden="true">{STAGE_ICONS[state]}</svg>
          <span><span className="k-visually-hidden">{STAGE_WORDS[state]}</span>{label}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Under a wait: how long it has run and usually takes, that the owner may leave, and the browser notification while it can
 * still be offered. The start time comes from the server, so it survives a reload. `slow` replaces `usually` once true.
 */
export function WaitActions({ since, usually, slow, children }: { since: number | null; usually: string; slow?: { after: number; text: string }; children?: ReactNode }) {
  const elapsed = useElapsed(since);
  const notify = useNotificationOffer();
  const expected = slow && elapsed !== null && elapsed >= slow.after ? slow.text : usually;
  return (
    <div className="k-go">
      {notify && <Button onClick={() => void notify()}>Tell me when it&apos;s done</Button>}
      {children}
      <p><span suppressHydrationWarning>{elapsed === null ? "" : `${clock(elapsed)} so far, `}{expected}.</span> You can close this page; the work goes on.</p>
    </div>
  );
}

export function Problem({ children, small, live = true, id }: { children: ReactNode; small?: boolean; live?: boolean; id?: string }) {
  return (
    <div className={`k-bad${small ? " is-small" : ""}`} role={live ? "alert" : undefined} id={id}>
      <svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="12" fill="currentColor" /><path d="M13 7v7M13 18.4v.2" stroke="var(--ground)" strokeWidth="3" strokeLinecap="round" /></svg>
      <span>{children}</span>
    </div>
  );
}

/** A short confirmation that goes away after a few seconds; `message` changing to a new value shows it again. */
export function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDone, 4000);
    return () => clearTimeout(timer);
  }, [message, onDone]);
  return <div className="k-toast-region" role="status" aria-live="polite">{message ? <div className="k-toast">{message}</div> : null}</div>;
}

export function Segmented<V extends string>({ label, value, options, disabled, onChange }: { label: string; value: V; options: { value: V; label: string }[]; disabled?: boolean; onChange: (value: V) => void }) {
  const id = useId();
  function move(event: React.KeyboardEvent, index: number) {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const at = (index + step + options.length) % options.length;
    onChange(options[at].value);
    (event.currentTarget.parentElement?.children[at] as HTMLElement | undefined)?.focus();
  }
  return (
    <div className="k-field">
      <span className="k-label" id={id}>{label}</span>
      <div className="k-seg" role="radiogroup" aria-labelledby={id}>
        {options.map((option, index) => (
          <button key={option.value} type="button" role="radio" className="k-chip" aria-checked={option.value === value} tabIndex={option.value === value ? 0 : -1} disabled={disabled}
            onClick={() => onChange(option.value)} onKeyDown={event => move(event, index)}>{option.label}</button>
        ))}
      </div>
    </div>
  );
}

/** Development only: says plainly that the text on screen is placeholder output, not a model's. */
export function CannedStrip({ canned }: { canned: boolean }) {
  if (!canned) return null;
  return <p className="k-canned" role="note">Placeholder output: this server runs without model calls, so the text here was not written by a model.</p>;
}
