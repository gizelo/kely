"use client";

import { useCallback, useEffect, useState } from "react";

/** Text that survives a reload of this tab. Storage is optional: without it the value lives in memory. */
export function useStored(key: string): [string, (value: string) => void] {
  const [value, setValue] = useState("");
  useEffect(() => {
    try { setValue(sessionStorage.getItem(key) ?? ""); } catch { /* In-memory only. */ }
  }, [key]);
  const store = useCallback((next: string) => {
    setValue(next);
    try { if (next) sessionStorage.setItem(key, next); else sessionStorage.removeItem(key); } catch { /* In-memory only. */ }
  }, [key]);
  return [value, store];
}
