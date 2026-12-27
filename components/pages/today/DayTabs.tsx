"use client";

import { ViewTabs } from "@/components/pages/ViewTabs";
import { useViewHref, type RecordsTab, type TabCounts } from "@/components/pages/records/RecordsViews";

const PAPERS: readonly [RecordsTab, string][] = [["look", "To answer"], ["rows", "All rows"], ["papers", "By paper"]];
const FLOOR: readonly [RecordsTab, string][] = [["attendance", "Attendance"], ["stops", "Machine stops"]];

/** The views of Today, the same row of them on each: the machines, the rows and their papers, the people and the stops.
 *  How many rows wait for an answer stands on theirs. */
export function DayTabs({ here, records, floor, counts = {} }: { here: RecordsTab; /** Which of the two rights is held. */ records: boolean; floor: boolean; counts?: TabCounts }) {
  const href = useViewHref();
  return <ViewTabs label="Today" value={here} tabs={[["machines", "Machines"] as const, ...(records ? PAPERS : []), ...(floor ? FLOOR : [])].map(([value, label]) => ({ value, label, count: value === "look" ? counts.look : undefined, href: href(value) }))} />;
}
