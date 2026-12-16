import { CheckCircle2, Repeat, TriangleAlert } from "lucide-react";
import { attendanceHours } from "@/lib/domain/attendanceFigures";
import { NO_ATT_ROW, attShiftText, type AttShiftState, type EngineAttRow } from "@/lib/tracking/oldTracker";
import { exportCol } from "@/lib/domain/exportCol";
import { TableFrame } from "@/components/DataTable";
import { PaperRow } from "@/components/PaperPanel";
import { AttSources } from "@/components/AttSources";
import { recordingsOf, type DeptSources } from "@/lib/domain/attSources";

// The Shifts tab's attendance as the tracking engine counts it (the papers recorded through the API on the Plan
// Tracker, Beda 09-12): the old attendance table's look (components/DeptAttendance.tsx), read only. Each department
// says per shift where its attendance comes from: the papers, typed, carried from an earlier day (the sheet's old rows;
// nothing is carried since 09-12), or production recorded with no attendance paper, a warning: it counts 0 people (#402).
// Each shift lists its papers and its row's note (#914), opened beside the table. No shift listed: no row of its own
// and no production (the fixed forklift count, or nobody).

const SHIFT_LOOK: Record<AttShiftState["state"], { cls: string; Icon: typeof CheckCircle2 }> = {
  papers: { cls: "text-ok-fg", Icon: CheckCircle2 },
  typed: { cls: "text-ok-fg", Icon: CheckCircle2 },
  carried: { cls: "text-warn-fg", Icon: Repeat },
  noPaper: { cls: "font-semibold text-bad-fg", Icon: TriangleAlert },
};

const isNoPaper = (s: AttShiftState) => s.state === "noPaper";

function ShiftStates({ shifts, sources }: { shifts: AttShiftState[]; sources: DeptSources[string] | undefined }) {
  if (!shifts.length) return <span className="text-muted">{NO_ATT_ROW}</span>;
  return (
    <ul className="space-y-0.5">
      {shifts.map((s) => {
        const { cls, Icon } = SHIFT_LOOK[s.state];
        return (
          <li key={s.shift}>
            <span className={`flex items-start gap-1 ${cls}`}><Icon size={13} aria-hidden className="mt-px shrink-0" /> {attShiftText(s)}</span>
            <AttSources sources={sources?.[s.shift]} />
          </li>
        );
      })}
    </ul>
  );
}

export function EngineAttendance({ groups, hrs, sources }: { groups: { line: "TR" | "LV"; rows: EngineAttRow[] }[]; hrs: { short: number; overtime: number }; /** where each department shift's attendance came from (#914) */ sources?: DeptSources }) {
  const hours = (r: EngineAttRow) => attendanceHours({ present: r.present, overtime: r.overtime }, hrs.short, hrs.overtime).hours;
  const noAttendance = groups.flatMap((g) => g.rows.flatMap((r) => r.shifts.filter(isNoPaper).map((x) => `${r.dept} (${x.shift})`)));
  return (
    <div className="space-y-4">
      {noAttendance.length > 0 && (
        <p role="status" className="alert alert-bad">
          <span><b>{noAttendance.length} department shift{noAttendance.length === 1 ? "" : "s"} recorded production with no attendance paper</b>, counted as 0 people: {noAttendance.join(", ")}. Read their attendance paper on the Plan Tracker, or type it here.</span>
        </p>
      )}
      {groups.map(({ line, rows }) => {
        const tot = rows.reduce((t, r) => ({ total: t.total + r.total, present: t.present + r.present, absent: t.absent + r.absent, overtime: t.overtime + r.overtime, hours: t.hours + hours(r) }), { total: 0, present: 0, absent: 0, overtime: 0, hours: 0 });
        return (
          <TableFrame card key={line} enlarge={false}>
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <caption className="bg-surface-2 px-3 py-2 text-left font-bold">{line === "TR" ? "Transformers" : "LV panels & meter boxes"}</caption>
              <thead className="bg-brand-fill text-xs text-white">
                <tr>
                  <th className="p-2 text-left">Department</th>
                  <th className="p-2 text-center">Total Man-Power</th>
                  <th className="p-2 text-center" {...exportCol("present")}>Present</th>
                  <th className="p-2 text-center">Absent</th>
                  <th className="p-2 text-center" title={`People who stayed for overtime — each ${hrs.overtime} h (Settings)`} {...exportCol("overtime")}>Overtime</th>
                  <th className="p-2 text-center" title={`Present × ${hrs.short} h + overtime × ${hrs.overtime} h`} {...exportCol("hours", { op: "sum", of: ["present", "overtime"], w: [hrs.short, hrs.overtime], round: 1 })}>Man-hours</th>
                  <th className="p-2 text-left">State</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <PaperRow key={r.dept} recordings={recordingsOf(sources?.[r.dept])} className={`border-t align-top ${r.shifts.some(isNoPaper) ? "bg-bad-bg/40" : ""}`}>
                    <td className="p-2 font-semibold">{r.dept}</td>
                    <td className="p-2 text-center font-semibold tabnum">{r.total}</td>
                    <td className="p-2 text-center tabnum">{r.present}</td>
                    <td className="p-2 text-center tabnum">{r.absent}</td>
                    <td className="p-2 text-center tabnum">{r.overtime}</td>
                    <td className="p-2 text-center font-semibold tabnum">{Math.round(hours(r) * 10) / 10}</td>
                    <td className="p-2 text-xs"><ShiftStates shifts={r.shifts} sources={sources?.[r.dept]} /></td>
                  </PaperRow>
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
      <p className="text-xs text-muted">Recorded from the papers through the API, or typed here. Man-hours = present × {hrs.short} h + overtime people × {hrs.overtime} h.</p>
    </div>
  );
}
