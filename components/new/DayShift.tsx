"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateInput, IconButton, Segmented } from "hadi-next";
import { InTop } from "@/components/new/Frame";
import { stepPeriod } from "@/lib/domain/dateSlicer";
import { SHIFT_WORD, type PageDay, type PageShift } from "@/lib/domain/pageDay";

const SHIFTS: readonly PageShift[] = ["full", "day", "night"];

/** The one day and shift of the pages, in the top bar: ‹ day › and Both / Day / Night, kept in the address (`?day=`,
 *  `?shift=`) as on today's pages. A page draws it once. */
export function DayShift({ d, shift = true }: { d: PageDay; /** The page counts by shift: false leaves the shift out. */ shift?: boolean }) {
  const path = usePathname(), sp = useSearchParams(), router = useRouter();
  const min = d.days.at(-1) ?? d.day, max = d.today > d.newest ? d.today : d.newest;
  const set = (key: "day" | "shift", value: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (value) q.set(key, value); else q.delete(key);
    // a period, a photo and a row belong to the day they were opened on
    if (key === "day") for (const k of ["from", "to", "paper", "row"]) q.delete(k);
    router.push(`${path}${q.size ? `?${q}` : ""}`);
  };
  const pick = (day: string | null) => { if (day) set("day", day); };
  const step = (dir: -1 | 1) => stepPeriod(d.day, d.day, dir, min, max)?.from ?? null;
  const before = step(-1), after = step(1);
  return (
    <InTop>
      <div className="new-day" role="group" aria-label="Day">
        <IconButton label="The day before" variant="quiet" icon={<ChevronLeft size={18} aria-hidden />} disabled={!before} onClick={() => pick(before)} />
        <DateInput label="Day" value={d.day} min={min} max={max} onChange={pick} />
        <IconButton label="The day after" variant="quiet" icon={<ChevronRight size={18} aria-hidden />} disabled={!after} onClick={() => pick(after)} />
      </div>
      {shift && <Segmented label="Shift" value={d.shift} onChange={(v) => set("shift", v === "full" ? null : v)} options={SHIFTS.map((s) => ({ value: s, label: SHIFT_WORD[s] }))} />}
    </InTop>
  );
}
