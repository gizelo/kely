"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `load` every `intervalMs` while `active`, and hands each result to `apply`. A failed poll is retried on the
 * next tick; a poll still in flight is never overlapped. `apply` may change between renders.
 */
export function usePolling<T>(active: boolean, load: () => Promise<T>, apply: (value: T) => void, intervalMs = 2000) {
  const latest = useRef({ load, apply });
  latest.current = { load, apply };
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const value = await latest.current.load();
        if (!stopped) latest.current.apply(value);
      } catch {
        // The next tick tries again; the screen keeps what it has.
      }
      if (!stopped) timer = setTimeout(() => void tick(), intervalMs);
    };
    timer = setTimeout(() => void tick(), intervalMs);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, intervalMs]);
}
