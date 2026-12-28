"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Holds back a link pressed while there are unsaved edits. `leaving` is where it led; `leave` goes there, or to another
 * address, without asking again. Closing or reloading the tab is held back by the browser's own question.
 */
export function useUnsaved(dirty: boolean) {
  const [leaving, setLeaving] = useState<string | null>(null);
  const free = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { if (!free.current) { event.preventDefault(); event.returnValue = true; } };
    const click = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target || link.download || link.origin !== location.origin) return;
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.getAttribute("href")!.startsWith("#")) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaving(link.href);
    };
    window.addEventListener("beforeunload", unload);
    // On window and in the capture phase, so it runs before the router's own handler.
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("click", click, true);
    };
  }, [dirty]);
  const leave = useCallback((href: string) => { free.current = true; window.location.assign(href); }, []);
  return { leaving, stay: () => setLeaving(null), leave };
}
