"use client";

import { SubViews, ViewTabs } from "@/components/pages/ViewTabs";
import { useViewHref, type RecordsTab, type TabCounts } from "@/components/pages/records/RecordsViews";

/** What was recorded: one view, and the lists inside it (#1400, #1462). Each of the two rights opens its own. */
const PAPERS: readonly [RecordsTab, string][] = [["rows", "Everything"], ["look", "To answer"], ["papers", "By paper"], ["outside", "On no order"]];
const FLOOR: readonly [RecordsTab, string][] = [["attendance", "Attendance"], ["stops", "Machine stops"]];

/** The views of Today, the same row of them on each: the factory, its machines, what was recorded. */
export function DayTabs({ here, records, floor }: { here: RecordsTab; /** Which of the two rights is held. */ records: boolean; floor: boolean }) {
  const href = useViewHref(), first: RecordsTab | null = records ? "rows" : floor ? "attendance" : null;
  return <ViewTabs label="Today" value={here === "factory" || here === "machines" ? here : "rows"} tabs={[
    { value: "factory", label: "The factory", href: href("factory") }, { value: "machines", label: "Machines", href: href("machines") },
    ...(first ? [{ value: "rows", label: "What was recorded", href: href(first) }] : []),
  ]} />;
}

/** The lists inside What was recorded; how many rows wait for an answer stands on To answer. */
export function RowsInside({ here, records, floor, counts = {} }: { here: RecordsTab; records: boolean; floor: boolean; counts?: TabCounts }) {
  const href = useViewHref();
  return <SubViews label="What was recorded" value={here} views={[...(records ? PAPERS : []), ...(floor ? FLOOR : [])].map(([value, label]) => ({ value, label, count: value === "look" ? counts.look : undefined, href: href(value) }))} />;
}
