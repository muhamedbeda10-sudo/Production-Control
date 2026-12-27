"use client";

import { SubViews, ViewTabs } from "@/components/pages/ViewTabs";
import { useViewHref, type RecordsTab, type TabCounts } from "@/components/pages/records/RecordsViews";

/** The recorded rows: one view, and what narrows it, the rows to answer and one paper at a time (#1400). */
const PAPERS: readonly [RecordsTab, string][] = [["rows", "Everything"], ["look", "To answer"], ["papers", "By paper"]];
const FLOOR: readonly [RecordsTab, string][] = [["attendance", "Attendance"], ["stops", "Machine stops"]];

/** The views of Today, the same row of them on each: the machines, what was recorded, the people and the stops. How many
 *  rows wait for an answer stands on what was recorded. */
export function DayTabs({ here, records, floor, counts = {} }: { here: RecordsTab; /** Which of the two rights is held. */ records: boolean; floor: boolean; counts?: TabCounts }) {
  const href = useViewHref();
  return <ViewTabs label="Today" value={here === "look" || here === "papers" ? "rows" : here} tabs={[["machines", "Machines"] as const, ...(records ? [["rows", "All rows"] as const] : []), ...(floor ? FLOOR : [])].map(([value, label]) => ({ value, label, count: value === "rows" ? counts.look : undefined, href: href(value) }))} />;
}

/** The lists inside All rows. */
export function RowsInside({ here, counts = {} }: { here: "rows" | "look" | "papers"; counts?: TabCounts }) {
  const href = useViewHref();
  return <SubViews label="All rows" value={here} views={PAPERS.map(([value, label]) => ({ value, label, count: value === "look" ? counts.look : undefined, href: href(value) }))} />;
}
