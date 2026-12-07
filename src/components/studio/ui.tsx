"use client";

import Link from "next/link";
import { useEffect, useId, type ButtonHTMLAttributes, type ReactNode } from "react";
import { clock, useElapsed, useNotificationOffer } from "./tab-signal";

const ICON_PATHS = {
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></>,
  warning: <><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="3" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  refresh: <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />,
  source: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
} as const;

export type IconName = keyof typeof ICON_PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICON_PATHS[name]}
    </svg>
  );
}

export function Wordmark({ size = 28, href, onDark, label = "Kely home" }: { size?: number; href?: string; onDark?: boolean; label?: string }) {
  const inner = <><span className="k-wordmark-dash" aria-hidden="true">—</span><span className="k-wordmark-name" aria-hidden="true">kely</span></>;
  const className = `k-wordmark${onDark ? " on-dark" : ""}`;
  return href
    ? <Link className={className} href={href} style={{ fontSize: size }} aria-label={label}>{inner}</Link>
    : <span className={className} style={{ fontSize: size }} role="img" aria-label="Kely">{inner}</span>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "dark" | "quiet" | "ghost-dark";
  size?: "small" | "tiny" | "large";
  busy?: boolean;
  busyLabel?: string;
  icon?: IconName;
};

/** Keeps its width while busy, shows a spinner and a verb in progress. */
export function Button({ variant = "secondary", size, busy, busyLabel, icon, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} className={`k-btn k-btn-${variant}${size ? ` k-btn-${size}` : ""}${className ? ` ${className}` : ""}`} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? <span className="k-spin" aria-hidden="true" /> : icon ? <Icon name={icon} size={size === "small" || size === "tiny" ? 16 : 20} /> : null}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}

export function KelySays({ children, sub, speaker = "— Kely", wide, small, arrive, live }: { children: ReactNode; sub?: ReactNode; speaker?: string; wide?: boolean; small?: boolean; arrive?: boolean; live?: boolean }) {
  return (
    <div className={`k-bubble k-bubble-kely${wide ? " k-bubble-wide" : ""}${small ? " k-bubble-small" : ""}${arrive ? " k-arrive" : ""}`} aria-live={live ? "polite" : undefined}>
      <span className="k-speaker">{speaker}</span>
      {children}
      {sub && <span className="k-bubble-sub">{sub}</span>}
    </div>
  );
}

export function OwnerSays({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="k-bubble k-bubble-owner">
      <span className="k-speaker"><span>— You</span>{action}</span>
      {children}
    </div>
  );
}

export type Stage = { label: string; state?: "done" | "now" | "todo" };

/**
 * The honest wait: what Kely does, how long it usually takes, the elapsed time since the run started (recorded on the
 * server, so it survives a reload), and that the owner may leave. Stages are marked done or current only from the record.
 * `slow` replaces `usually` once the run has taken `after` seconds, so the longer estimate appears only when it is true.
 */
export function WaitPanel({ title, usually, slow, since, stages, leave, children }: { title: string; usually: string; slow?: { after: number; text: string }; since: number | null; stages: Stage[]; leave: string; children?: ReactNode }) {
  const elapsed = useElapsed(since);
  const expected = slow && elapsed !== null && elapsed >= slow.after ? slow.text : usually;
  const notify = useNotificationOffer();
  return (
    <div className="k-wait" role="status">
      <div className="k-wait-head"><span>— {title}</span><span className="k-wait-time" suppressHydrationWarning>{elapsed === null ? expected : `${clock(elapsed)} · ${expected}`}</span></div>
      <ol className="k-stages">
        {stages.map(stage => <li key={stage.label} className={stage.state ?? "todo"}>{stage.label}</li>)}
      </ol>
      <span className="k-wait-leave">{leave}</span>
      {(notify || children) && (
        <div className="k-wait-actions k-on-dark">
          {notify && <Button variant="ghost-dark" size="small" onClick={() => void notify()}>Tell me in the browser when it&apos;s done</Button>}
          {children}
        </div>
      )}
    </div>
  );
}

export function InlineError({ title, children, live = true }: { title: string; children?: ReactNode; live?: boolean }) {
  return (
    <div className="k-inline-error" role={live ? "alert" : undefined}>
      <Icon name="alert" />
      <span><b>{title}</b>{children ? <> {children}</> : null}</span>
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <div className="k-length-note" role="note"><Icon name="warning" size={18} /><span>{children}</span></div>;
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return <span className="k-field-error" id={id}>{children}</span>;
}

/** A short confirmation that fades after a few seconds; `message` changing to a new value shows it again. */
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
    const next = options[(index + step + options.length) % options.length];
    onChange(next.value);
    (event.currentTarget.parentElement?.children[(index + step + options.length) % options.length] as HTMLElement | undefined)?.focus();
  }
  return (
    <div className="k-field">
      <span className="k-label" id={id}>{label}</span>
      <div className="k-seg" role="radiogroup" aria-labelledby={id}>
        {options.map((option, index) => (
          <button key={option.value} type="button" role="radio" className="k-seg-option" aria-checked={option.value === value} tabIndex={option.value === value ? 0 : -1} disabled={disabled}
            onClick={() => onChange(option.value)} onKeyDown={event => move(event, index)}>{option.label}</button>
        ))}
      </div>
    </div>
  );
}

export function Checkbox({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="k-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span className="k-check-box" aria-hidden="true" />
      {children}
    </label>
  );
}

export function Progress({ total, current }: { total: number; current: number }) {
  return (
    <span className="k-progress" aria-hidden="true">
      {Array.from({ length: total }, (_, index) => <i key={index} className={index < current ? "done" : index === current ? "now" : undefined} />)}
    </span>
  );
}

/** Development only: says plainly that the text on screen is placeholder output, not a model's. */
export function CannedStrip({ canned }: { canned: boolean }) {
  if (!canned) return null;
  return <p className="s-canned" role="note">Placeholder output: this server runs without model calls, so the text here was not written by a model.</p>;
}
