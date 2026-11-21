"use client";

import { useEffect, useRef, useState } from "react";

const BASE_TITLE = "Kely";

/**
 * While a long step runs the tab title says so; when it ends the title says the result and, if the owner allowed it,
 * the browser shows a notification. Nothing is sent anywhere: this only works while the tab stays open.
 */
export function useTabSignal(running: boolean, runningTitle: string, doneTitle: string, doneMessage: string) {
  const wasRunning = useRef(running);
  useEffect(() => {
    if (running) {
      document.title = `◐ ${runningTitle} · ${BASE_TITLE}`;
    } else if (wasRunning.current) {
      document.title = `● ${doneTitle} · ${BASE_TITLE}`;
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
        try { new Notification(BASE_TITLE, { body: doneMessage, icon: "/icon.svg" }); } catch { /* Some browsers allow notifications only from a service worker. */ }
      }
    }
    wasRunning.current = running;
  }, [running, runningTitle, doneTitle, doneMessage]);
  useEffect(() => {
    const reset = () => { if (document.visibilityState === "visible" && !wasRunning.current && document.title.startsWith("●")) document.title = BASE_TITLE; };
    const timer = setInterval(reset, 15000);
    return () => clearInterval(timer);
  }, []);
}

/** Offers the browser notification once per tab; returns null when the browser has none or the owner already answered. */
export function useNotificationOffer() {
  const [state, setState] = useState<NotificationPermission | "unsupported">("unsupported");
  useEffect(() => setState(typeof Notification === "undefined" ? "unsupported" : Notification.permission), []);
  if (state !== "default") return null;
  return async () => setState(await Notification.requestPermission());
}

/** Seconds since `since`, ticking every second; null without a start time. */
export function useElapsed(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return since === null ? null : Math.max(0, Math.floor((now - since) / 1000));
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** When this browser started a long step, so the wait panel can show real elapsed time after a reload. */
export const startedAt = {
  mark(key: string) { try { sessionStorage.setItem(`kely:started:${key}`, String(Date.now())); } catch { /* private mode */ } },
  read(key: string): number | null {
    try { const value = Number(sessionStorage.getItem(`kely:started:${key}`)); return Number.isFinite(value) && value > 0 ? value : null; } catch { return null; }
  },
  clear(key: string) { try { sessionStorage.removeItem(`kely:started:${key}`); } catch { /* private mode */ } },
};

/** The stored start time, read after mount so the server render and the first client render agree. */
export function useStartedAt(key: string): number | null {
  const [value, setValue] = useState<number | null>(null);
  useEffect(() => setValue(startedAt.read(key)), [key]);
  return value;
}
