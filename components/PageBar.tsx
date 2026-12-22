"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

// A page's own bars (ADR 0130): its filters and its actions stand in the page, under its title. Only what the whole app
// shares goes up in the top bar: the day and the shift (components/flow/DayBar). docs/navigation.md has the rule.

/** A page's one row of filters and tools. */
export function PageBar({ className, children }: { className: string; children: ReactNode }) {
  return <div className={className}>{children}</div>;
}

/** A page's or a table's actions (Excel, PDF, saved views), at the end of the row they are drawn in. */
export function PageActions({ children }: { children: ReactNode }) {
  return <span className="page-actions no-print">{children}</span>;
}

const noSubscribe = () => () => {};
/** The day and the shift in the top bar's own place (#top-slot, components/AppNav). */
export function InTopBar({ children }: { children: ReactNode }) {
  const live = useSyncExternalStore(noSubscribe, () => true, () => false);
  const slot = live ? document.getElementById("top-slot") : null;
  return slot && createPortal(children, slot);
}
