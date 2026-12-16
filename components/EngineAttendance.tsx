import { CheckCircle2, Repeat, TriangleAlert } from "lucide-react";
import { NO_ATT_ROW, attShiftText, type AttShiftState, type EngineAttRow } from "@/lib/tracking/oldTracker";
import { AttendanceRows } from "@/components/AttendanceRows";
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
  const noAttendance = groups.flatMap((g) => g.rows.flatMap((r) => r.shifts.filter(isNoPaper).map((x) => `${r.dept} (${x.shift})`)));
  return (
    <div className="space-y-4">
      {noAttendance.length > 0 && (
        <p role="status" className="alert alert-bad">
          <span><b>{noAttendance.length} department shift{noAttendance.length === 1 ? "" : "s"} recorded production with no attendance paper</b>, counted as 0 people: {noAttendance.join(", ")}. Read their attendance paper on the Plan Tracker, or type it here.</span>
        </p>
      )}
      {groups.map(({ line, rows }) => (
        <AttendanceRows key={line} line={line} hrs={hrs}
          rows={rows.map((r) => ({ dept: r.dept, total: r.total, present: r.present, absent: r.absent, overtime: r.overtime, noPaper: r.shifts.some(isNoPaper), recs: recordingsOf(sources?.[r.dept]), state: <ShiftStates shifts={r.shifts} sources={sources?.[r.dept]} /> }))} />
      ))}
      <p className="text-xs text-muted">Recorded from the papers through the API, or typed here. Man-hours = present × {hrs.short} h + overtime people × {hrs.overtime} h.</p>
    </div>
  );
}

