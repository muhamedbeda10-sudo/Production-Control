"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { LiftedBar } from "@/components/LiftedBar";
import { Segmented } from "@/components/primitives";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { PERIOD_PRESETS, slicerMax, slicerMin } from "@/lib/domain/dateSlicer";
import { SHIFT_WORD, type PageDay, type PageShift } from "@/lib/domain/pageDay";

const SHIFTS: readonly PageShift[] = ["full", "day", "night"];

/** The one day and shift of the five pages (#1256), in the top bar: ‹ day › and Both / Day / Night, kept in the address
 *  (`?day=`, `?shift=`). A page draws it once; the days with papers carry a dot. */
export function DayBar({ d, period }: { d: PageDay; /** A page that also reads a period (Records): the one on screen. */ period?: { from: string; to: string } }) {
  const path = usePathname(), sp = useSearchParams();
  const last = d.today > d.newest ? d.today : d.newest;
  const hrefOf = (s: PageShift) => {
    const q = new URLSearchParams(sp.toString());
    if (s === "full") q.delete("shift"); else q.set("shift", s);
    return `${path}?${q}`;
  };
  const periodHref = (from: string | null, to: string | null) => {
    const q = new URLSearchParams(sp.toString()), many = !!from && !!to && from !== to;
    for (const k of ["day", "from", "to", "of", "paper"]) q.delete(k);
    if (many) { q.set("from", from); q.set("to", to); } else if (from) q.set("day", from);
    return `${path}?${q}`;
  };
  // a phone's top bar holds the day alone: the shift sits at the head of the page there
  const shift = <Segmented label="Shift" value={d.shift} options={SHIFTS.map((s) => ({ value: s, label: SHIFT_WORD[s], word: SHIFT_WORD[s], href: hrefOf(s) }))} />;
  return <>
    <LiftedBar className="toolbar toolbar-row fl-daybar">
      {period ? <UrlDateSlicer inline encoding="day" hrefFor={periodHref} from={period.from} to={period.to} min={slicerMin(PERIOD_PRESETS, d.today, d.days.at(-1), period.from)} max={slicerMax(d.today, d.newest, period.to)} today={d.today} presets={PERIOD_PRESETS} marks={d.days} />
        : <UrlDateSlicer inline encoding="day" mode="day" from={d.day} to={d.day} min={d.days.at(-1) ?? d.day} max={last} today={d.today} presets={["today", "yesterday"]} marks={d.days} />}
      <span className="max-sm:hidden">{shift}</span>
    </LiftedBar>
    <div className="sm:hidden no-print">{shift}</div>
  </>;
}
