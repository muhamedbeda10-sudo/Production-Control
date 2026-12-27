"use client";

import { useSearchParams } from "next/navigation";

export type RecordsTab = "look" | "rows" | "papers" | "machines" | "outside" | "attendance" | "stops";
/** What waits or stands on each view; null where it is not counted. */
export type TabCounts = Partial<Record<RecordsTab, number>>;
/** The day, the shift, the line, the period and the photo open go along from view to view. */
const CARRY = ["day", "shift", "lineOf", "from", "to", "paper"] as const;

/** A view of the day's records by its address; the machines and what is outside the orders stand on Today itself. */
export function useViewHref() {
  const sp = useSearchParams();
  return (view: RecordsTab, more: Record<string, string> = {}) => {
    const own = view === "machines" || view === "outside", q = new URLSearchParams(view === "machines" ? {} : { view });
    for (const k of CARRY) { const v = own && k !== "day" && k !== "shift" ? null : sp.get(k); if (v) q.set(k, v); }
    for (const [k, v] of Object.entries(more)) if (v) q.set(k, v); else q.delete(k);
    return `${own ? "/today" : "/records"}${q.size ? `?${q}` : ""}`;
  };
}
