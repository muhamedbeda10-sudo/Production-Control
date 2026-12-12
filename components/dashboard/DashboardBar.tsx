"use client";

import { FilterX } from "lucide-react";
import { Button } from "@/components/primitives";
import { useState } from "react";
import { useHrefWith } from "@/components/useSetParam";
import { FilterSelect } from "@/components/FilterControls";
import { DateSlicer } from "@/components/DateSlicer";
import { DAY_PRESETS, slicerMax, slicerMin, slicerPresets } from "@/lib/domain/dateSlicer";
import { useAddressFilter } from "@/components/useAddressFilter";
import { useDashGo } from "./DashFrame";

/** The days whose whole-day runs the server keeps ready (lib/server/tracking.ts warmRecentDays): only those are fetched
 *  ahead, and only on the whole day (the shifts only on the newest day), so opening a list never sets the server
 *  computing runs nobody picks. */
const READY_DAYS = 6;

/** The Dashboard's filters, the app's own: the report day (the one date filter, DateSlicer: Today, Yesterday, the
 *  newest recorded day, ‹ ›, the timeline; a recorded day carries a dot, #455), its shift, and the plan
 *  month ("All" = every MO of the plans). Each choice is in the address, so a link or a refresh keeps it; while a
 *  list is opened, or the pointer rests on a choice, a few of the kept choices' pages are fetched (useAddressFilter), so
 *  a pick shows at once. */
export function DashboardBar({ days, day, today, shift, shifts, months, month }: {
  days: { iso: string; label: string }[];
  /** The factory's today, from the server: the quick picks count from it. */
  today: string;
  day: string;
  shift: string;
  shifts: readonly { id: string; label: string }[];
  months: string[];
  month: string;
}) {
  const nav = useDashGo(), hrefWith = useHrefWith(), { ready, restOn } = useAddressFilter();
  // the pick shows on the filter at once; the address (and with it the figures) follows
  const [shown, setShown] = useState({ day, shift, month });
  const [from, setFrom] = useState({ day, shift, month }); // the address's choice it was last set from
  if (from.day !== day || from.shift !== shift || from.month !== month) { setFrom({ day, shift, month }); setShown({ day, shift, month }); }
  // a pick still on its way keeps its value in the next pick's link
  const moving = Object.fromEntries((["day", "shift", "month"] as const).filter((k) => shown[k] !== from[k]).map((k) => [k, shown[k] || null]));
  const hrefOf = (k: string, v: string) => hrefWith({ ...moving, [k]: v || null });
  const go = (k: "day" | "shift" | "month", v: string) => { setShown((s) => ({ ...s, [k]: v })); nav(hrefOf(k, v)); };
  const newest = days[0]?.iso ?? "";
  // the days and shifts whose runs are kept (null: not fetched ahead)
  const dayHref = (iso: string) => shown.shift === shifts[0]?.id && days.slice(0, READY_DAYS).some((d) => d.iso === iso) ? hrefOf("day", iso) : null;
  const shiftHref = (id: string) => shown.day === newest ? hrefOf("shift", id) : null;
  const some = (hrefs: (string | null)[]) => hrefs.filter((h): h is string => h !== null);
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dashboard day, shift and plan month">
      <span onPointerEnter={() => ready(some(days.map((d) => dayHref(d.iso))))}>
        <DateSlicer inline mode="day" label="Day" from={shown.day || null} to={shown.day || null}
          min={slicerMin(DAY_PRESETS, today, days.at(-1)?.iso, shown.day)} max={slicerMax(today, newest, shown.day)}
          presets={[...(newest && newest !== today ? [{ key: "newest", label: "Last recorded day", from: newest, to: newest }] : []), ...slicerPresets(DAY_PRESETS, today).filter((p) => p.from !== newest)]}
          marks={days.map((d) => d.iso)} onChange={(f) => { if (f) go("day", f); }} />
      </span>
      <FilterSelect label="Shift" value={shown.shift} required onChange={(v) => go("shift", v)}
        options={shifts.map((s) => ({ value: s.id, label: s.label }))}
        onOpen={() => ready(some(shifts.map((s) => shiftHref(s.id))))} onActive={restOn(shiftHref)} />
      <FilterSelect label="Plan month" value={shown.month} onChange={(v) => go("month", v)}
        options={months.map((m) => ({ value: m, label: m }))}
        onOpen={() => ready(["", ...months].map((m) => hrefOf("month", m)))} onActive={restOn((m) => hrefOf("month", m))} />
      {(shown.day !== newest || shown.shift !== shifts[0]?.id || shown.month) && (
        <Button size="sm" variant="ghost" icon={FilterX} onClick={() => {
          setShown({ day: newest, shift: shifts[0].id, month: "" });
          nav(hrefWith({ day: null, shift: null, month: null }));
        }}>Reset filters</Button>
      )}
    </div>
  );
}
