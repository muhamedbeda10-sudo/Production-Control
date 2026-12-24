"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Segmented, Tabs } from "hadi-next";
import { LINE_NAME } from "@/components/flow/LineLinks";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { newHref } from "@/lib/domain/newPages";

export type RecordsTab = "look" | "rows" | "papers" | "machines" | "outside" | "attendance" | "stops";
/** What waits or stands on each view; null where it is not counted. */
export type TabCounts = Partial<Record<RecordsTab, number>>;
const TABS: readonly [RecordsTab, string][] = [["look", "To look at"], ["rows", "All rows"], ["papers", "Papers"], ["machines", "Machines"], ["outside", "Outside the plan"], ["attendance", "Attendance"], ["stops", "Stops"]];
/** The day, the shift, the line, the period and the photo open go along from view to view. */
const CARRY = ["day", "shift", "lineOf", "from", "to", "paper"] as const;

export function useViewHref() {
  const sp = useSearchParams();
  return (view: RecordsTab, more: Record<string, string> = {}) => {
    const q = new URLSearchParams({ view });
    for (const k of CARRY) { const v = sp.get(k); if (v) q.set(k, v); }
    for (const [k, v] of Object.entries(more)) if (v) q.set(k, v); else q.delete(k);
    return `${newHref("/records")}?${q}`;
  };
}

/** The views of the Records page, each with its count. */
export function RecordsViews({ here, counts, papers, floor }: { here: RecordsTab; counts: TabCounts; /** which of the two rights is held */ papers: boolean; floor: boolean }) {
  const href = useViewHref();
  const seen = TABS.filter(([v]) => (v === "attendance" || v === "stops" ? floor : papers));
  // on a phone the views stand on one line wider than the screen: the one shown is brought into sight
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector("[aria-current], [aria-selected=true]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [here]);
  return <div ref={box} className="new-tabs"><Tabs label="Records" value={here} tabs={seen.map(([value, label]) => ({ value, label, count: counts[value], href: href(value) }))} /></div>;
}

/** The line, all three together to begin with (`?lineOf=`, as a report's link names it). */
export function RecordsLine({ line, onLine }: { line: ProductLine | ""; onLine: (l: string) => void }) {
  return <Segmented label="Line" value={line || "all"} onChange={(v) => onLine(v === "all" ? "" : v)} options={[{ value: "all", label: "All lines" }, ...PRODUCT_LINES.map((l) => ({ value: l, label: LINE_NAME[l] }))]} />;
}

/** The day and shift kept, one word of the address changed: for a choice the server answers. */
export function useGo() {
  const path = usePathname(), sp = useSearchParams(), router = useRouter();
  return (change: Record<string, string>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(change)) if (v) q.set(k, v); else q.delete(k);
    router.push(`${path}?${q}`);
  };
}
