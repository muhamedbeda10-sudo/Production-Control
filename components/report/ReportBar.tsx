"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** The report's pickers (the sheet's day + shift picker cells): a recorded day, and the shift where the view has one. */
export function ReportBar({ days, day, shift, shifts, wholeDay }: {
  days: { iso: string; label: string }[];
  day: string;
  shift: string;
  shifts: readonly { id: string; label: string }[];
  wholeDay: boolean;
}) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const href = (set: Record<string, string>) => {
    const q = new URLSearchParams(params);
    q.delete("at"); // a block of another day is not this day's
    for (const [k, v] of Object.entries(set)) q.set(k, v);
    return `${path}?${q}`;
  };
  return (
    <div className="rp-bar" role="group" aria-label="Report day and shift">
      <label className="sr-only" htmlFor="rp-day">Report day</label>
      <select id="rp-day" value={day} onChange={(e) => router.push(href({ day: e.target.value }))}>
        {days.map((d) => <option key={d.iso} value={d.iso}>{d.label}</option>)}
      </select>
      {wholeDay ? (
        <span className="rp-top">Whole day</span>
      ) : (
        <nav className="seg" aria-label="Shift">
          {shifts.map((s) => (
            <Link key={s.id} href={href({ shift: s.id })} className={s.id === shift ? "on" : ""} aria-current={s.id === shift ? "true" : undefined} scroll={false}>{s.label}</Link>
          ))}
        </nav>
      )}
      {/* the report's search (the sheet's Search tab): MOs, BoMs, FGs, parts across every view */}
      <form action="/report/search" className="rp-search" role="search">
        <input type="hidden" name="day" value={day} />
        <input type="hidden" name="shift" value={shift} />
        <label className="sr-only" htmlFor="rp-q">Search the report</label>
        <input id="rp-q" type="search" name="q" className="ctl" placeholder="Search MO, BoM, FG, part" defaultValue={path.endsWith("/search") ? params.get("q") ?? "" : ""} />
      </form>
    </div>
  );
}
