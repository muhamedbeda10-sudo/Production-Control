"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useConfirm } from "@/components/dialogs";

// Work typed or paid for and not saved yet (audit UI2-2): a reviewed AI read of papers, material figures, attendance
// typed on Shifts. While a screen holds some, closing the tab or reloading asks first (beforeunload), the new-version
// reload waits (UpdateNotice reads hasUnsaved), and a popup's way out asks before it drops it (useLeaveGuard).

/** How many screens hold unsaved work now. */
let holding = 0;
/** Whether any screen holds unsaved work: the new-version reload waits (UpdateNotice). */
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

/** useUnsaved, and `guard(go)` for a popup's ways out (Close, Escape, the dim behind it, Cancel, Back): with nothing
 *  to lose it goes at once, else it asks first. Render `dialog`. */
export function useLeaveGuard(what: string | null | false | undefined): { guard: (go: () => void) => void; dialog: ReactNode } {
  useUnsaved(what);
  const [confirm, dialog] = useConfirm();
  const whatRef = useRef(what);
  useEffect(() => { whatRef.current = what; });
  const guard = (go: () => void) => {
    const lost = whatRef.current;
    if (!lost) { go(); return; }
    void confirm({ title: "Leave without saving?", body: `${lost} will be lost: nothing of it is saved yet.`, confirmLabel: "Leave and lose it", keepLabel: "Keep editing", danger: true }).then((ok) => { if (ok) go(); });
  };
  return { guard, dialog };
}
