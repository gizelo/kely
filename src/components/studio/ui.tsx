"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { Icon, type IconName } from "./icons";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary: the one next step, in the accent. plain: a smaller choice beside it. link: a quiet way out. */
  variant?: "primary" | "plain" | "link";
  small?: boolean;
  busy?: boolean;
  busyLabel?: string;
  icon?: IconName;
};

export function Button({ variant = "primary", small, busy, busyLabel, icon, children, className, disabled, ...rest }: ButtonProps) {
  const look = variant === "link" ? "k-link" : `k-btn${variant === "plain" ? " is-plain" : ""}${small ? " is-small" : ""}`;
  return (
    <button type="button" {...rest} className={`${look}${className ? ` ${className}` : ""}`} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? <span className="k-spin" aria-hidden="true" /> : icon && <Icon name={icon} size={small || variant === "link" ? 20 : 22} />}
      {busy && busyLabel ? busyLabel : children}
    </button>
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

export function IconButton({ icon, label, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "title" | "children"> & { icon: IconName; label: string }) {
  return <button type="button" className="k-round" {...rest} aria-label={label} title={label}><Icon name={icon} /></button>;
}

/** The brand's logo in a small square. A missing, broken or very wide logo would be unreadable there, so its initial stands in. */
export function BrandMark({ brand, size = 32 }: { brand: { name: string; logoUrl: string | null }; size?: number }) {
  const [plain, setPlain] = useState(!brand.logoUrl);
  const image = useRef<HTMLImageElement>(null);
  const judge = useCallback((node: HTMLImageElement) => setPlain(node.naturalWidth === 0 || node.naturalWidth > node.naturalHeight * 1.7), []);
  // The picture may have loaded before React attached its handlers.
  useEffect(() => {
    if (!brand.logoUrl) return setPlain(true);
    if (image.current?.complete) judge(image.current); else setPlain(false);
  }, [brand.logoUrl, judge]);
  return (
    <span className={`k-mark${plain ? " is-letter" : ""}`} style={{ width: size, height: size, fontSize: size * 0.52 }} aria-hidden="true">
      {plain || !brand.logoUrl ? [...brand.name.trim()][0]?.toUpperCase() : <img ref={image} src={brand.logoUrl} alt="" onLoad={event => judge(event.currentTarget)} onError={() => setPlain(true)} />}
    </span>
  );
}

export type Stage = { label: string; state?: "done" | "now" | "todo" };

const STAGE_WORDS: Record<NonNullable<Stage["state"]>, string> = { done: "Done: ", now: "Now: ", todo: "Later: " };

export function Steps({ stages }: { stages: Stage[] }) {
  return (
    <ul className="k-steps" role="status">
      {stages.map(({ label, state = "todo" }) => (
        <li key={label} className={`is-${state}`}>
          <i aria-hidden="true">{state === "done" ? <Icon name="check" size={18} /> : state === "now" ? <span className="k-spin" /> : null}</i>
          <span><span className="k-visually-hidden">{STAGE_WORDS[state]}</span>{label}</span>
        </li>
      ))}
    </ul>
  );
}

export function SiteFrame({ host, children }: { host: string; children?: ReactNode }) {
  return (
    <div className="k-site">
      <div className="k-site-bar"><i /><i /><i /><span><Icon name="globe" size={16} /><b>{host}</b></span></div>
      {children ?? <div className="k-bones"><i className="is-pic" /><i style={{ width: "72%" }} className="is-title" /><i /><i style={{ width: "88%" }} /><i style={{ width: "46%" }} /></div>}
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
export function Toast({ message, onDone, undo }: { message: string; onDone: () => void; undo?: () => void }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDone, undo ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [message, onDone, undo]);
  return <div className="k-toast-region" role="status" aria-live="polite">{message ? <div className="k-toast">{message}{undo && <button type="button" onClick={() => { undo(); onDone(); }}>Undo</button>}</div> : null}</div>;
}

export function Segmented<V extends string>({ label, quiet, value, options, disabled, onChange }: { label: string; quiet?: boolean; value: V; options: { value: V; label: string; icon?: IconName }[]; disabled?: boolean; onChange: (value: V) => void }) {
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
      <span className={quiet ? "k-visually-hidden" : "k-label"} id={id}>{label}</span>
      <div className="k-seg" role="radiogroup" aria-labelledby={id}>
        {options.map((option, index) => (
          <button key={option.value} type="button" role="radio" className="k-chip" aria-checked={option.value === value} tabIndex={option.value === value ? 0 : -1} disabled={disabled}
            onClick={() => onChange(option.value)} onKeyDown={event => move(event, index)}>{option.icon && <Icon name={option.icon} size={20} />}{option.label}</button>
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

/** Asks before something that cannot be taken back. The safe answer comes first and gets the focus. */
export function Confirm({ title, children, keep, act, danger, busy, busyLabel, error, onKeep, onAct }: {
  title: string; children: ReactNode; keep: string; act: string; danger?: boolean; busy?: boolean; busyLabel?: string; error?: string; onKeep: () => void; onAct: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} role="alertdialog" className="k-confirm" aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`}
      onCancel={event => { event.preventDefault(); if (!busy) onKeep(); }} onClick={event => { if (!busy && event.target === ref.current) onKeep(); }}>
      <div>
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-text`}>{children}</p>
        {error && <Problem small>{error}</Problem>}
        <div>
          <Button variant="plain" disabled={busy} onClick={onKeep}>{keep}</Button>
          <Button className={danger ? "is-danger" : undefined} busy={busy} busyLabel={busyLabel} onClick={onAct}>{act}</Button>
        </div>
      </div>
    </dialog>
  );
}

export function Modal({ label, close, children, busy, onStep }: {
  label: string; close: () => void; children: ReactNode; busy?: boolean; onStep?: (amount: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Closed before it leaves the page, the dialog gives the focus back to the button that opened it.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector("textarea")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog className={onStep ? "post-dialog is-image" : "post-dialog"} aria-label={label} ref={ref}
      onCancel={event => { event.preventDefault(); if (!busy) close(); }}
      onClick={event => { if (!busy && event.target === ref.current) close(); }}
      onKeyDown={event => {
        if (event.key === "ArrowLeft") onStep?.(-1);
        if (event.key === "ArrowRight") onStep?.(1);
      }}>
      <div>
        <header><h2>{label}</h2><IconButton icon="x" label="Close" disabled={busy} onClick={close} /></header>
        {children}
      </div>
    </dialog>
  );
}
