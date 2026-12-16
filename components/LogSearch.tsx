"use client";

import { SearchBox, useSavedFilter } from "@/components/FilterControls";

/** The Log's one search (#1003) on the pages that have no filter bar of their own (Attendance, Stops): the address's
 *  `q`, carried between the Log's tabs, read by each table over every column. */
export function LogSearch() {
  const [q, setQ] = useSavedFilter("log.q");
  return <SearchBox value={q} onChange={setQ} placeholder="Search every column…" settle />;
}
