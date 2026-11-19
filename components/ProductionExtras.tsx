"use client";

import Link from "next/link";
import { Info } from "lucide-react";
import { Bullet, ChartCard, fmt } from "@/components/charts/kit";
import { EmptyState } from "@/components/primitives";
import { TableFrame, Th, useSheet } from "@/components/DataTable";
import { stopDurationLabel } from "@/lib/domain/downtime";
import { formatDate } from "@/lib/domain/format";
import type { FloorPeriod } from "@/lib/server/kpis";
import type { SheetCols } from "@/lib/domain/sheet";

// the weeks' heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
const WEEK_COLS: SheetCols<{ weekISO: string; qty: number; count: number }> = {
  week: { get: (w) => w.weekISO, text: (v) => (v ? `week of ${formatDate(String(v))}` : "") },
  count: (w) => w.count,
  qty: (w) => w.qty,
};

// The transformers' Production dashboard beyond the floor's figures: the
// machines (the stops still open, the machines that stood still the most)
// and quality & rework (the pieces sent back). Read from the same period
// as the Floor performance section (getFloorPeriod).

export function ProductionExtras({ period }: { period: Pick<FloorPeriod, "stops" | "quality"> }) {
  const weeks = useSheet(period.quality.returnsByWeek, WEEK_COLS);
  const { stops, quality: q } = period;
  return (
    <div className="grid gap-3 xl:grid-cols-12">
      <ChartCard
        className="xl:col-span-6"
        title="Which machines stand still?"
        about="The stops still open now, with the time stopped so far, and the machines that lost the most unplanned hours in the period. A stop is recorded on the machine, by department — the punches carry the panels too, so a stop is never one line's."
        data={[
          ...stops.open.map((s) => ({ Row: "Open now", Machine: s.machine, Department: s.dept, Since: s.sinceISO, Hours: s.hours, Cause: s.cause, Stops: 1 })),
          ...stops.byMachine.map((m) => ({ Row: "Most stopped", Machine: m.machine, Department: m.dept, Since: "", Hours: m.hours, Cause: "", Stops: m.stops })),
        ]}
      >
        {stops.open.length === 0 && stops.byMachine.length === 0 ? (
          <EmptyState compact icon={Info} title="No machine stopped" hint={<>Nothing is stopped now and no unplanned stop was recorded in the period. Stops are recorded on <Link href="/shifts" className="text-brand-ink font-semibold hover:underline">Shifts → Machine stops</Link>.</>} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-bold text-muted mb-1">Stopped now</h3>
              {stops.open.length === 0 ? <p className="text-sm text-ok-fg font-semibold">Nothing is stopped now.</p> : (
                <ul className="space-y-1.5 text-sm">
                  {stops.open.map((s, i) => (
                    <li key={i} className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0"><b>{s.machine}</b> <span className="text-muted">{s.dept}</span> · {s.cause}</span>
                      <span className="tabnum shrink-0 text-bad-fg font-bold" title={`since ${formatDate(s.sinceISO)}`}>{stopDurationLabel(s.hours)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="text-sm font-bold text-muted mb-1">Most stopped in the period</h3>
              {stops.byMachine.length === 0 ? <p className="text-sm text-muted">No unplanned stop in the period.</p> : (
                <div className="space-y-2">
                  {stops.byMachine.map((m) => (
                    <Bullet key={`${m.dept}|${m.machine}`} label={`${m.machine} · ${m.dept}`} value={m.hours} target={null} max={stops.byMachine[0].hours} text={`${stopDurationLabel(m.hours)} · ${m.stops} stop${m.stops === 1 ? "" : "s"} · ${Math.round(m.share * 100)}%`} />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </ChartCard>

      <ChartCard
        className="xl:col-span-6"
        title="Quality and rework"
        data={[
          { Figure: "Returns open", Value: q.returns.open.count, Note: `${q.returns.open.qty} pcs` },
          { Figure: "Returns filed in the period", Value: q.returns.filed.count, Note: `${q.returns.filed.qty} pcs` },
          ...q.returns.byReason.map((r) => ({ Figure: `Reason — ${r.reason}`, Value: r.qty, Note: `${r.count} return${r.count === 1 ? "" : "s"}` })),
        ]}
      >
        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-bold text-muted mb-1">Pieces sent back</h3>
            {q.returns.open.count === 0 && q.returns.filed.count === 0 ? (
              <p className="text-sm text-ok-fg font-semibold">No return open, none filed in the period.</p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                <TableFrame className="!max-h-none" sheet={weeks}>
                  <table className="w-full text-sm">
                    <thead><tr><Th label="" full="Week" col="week" /><Th label="Returns" num className="text-right" col="count" /><Th label="Pieces" num className="text-right" col="qty" /></tr></thead>
                    <tbody>
                      <tr><td className="px-2 font-semibold">Open now{q.returns.openOnUrgent > 0 ? <span className="text-bad-fg font-normal"> · {q.returns.openOnUrgent} on urgent orders</span> : ""}</td><td className="px-2 text-right tabnum">{fmt(q.returns.open.count)}</td><td className="px-2 text-right tabnum font-bold">{fmt(q.returns.open.qty)}</td></tr>
                      <tr><td className="px-2 font-semibold">Filed in the period</td><td className="px-2 text-right tabnum">{fmt(q.returns.filed.count)}</td><td className="px-2 text-right tabnum font-bold">{fmt(q.returns.filed.qty)}</td></tr>
                      {weeks.rows.map((w) => (
                        <tr key={w.weekISO} className="text-muted"><td className="px-2 ps-5">week of {formatDate(w.weekISO)}</td><td className="px-2 text-right tabnum">{fmt(w.count)}</td><td className="px-2 text-right tabnum">{fmt(w.qty)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </TableFrame>
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-muted">By reason (open and the period&apos;s)</h4>
                  {q.returns.byReason.map((r) => (
                    <Bullet key={r.reason} label={r.reason} value={r.qty} target={null} max={q.returns.byReason[0].qty} text={`${fmt(r.qty)} pcs · ${r.count}`} />
                  ))}
                </div>
              </div>
            )}
          </div>
          <p className="text-xs text-muted">Open returns are worked on the <Link href="/worklist/cut" className="text-brand-ink font-semibold hover:underline">Fabrication</Link> and <Link href="/worklist/welding" className="text-brand-ink font-semibold hover:underline">Welding</Link> worklists. The panels keep no return of their own.</p>
        </div>
      </ChartCard>
    </div>
  );
}
