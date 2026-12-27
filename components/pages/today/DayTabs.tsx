"use client";

import { useSearchParams } from "next/navigation";
import { ViewTabs } from "@/components/pages/ViewTabs";

/** The parts of Today, from any of them: the machines, every row with its paper, the people and the stops. */
export type DayPart = "machines" | "rows" | "people";
/** The views a part opens on, and where each stands. */
const PARTS: readonly [DayPart, string, string][] = [["machines", "Machines", "/today"], ["rows", "All rows", "/records?view=rows"], ["people", "People and stops", "/records?view=attendance"]];

export function DayTabs({ here, records, floor }: { here: DayPart; /** Which of the two rights is held. */ records: boolean; floor: boolean }) {
  const sp = useSearchParams();
  const to = (href: string) => {
    const [path, query] = href.split("?"), q = new URLSearchParams(query);
    for (const k of ["day", "shift"]) { const v = sp.get(k); if (v) q.set(k, v); }
    return q.size ? `${path}?${q}` : path;
  };
  return <ViewTabs label="Today" value={here} tabs={PARTS.filter(([p]) => (p === "people" ? floor : p === "rows" ? records : true)).map(([value, label, href]) => ({ value, label, href: to(href) }))} />;
}
