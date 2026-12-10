"use client";

import { useState } from "react";
import { useHrefWith } from "@/components/useSetParam";
import { FilterSelect } from "@/components/FilterControls";
import { useAddressFilter } from "@/components/useAddressFilter";
import { useDashGo } from "./DashFrame";

/** The days whose whole-day runs the server keeps ready (lib/server/tracking.ts warmRecentDays): only those are fetched
 *  ahead, and only on the whole day (the shifts only on the newest day), so opening a list never sets the server
 *  computing runs nobody picks. */
const READY_DAYS = 6;

/** The Dashboard's filters, the app's own (FilterSelect): the report day (a recorded day), its shift, and the plan
 *  month ("All" = every MO of the plans). Each choice is in the address, so a link or a refresh keeps it; while a
 *  list is open its choices' pages are fetched, so a pick shows at once. */
export function DashboardBar({ days, day, shift, shifts, months, month }: {
  days: { iso: string; label: string }[];
  day: string;
  shift: string;
  shifts: readonly { id: string; label: string }[];
  months: string[];
  month: string;
}) {
  const nav = useDashGo(), hrefWith = useHrefWith(), { ready } = useAddressFilter();
  // the pick shows on the filter at once; the address (and with it the figures) follows
  const [shown, setShown] = useState({ day, shift, month });
  const [from, setFrom] = useState({ day, shift, month }); // the address's choice it was last set from
  if (from.day !== day || from.shift !== shift || from.month !== month) { setFrom({ day, shift, month }); setShown({ day, shift, month }); }
  // a pick still on its way keeps its value in the next pick's link
  const moving = Object.fromEntries((["day", "shift", "month"] as const).filter((k) => shown[k] !== from[k]).map((k) => [k, shown[k] || null]));
  const hrefOf = (k: string, v: string) => hrefWith({ ...moving, [k]: v || null });
  const go = (k: "day" | "shift" | "month", v: string) => { setShown((s) => ({ ...s, [k]: v })); nav(hrefOf(k, v)); };
  const newest = days[0]?.iso ?? "";
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dashboard day, shift and plan month">
      <FilterSelect label="Day" value={shown.day} required onChange={(v) => go("day", v)}
        options={days.map((d) => ({ value: d.iso, label: d.label }))}
        onOpen={() => { if (shown.shift === shifts[0]?.id) ready(days.slice(0, READY_DAYS).map((d) => hrefOf("day", d.iso))); }} />
      <FilterSelect label="Shift" value={shown.shift} required onChange={(v) => go("shift", v)}
        options={shifts.map((s) => ({ value: s.id, label: s.label }))}
        onOpen={() => { if (shown.day === newest) ready(shifts.map((s) => hrefOf("shift", s.id))); }} />
      <FilterSelect label="Plan month" value={shown.month} onChange={(v) => go("month", v)}
        options={months.map((m) => ({ value: m, label: m }))}
        onOpen={() => ready(["", ...months].map((m) => hrefOf("month", m)))} />
    </div>
  );
}
