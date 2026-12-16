"use client";

import { FilterSelect, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";

/** The Log's one search (#1003) on the pages that have no filter bar of their own (Attendance, Stops): the address's
 *  `q`, carried between the Log's tabs, read by each table over every column. */
export function LogSearch() {
  const [q, setQ] = useSavedFilter("log.q");
  return <SearchBox value={q} onChange={setQ} placeholder="Search every column…" settle />;
}

/** The Log's Show pick on Attendance (#1019): voided rows are hidden unless asked for, as on Production. */
export function LogShowVoided() {
  const [onlyVoided, setOnlyVoided] = useSavedToggle("log.voided");
  return (
    <FilterSelect label="Show" value={onlyVoided ? "voided" : ""} allLabel="Live rows"
      onChange={(v) => setOnlyVoided(v === "voided")} options={[{ value: "voided", label: "Voided" }]} />
  );
}
