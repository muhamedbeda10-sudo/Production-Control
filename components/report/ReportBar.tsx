"use client";

import { useState } from "react";
import { useHrefWith } from "@/components/useSetParam";
import { FilterSelect, ResetFilters } from "@/components/FilterControls";
import { DateSlicer } from "@/components/DateSlicer";
import { InTopBar } from "@/components/PageBar";
import { Segmented } from "@/components/primitives";
import { SHIFT_WORD } from "@/lib/domain/pageDay";
import { LinePicker } from "@/components/LinePicker";
import { DAY_PRESETS, PERIOD_PRESETS, slicerMax, slicerMin, slicerPresets } from "@/lib/domain/dateSlicer";
import { lineParam } from "@/lib/domain/lines";
import type { FilterKind } from "@/lib/domain/reports/spec";
import { useAddressFilter } from "@/components/useAddressFilter";
import { useReportGo } from "./ReportFrame";

/** The days whose whole-day runs the server keeps ready (lib/server/tracking.ts warmRecentDays): only those are fetched
 *  ahead, and only on the whole day, so opening a list never sets the server computing runs nobody picks. */
const READY_DAYS = 6;
const SHIFTS = ["full", "day", "night"] as const;

type Shown = { day: string; from: string; to: string; shift: string; month: string; line: string };

/** A report's filters, the app's own controls, the ones its definition offers: the report day (DateSlicer, a recorded
 *  day carries a dot) or a period, its shift, the plan month ("All" = every MO of the plans) and the line. Each choice is
 *  in the address, so a link or a refresh keeps it; while a list is opened a few choices' pages are fetched ahead. */
export function ReportBar({ offers, days, today, months, value, defaults, slicers = [], presets = [] }: {
  offers: readonly FilterKind[];
  /** The recorded days, newest first. */
  days: readonly string[];
  /** The factory's today, from the server: the quick picks count from it. */
  today: string;
  months: readonly string[];
  value: Shown;
  /** What the filters read when the address names none (Reset goes back to them). */
  defaults: Shown;
  /** The definition's field filters (#828): each a dropdown of its field's values, in the address under its param. */
  slicers?: { param: string; label: string; value: string; options: { value: string; label: string }[] }[];
  /** The definition's saved filter sets (#832): picking one opens the report with its filters. */
  presets?: { name: string; href: string }[];
}) {
  const nav = useReportGo(), hrefWith = useHrefWith(), { ready, restOn } = useAddressFilter();
  const has = (k: FilterKind) => offers.includes(k);
  // the pick shows on the filter at once; the address (and with it the figures) follows
  const [shown, setShown] = useState(value);
  const [was, setWas] = useState(value);
  const keys = Object.keys(value) as (keyof Shown)[];
  if (keys.some((k) => was[k] !== value[k])) { setWas(value); setShown(value); }
  const moving = Object.fromEntries(keys.filter((k) => shown[k] !== was[k]).map((k) => [k, shown[k] || null]));
  const hrefOf = (set: Partial<Shown>) => hrefWith({ ...moving, ...Object.fromEntries(Object.entries(set).map(([k, v]) => [k, v || null])) });
  const go = (set: Partial<Shown>) => { setShown((s) => ({ ...s, ...set })); nav(hrefOf(set)); };
  const newest = days[0] ?? "";
  const dayHref = (iso: string) => shown.shift === "full" && days.slice(0, READY_DAYS).includes(iso) ? hrefOf({ day: iso }) : null;
  const shiftHref = (id: string) => !has("day") || shown.day === newest ? hrefOf({ shift: id }) : null;
  const some = (hrefs: (string | null)[]) => hrefs.filter((h): h is string => h !== null);
  const moved = keys.some((k) => shown[k] !== defaults[k]) || slicers.some((f) => f.value);
  // the shift reads as on every page: Both, Day, Night (components/flow/DayBar)
  const shift = <span onPointerEnter={() => ready(some(SHIFTS.map((s) => shiftHref(s))))}>
    <Segmented label="Shift" value={shown.shift} onChange={(v) => go({ shift: v })} options={SHIFTS.map((s) => ({ value: s, label: SHIFT_WORD[s], word: SHIFT_WORD[s] }))} />
  </span>;
  return (
    <div className="fl-report-bar no-print" role="group" aria-label="Report filters">
      <InTopBar>
      {has("day") && <span onPointerEnter={() => ready(some(days.map(dayHref)))}>
        <DateSlicer inline mode="day" from={shown.day || null} to={shown.day || null}
          min={slicerMin(DAY_PRESETS, today, days.at(-1), shown.day)} max={slicerMax(today, newest, shown.day)}
          presets={[...(newest && newest !== today ? [{ key: "newest", label: "Last recorded day", from: newest, to: newest }] : []), ...slicerPresets(DAY_PRESETS, today).filter((p) => p.from !== newest)]}
          marks={days} onChange={(f) => { if (f) go({ day: f }); }} />
      </span>}
      {has("period") && <DateSlicer inline mode="range" from={shown.from || null} to={shown.to || null}
        min={slicerMin(PERIOD_PRESETS, today, days.at(-1), shown.from)} max={slicerMax(today, newest, shown.to)}
        presets={slicerPresets(PERIOD_PRESETS, today)} marks={days} onChange={(f, t) => { if (f && t) go({ from: f, to: t }); }} />}
      {has("shift") && <span className="max-sm:hidden">{shift}</span>}
      </InTopBar>
      {has("shift") && <span className="sm:hidden">{shift}</span>}
      {has("planMonth") && <FilterSelect label="Plan month" value={shown.month} onChange={(v) => go({ month: v })}
        options={months.map((m) => ({ value: m, label: m }))}
        onOpen={() => ready(["", ...months].map((m) => hrefOf({ month: m })))} onActive={restOn((m) => hrefOf({ month: m }))} />}
      {has("line") && <LinePicker mode="filter" label="Line" value={lineParam(shown.line) ?? ""} onChange={(v) => go({ line: v })} />}
      {slicers.map((f) => <FilterSelect key={f.param} label={f.label} value={f.value} options={f.options}
        onChange={(v) => nav(hrefWith({ ...moving, [f.param]: v || null }))} />)}
      {presets.length > 0 && <FilterSelect label="Saved views" value="" options={presets.map((p) => ({ value: p.href, label: p.name }))}
        onChange={(h) => { if (h) nav(h); }} />}
      {moved && <ResetFilters words="Reset filters" onReset={() => { setShown(defaults); nav(hrefWith(Object.fromEntries([...keys, ...slicers.map((f) => f.param)].map((k) => [k, null])))); }} />}
    </div>
  );
}

/** The report on screen, another one a pick away; nothing when there is one. */
export function ReportPick({ reports, report }: { reports: { value: string; label: string }[]; report: string }) {
  const nav = useReportGo();
  if (reports.length < 2) return null;
  return <FilterSelect required label="Report" value={report} options={reports} onChange={(v) => { if (v && v !== report) nav(`/reports/${v}`); }} />;
}
