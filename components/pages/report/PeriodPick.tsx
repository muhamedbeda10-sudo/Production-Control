"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateRange, IconButton } from "hadi-ui";
import { stepPeriod } from "@/lib/domain/dateSlicer";

type Period = { from: string; to: string };

/** The period of a report, where the day stands on the others: ‹ from to ›. Its code comes only to a report over a period. */
export default function PeriodPick({ value, min, max, onPick }: { value: Period; min?: string; max: string; onPick: (p: Period | null) => void }) {
  const step = (dir: -1 | 1) => stepPeriod(value.from, value.to, dir, min ?? value.from, max), before = step(-1), after = step(1);
  return (
    <div className="new-day" role="group" aria-label="Period">
      <IconButton label="The period before" variant="quiet" icon={<ChevronLeft size={18} aria-hidden />} disabled={!before} onClick={() => onPick(before)} />
      <DateRange label="From and to" min={min} max={max} value={value} onChange={onPick} />
      <IconButton label="The period after" variant="quiet" icon={<ChevronRight size={18} aria-hidden />} disabled={!after} onClick={() => onPick(after)} />
    </div>
  );
}
