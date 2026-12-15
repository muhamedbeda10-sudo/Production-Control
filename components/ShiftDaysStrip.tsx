"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import type { ShiftCoverageDay, ShiftDayState } from "@/lib/domain/shiftCoverage";
import { formatDate } from "@/lib/domain/format";
import { WORKER_DEPT_LABEL } from "@/lib/domain/workerSections";
import { WEEKDAY_SHORT } from "@/lib/domain/dates";

const STATE_LABEL: Record<ShiftDayState, string> = {
  complete: "All recorded",
  partial: "Something missing",
  none: "Nothing recorded",
  off: "Day off",
};
/** The legend's words on a phone, where the four must share a line. */

/** The shift log's last days at a glance, at the top of the Shifts page: one
 *  cell a day — green when every department recorded, amber when some did,
 *  red when none did, grey on a day off. A cell opens its day, keeping the
 *  line, the section and the view on screen. */
export function ShiftDaysStrip({ days, dayISO }: { days: readonly ShiftCoverageDay[]; dayISO: string }) {
  const params = useSearchParams();
  // a narrow screen scrolls the row: it opens on the day on screen, the latest days around it
  const row = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = row.current;
    const on = el?.querySelector<HTMLElement>('[aria-current="date"]');
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = on ? on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2 : el.scrollWidth;
  }, [dayISO]);
  const href = (d: string) => {
    const q = new URLSearchParams(params.toString());
    q.set("day", d);
    return `/shifts?${q}`;
  };
  const counts = days.reduce((a, d) => ({ ...a, [d.state]: (a[d.state] ?? 0) + 1 }), {} as Partial<Record<ShiftDayState, number>>);
  return (
    <div className="shift-days no-print">
      {/* one thin row (Beda 15-12): the name, the day squares; the legend's counts on its hover */}
      <h2 className="shift-days-name" title={(["complete", "partial", "none", "off"] as const).map((s) => `${STATE_LABEL[s]}: ${counts[s] ?? 0}`).join(" · ")}>Last {days.length} days</h2>
      <ol ref={row} className="shift-days-row" aria-label={`The last ${days.length} days`}>
        {days.map((d) => {
          const date = new Date(`${d.dateISO}T00:00:00Z`);
          const why = d.state === "partial" ? ` — missing ${d.missing.map((x) => WORKER_DEPT_LABEL[x]).join(", ")}` : "";
          const label = `${formatDate(d.dateISO)}: ${STATE_LABEL[d.state]}${why}`;
          return (
            <li key={d.dateISO}>
              <Link
                href={href(d.dateISO)} scroll={false} title={label}
                aria-current={d.dateISO === dayISO ? "date" : undefined}
                className={`shift-day shift-day-${d.state}`}
              >
                <span className="shift-day-wd">{WEEKDAY_SHORT[date.getUTCDay()]}</span>
                <span className="shift-day-n tabnum">{date.getUTCDate()}</span>
                {/* the whole state in words, after the day shown: the link is named by what it shows (WCAG 2.5.3, LIVE-7) */}
                <span className="sr-only">, {label}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
