"use client";

import { usePathname, useRouter } from "next/navigation";
import { FilterSelect } from "@/components/FilterControls";
import { LINE_ICON } from "@/components/icons";
import { Users } from "lucide-react";
import { WORKER_GROUPS } from "@/lib/domain/workerSections";
import { ROSTER_SECTIONS, type RosterFilter } from "@/lib/domain/roster";

/** The Shifts page's bar: the line (Everyone / Transformers / LV panels),
 *  the day, then the section. The line and section are the address's ?sec=,
 *  so every tab — attendance, stops, productivity, recorded days — follows
 *  them, and a draft on the roster is kept. */
export function ShiftsLineFilter({ filter, period }: { filter: RosterFilter; period: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const setFilter = (v: string) => {
    // the open tab is written to the address by hand (ShiftsWorkspace), so it is read from there
    const p = new URLSearchParams(window.location.search);
    if (v) p.set("sec", v); else p.delete("sec");
    router.push(`${pathname}?${p}`, { scroll: false });
  };
  const lineOfFilter = filter.startsWith("line:") ? filter.slice(5) : ROSTER_SECTIONS.find((s) => s.code === filter)?.group ?? "";
  const sectionValue = filter === "" || filter.startsWith("line:") ? "" : filter;
  const sectionOptions = ROSTER_SECTIONS.filter((s) => !lineOfFilter || s.group === lineOfFilter).map((s) => ({ value: s.code, label: s.label }));
  return (
    <>
      <nav className="seg" aria-label="Line">
        <button type="button" className={`seg-icon ${filter === "" ? "on" : ""}`} aria-pressed={filter === ""} onClick={() => setFilter("")} title="Everyone" aria-label="Everyone"><Users size={16} aria-hidden /></button>
        {WORKER_GROUPS.map((g) => {
          const Icon = LINE_ICON[g.key];
          return (
            <button key={g.key} type="button" className={`seg-icon ${lineOfFilter === g.key ? "on" : ""}`} aria-pressed={lineOfFilter === g.key} onClick={() => setFilter(`line:${g.key}`)} title={g.label} aria-label={g.label}>
              <Icon size={16} aria-hidden />
            </button>
          );
        })}
      </nav>
      {period}
      <FilterSelect label="Section" value={sectionValue} options={sectionOptions} allLabel="All" onChange={(v) => setFilter(v || (lineOfFilter ? `line:${lineOfFilter}` : ""))} />
    </>
  );
}
