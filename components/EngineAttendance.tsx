import { CheckCircle2 } from "lucide-react";
import { attendanceHours } from "@/lib/domain/attendanceFigures";
import type { EngineAttRow } from "@/lib/tracking/oldTracker";
import { TableFrame } from "@/components/DataTable";

// The Shifts tab's attendance as the tracking engine counts it (the papers recorded through Read papers on the Plan
// Tracker, Beda 09-12): the old attendance table's look (components/DeptAttendance.tsx), read only. A department with
// no paper of its own on the day shows the engine's carried figure (the last recorded, 07-12 rule) or the fixed forklift
// count (09-12 rule), marked so.

export function EngineAttendance({ groups, hrs }: { groups: { line: "TR" | "LV"; rows: EngineAttRow[] }[]; hrs: { short: number; overtime: number } }) {
  const hours = (r: EngineAttRow) => attendanceHours({ present: r.present, overtime: r.overtime }, hrs.short, hrs.overtime).hours;
  return (
    <div className="space-y-4">
      {groups.map(({ line, rows }) => {
        const tot = rows.reduce((t, r) => ({ total: t.total + r.total, present: t.present + r.present, absent: t.absent + r.absent, overtime: t.overtime + r.overtime, hours: t.hours + hours(r) }), { total: 0, present: 0, absent: 0, overtime: 0, hours: 0 });
        return (
          <TableFrame key={line} className="rounded-card border" enlarge={false}>
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <caption className="bg-surface-2 px-3 py-2 text-left font-bold">{line === "TR" ? "Transformers" : "LV panels & meter boxes"}</caption>
              <thead className="bg-brand-fill text-xs text-white">
                <tr>
                  <th className="p-2 text-left">Department</th>
                  <th className="p-2 text-center">Total Man-Power</th>
                  <th className="p-2 text-center">Present</th>
                  <th className="p-2 text-center">Absent</th>
                  <th className="p-2 text-center" title={`People who stayed for overtime — each ${hrs.overtime} h (Settings)`}>Overtime</th>
                  <th className="p-2 text-center" title={`Present × ${hrs.short} h + overtime × ${hrs.overtime} h`}>Man-hours</th>
                  <th className="p-2 text-left">State</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.dept} className="border-t align-top">
                    <td className="p-2 font-semibold">{r.dept}</td>
                    <td className="p-2 text-center font-semibold tabnum">{r.total}</td>
                    <td className="p-2 text-center tabnum">{r.present}</td>
                    <td className="p-2 text-center tabnum">{r.absent}</td>
                    <td className="p-2 text-center tabnum">{r.overtime}</td>
                    <td className="p-2 text-center font-semibold tabnum">{Math.round(hours(r) * 10) / 10}</td>
                    <td className="p-2 text-xs">
                      {r.recorded
                        ? <span className="inline-flex items-center gap-1 text-ok-fg"><CheckCircle2 size={13} aria-hidden /> {r.typed ? "Typed" : "From the papers"}</span>
                        : <span className="text-muted">No paper today · carried / fixed</span>}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 bg-ok-bg/50 font-bold">
                  <td className="p-2">Total</td>
                  <td className="p-2 text-center tabnum">{tot.total}</td>
                  <td className="p-2 text-center tabnum">{tot.present}</td>
                  <td className="p-2 text-center tabnum">{tot.absent}</td>
                  <td className="p-2 text-center tabnum">{tot.overtime}</td>
                  <td className="p-2 text-center tabnum">{Math.round(tot.hours * 10) / 10}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </TableFrame>
        );
      })}
      <p className="text-xs text-muted">Recorded through Read papers on the Plan Tracker or typed here. Man-hours = present × {hrs.short} h + overtime people × {hrs.overtime} h.</p>
    </div>
  );
}
