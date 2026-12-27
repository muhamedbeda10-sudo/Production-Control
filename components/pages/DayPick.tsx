"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateInput, IconButton } from "hadi-ui";
import { InTop } from "@/components/pages/Frame";
import { stepPeriod } from "@/lib/domain/dateSlicer";
import type { PageDay } from "@/lib/domain/pageDay";

/** The one day of the pages, first on the strip: ‹ day ›, kept in the address (`?day=`). A page draws it once. The shift
 *  is a filter and stands among them (`Strip`). A list that always stands on today (`today`) keeps the place, and says so. */
export function DayPick({ d, today = false }: { d: PageDay; today?: boolean }) {
  const path = usePathname(), sp = useSearchParams(), router = useRouter();
  const min = d.days.at(-1) ?? d.day, max = d.today > d.newest ? d.today : d.newest;
  const pick = (day: string | null) => {
    if (!day || today) return;
    const q = new URLSearchParams(sp.toString());
    q.set("day", day);
    // a period, a photo and a row belong to the day they were opened on
    for (const k of ["from", "to", "paper", "row"]) q.delete(k);
    router.push(`${path}${q.size ? `?${q}` : ""}`);
  };
  const step = (dir: -1 | 1) => stepPeriod(d.day, d.day, dir, min, max)?.from ?? null;
  const before = step(-1), after = step(1);
  return (
    <InTop>
      <div className="new-day" role="group" aria-label="Day" title={today ? "This list always stands on today" : undefined}>
        <IconButton label="The day before" variant="quiet" icon={<ChevronLeft size={18} aria-hidden />} disabled={today || !before} onClick={() => pick(before)} />
        <DateInput label="Day" value={today ? d.today : d.day} min={today ? d.today : min} max={today ? d.today : max} onChange={pick} />
        <IconButton label="The day after" variant="quiet" icon={<ChevronRight size={18} aria-hidden />} disabled={today || !after} onClick={() => pick(after)} />
      </div>
    </InTop>
  );
}
