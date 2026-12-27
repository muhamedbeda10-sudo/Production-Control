"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Segmented, useMedia } from "hadi-ui";
import { DayTabs } from "@/components/pages/today/DayTabs";
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";

export type RecordsTab = "look" | "rows" | "papers" | "machines" | "outside" | "attendance" | "stops";
/** What waits or stands on each view; null where it is not counted. */
export type TabCounts = Partial<Record<RecordsTab, number>>;
const ROWS: readonly [RecordsTab, string][] = [["look", "To answer"], ["rows", "All"], ["papers", "By paper"]];
const PEOPLE: readonly [RecordsTab, string][] = [["attendance", "Attendance"], ["stops", "Stops"]];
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

/** Today's parts, and beside them the views of the part on screen, each with its count. */
export function RecordsViews({ here, counts, papers, floor }: { here: RecordsTab; counts: TabCounts; /** which of the two rights is held */ papers: boolean; floor: boolean }) {
  const href = useViewHref(), router = useRouter(), people = here === "attendance" || here === "stops";
  return (
    <div className="day-views">
      <DayTabs here={people ? "people" : "rows"} records={papers} floor={floor} />
      <Segmented label={people ? "People and stops" : "Rows"} value={here} onChange={(v) => router.push(href(v as RecordsTab))} options={(people ? PEOPLE : ROWS).map(([value, label]) => ({ value, label: counts[value] ? `${label} (${formatFigure(counts[value])})` : label }))} />
    </div>
  );
}

/** The line, all three together to begin with (`?lineOf=`, as a report's link names it). */
export function RecordsLine({ line, onLine }: { line: ProductLine | ""; onLine: (l: string) => void }) {
  const short = useMedia("(max-width: 1599px)"); // the second line holds the filters and the page's buttons
  return <Segmented label="Line" value={line || "all"} onChange={(v) => onLine(v === "all" ? "" : v)} options={[{ value: "all", label: "All lines" }, ...PRODUCT_LINES.map((l) => ({ value: l, label: short ? l : LINE_NAME[l] }))]} />;
}
