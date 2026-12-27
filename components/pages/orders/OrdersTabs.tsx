"use client";

import { useSearchParams } from "next/navigation";
import { ViewTabs } from "@/components/pages/ViewTabs";

export type OrdersPart = "push" | "now" | "asked" | "finished";
const PARTS: readonly [OrdersPart, string][] = [["push", "To push"], ["now", "Working now"], ["asked", "Asked for"], ["finished", "Finished"]];

/** The questions of Orders, one press apart; the day, the line and the type picked go along. */
export function OrdersTabs({ here }: { here: OrdersPart }) {
  const sp = useSearchParams(), to = (part: OrdersPart) => {
    const q = new URLSearchParams(part === "push" ? {} : { view: part });
    for (const k of ["day", "shift", "line", "type"]) { const v = sp.get(k); if (v) q.set(k, v); }
    return q.size ? `/orders?${q}` : "/orders";
  };
  return <ViewTabs label="Orders" value={here} tabs={PARTS.map(([value, label]) => ({ value, label, href: to(value) }))} />;
}
