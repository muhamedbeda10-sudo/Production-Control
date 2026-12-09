"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** The Dashboard's pickers, in the app's filter look: the report day (a recorded day), its shift, and the plan month
 *  ("All months" = every MO of the plans). Each choice is in the address, so a link or a refresh keeps it. */
export function DashboardBar({ days, day, shift, shifts, months, month }: {
  days: { iso: string; label: string }[];
  day: string;
  shift: string;
  shifts: readonly { id: string; label: string }[];
  months: string[];
  month: string;
}) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const go = (k: string, v: string) => {
    const q = new URLSearchParams(params);
    if (v) q.set(k, v); else q.delete(k);
    router.push(`${path}?${q}`, { scroll: false });
  };
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dashboard day, shift and plan month">
      <span className="filter-chip">
        <select className="ctl" aria-label="Report day" value={day} onChange={(e) => go("day", e.target.value)}>
          {days.map((d) => <option key={d.iso} value={d.iso}>Day: {d.label}</option>)}
        </select>
      </span>
      <span className="filter-chip">
        <select className="ctl" aria-label="Shift" value={shift} onChange={(e) => go("shift", e.target.value)}>
          {shifts.map((s) => <option key={s.id} value={s.id}>Shift: {s.label}</option>)}
        </select>
      </span>
      <span className={`filter-chip ${month ? "filter-chip-on" : ""}`}>
        <select className="ctl" aria-label="Plan month" value={month} onChange={(e) => go("month", e.target.value)}>
          <option value="">Plan month: All</option>
          {months.map((m) => <option key={m} value={m}>Plan month: {m}</option>)}
        </select>
      </span>
    </div>
  );
}
