"use client";

import { useEffect } from "react";

// Work typed and not saved yet (audit UI2-2). While a screen holds some, closing the tab or reloading asks first
// (beforeunload) and the new-version reload waits (newVersion.ts reads hasUnsaved).

/** How many screens hold unsaved work now. */
let holding = 0;
/** Whether any screen holds unsaved work: the new-version reload waits (newVersion.ts). */
export const hasUnsaved = () => holding > 0;

/** `what` (e.g. "The reviewed rows"): this screen holds it unsaved; null / "" / false: nothing to lose. */
export function useUnsaved(what: string | null | false | undefined): void {
  const on = !!what;
  useEffect(() => {
    if (!on) return;
    holding++;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; }; // the browser's own "Leave site?"
    window.addEventListener("beforeunload", ask);
    return () => { holding--; window.removeEventListener("beforeunload", ask); };
  }, [on]);
}
