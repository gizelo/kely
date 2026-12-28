"use client";

import { useEffect, useRef } from "react";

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
