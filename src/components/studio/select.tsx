"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";

/** One keyboard and light-dismiss model for account, business and choice popovers. */
export function Popover({ label, trigger, children, className = "", disabled, align = "left", listbox = false }: {
  label: string; trigger: ReactNode; children: ReactNode; className?: string; disabled?: boolean;
  align?: "left" | "right"; listbox?: boolean;
}) {
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const items = () => [...(panel.current?.querySelectorAll<HTMLElement>("a[href],button:enabled") ?? [])];
  function close() { setOpen(false); anchor.current?.focus({ preventScroll: true }); }
  useLayoutEffect(() => {
    if (!open || !panel.current || !anchor.current) return;
    if (disabled) { setOpen(false); return; }
    const box = panel.current;
    const button = anchor.current;
    function place() {
      const rect = button.getBoundingClientRect();
      const left = align === "right" ? rect.right - box.offsetWidth : rect.left;
      const below = innerHeight - rect.bottom - 20;
      const up = below < box.scrollHeight && rect.top - 20 > below;
      box.style.maxHeight = Math.max(0, up ? rect.top - 20 : below) + "px";
      box.style.left = Math.max(12, Math.min(left, document.documentElement.clientWidth - box.offsetWidth - 12)) + "px";
      box.style.top = (up ? rect.top - box.offsetHeight - 8 : rect.bottom + 8) + "px";
    }
    function dismiss(event: Event) {
      if (event.target instanceof Node && !box.contains(event.target) && !button.contains(event.target)) setOpen(false);
    }
    place();
    (box.querySelector<HTMLElement>("input,[aria-selected=\"true\"]") ?? items()[0])?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, align, disabled]);
  return <div className={`k-pop ${className}`} onKeyDown={event => {
    if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (event.target instanceof HTMLInputElement && ["Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!open) return setOpen(true);
    const all = items();
    const current = all.indexOf(document.activeElement as HTMLElement);
    const index = event.key === "Home" ? 0 : event.key === "End" ? all.length - 1 : current + (event.key === "ArrowUp" ? -1 : 1);
    all[(index + all.length) % all.length]?.focus();
  }}>
    <button type="button" className="k-pop-trigger" aria-label={label} disabled={disabled}
      aria-haspopup={listbox ? "listbox" : undefined} aria-expanded={open} aria-controls={open ? id : undefined}
      ref={anchor} onClick={() => setOpen(!open)}>{trigger}</button>
    {open && <div ref={panel} id={id} role={listbox ? "listbox" : "group"} aria-label={label} className="k-pop-panel"
      onClick={event => { if ((event.target as Element).closest("a,button")) close(); }}>{children}</div>}
  </div>;
}

export function Select({ label, value, options, onChange, disabled, className = "", name, search }: {
  search?: string; label: string; value: string; options: readonly { value: string; label: string; icon?: IconName }[];
  onChange: (value: string) => void; disabled?: boolean; className?: string; name?: string;
}) {
  const current = options.find(option => option.value === value);
  const [sought, setSought] = useState("");
  const shown = sought.trim() ? options.filter(option => option.label.toLowerCase().includes(sought.trim().toLowerCase())) : options;
  return <>
    {name && <input type="hidden" name={name} value={value} disabled={disabled} />}
    <Popover label={`${label}: ${current?.label ?? value}`} listbox={!search} disabled={disabled} className={`k-choice ${className}`}
      trigger={<>{current?.icon && <Icon name={current.icon} size={19} />}<span>{current?.label ?? value}</span><Icon name="down" size={16} /></>}>
      {search && <input type="search" className="k-pop-search" aria-label={search} placeholder={search} value={sought} onChange={event => setSought(event.target.value)} />}
      {search && !shown.length && <p>Nothing found.</p>}
      {shown.map(option => <button key={option.value} type="button" {...(search ? { "aria-pressed": value === option.value } : { role: "option", "aria-selected": value === option.value })}
        onClick={() => { setSought(""); onChange(option.value); }}>
        {option.icon && <Icon name={option.icon} size={19} />}<span>{option.label}</span>
        {value === option.value && <Icon name="check" size={17} />}
      </button>)}
    </Popover>
  </>;
}
