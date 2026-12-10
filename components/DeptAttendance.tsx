"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, TriangleAlert } from "lucide-react";
import { saveDeptAttendance } from "@/app/shifts/actions";
import { absentOf, attendanceDeptLabel, attendanceHours, attendanceIssue, attendanceWarning, dayManpower } from "@/lib/domain/attendanceFigures";
import type { RosterDept } from "@/lib/domain/shifts";
import type { DeptDayData, DeptDayRow } from "@/lib/server/deptAttendance";

// The Shifts tab's attendance: the day by department, the way the plant's
// daily report keeps it — each department's total man-power, present,
// absent and the people on overtime, with the man-hours they make and the
// line's total. Typed here, or uploaded with the report on the Plan Tracker
// (components/DailySheetImport.tsx) — the same figures either way
// (lib/server/deptAttendance.ts). The man-power is not typed here: it is the
// workers registered in the department (Workers), or the figure the day was
// recorded with (dayManpower) — the server takes the same, never the page's.

type Draft = { present: string; absent: string; overtime: string };

const num = (s: string): number | null => (s.trim() === "" ? null : Math.max(0, Math.trunc(Number(s) || 0)));
const txt = (n: number | null) => (n === null ? "" : String(n));
const draftOf = (r: DeptDayRow): Draft => ({
  present: txt(r.present),
  absent: r.source ? txt(r.absent) : "",
  overtime: r.source ? txt(r.overtime) : "",
});
const SOURCE_WORD: Record<string, string> = { manual: "Saved", sheet: "From the daily report", roster: "Worker by worker (older)" };

export function DeptAttendance({ data, editableDepts, depts }: { data: DeptDayData; editableDepts: RosterDept[]; depts: RosterDept[] }) {
  const router = useRouter();
  const shown = useMemo(() => data.rows.filter((r) => depts.includes(r.dept)), [data.rows, depts]);
  const init = () => Object.fromEntries(data.rows.map((r) => [r.dept, draftOf(r)])) as Record<string, Draft>;
  const [drafts, setDrafts] = useState<Record<string, Draft>>(init);
  // the day saved comes back from the server: the drafts start again from it
  const [base, setBase] = useState(data);
  if (base !== data) { setBase(data); setDrafts(init()); }
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSave] = useTransition();
  const hrs = data.shiftHours;

  const valuesOf = (r: DeptDayRow) => {
    const d = drafts[r.dept];
    const roster = dayManpower(r), present = num(d.present) ?? 0;
    return { dept: r.dept, roster, present, absent: num(d.absent), overtime: num(d.overtime) ?? 0 };
  };
  const changed = (r: DeptDayRow) => {
    const a = draftOf(r), b = drafts[r.dept];
    return a.present !== b.present || a.absent !== b.absent || a.overtime !== b.overtime;
  };
  // a department is sent once its present is typed and something moved
  const toSave = shown.filter((r) => editableDepts.includes(r.dept) && drafts[r.dept].present.trim() !== "" && changed(r));
  const problems = toSave.map((r) => attendanceIssue(valuesOf(r), editableDepts)).filter(Boolean);

  const set = (dept: string, k: keyof Draft, v: string) => { setMsg(null); setDrafts((ds) => ({ ...ds, [dept]: { ...ds[dept], [k]: v } })); };

  function save() {
    setMsg(null);
    startSave(async () => {
      const fd = new FormData();
      fd.set("date", data.dateISO);
      fd.set("rows", JSON.stringify(toSave.map(valuesOf)));
      const res = await saveDeptAttendance(fd);
      setMsg(res.ok ? { ok: true, text: `${res.saved?.length ?? 0} department${res.saved?.length === 1 ? "" : "s"} saved.` } : { ok: false, text: res.error ?? "Not saved." });
      if (res.ok) router.refresh();
    });
  }

  const lines = (["TR", "LV"] as const).map((line) => ({ line, rows: shown.filter((r) => r.line === line) })).filter((g) => g.rows.length);
  return (
    <div className="space-y-4">
      {lines.map(({ line, rows }) => {
        const tot = rows.reduce((t, r) => {
          const v = valuesOf(r);
          const filled = drafts[r.dept].present.trim() !== "";
          return {
            roster: t.roster + (v.roster ?? 0), present: t.present + v.present, absent: t.absent + (filled ? absentOf(v) ?? 0 : 0),
            overtime: t.overtime + v.overtime, hours: t.hours + (filled ? attendanceHours(v, hrs.short, hrs.overtime).hours : 0),
          };
        }, { roster: 0, present: 0, absent: 0, overtime: 0, hours: 0 });
        return (
          <section key={line} className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <caption className="bg-surface-2 px-3 py-2 text-left font-bold">{line === "TR" ? "Transformers" : "LV panels & meter boxes"}</caption>
              <thead className="bg-brand-fill text-xs text-white">
                <tr>
                  <th className="p-2 text-left">Department</th>
                  <th className="p-2 text-center" title="From the workers registered in each department (Workers) — not typed here">Total Man-Power</th>
                  <th className="p-2 text-center">Present</th>
                  <th className="p-2 text-center">Absent</th>
                  <th className="p-2 text-center" title={`People who stayed for overtime — each ${hrs.overtime} h (Settings)`}>Overtime</th>
                  <th className="p-2 text-center" title={`Present × ${hrs.short} h + overtime × ${hrs.overtime} h`}>Man-hours</th>
                  <th className="p-2 text-left">State</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = drafts[r.dept];
                  const v = valuesOf(r);
                  const can = editableDepts.includes(r.dept) && !saving;
                  const filled = d.present.trim() !== "";
                  const issue = filled && changed(r) ? attendanceIssue(v, editableDepts) : null;
                  const warn = filled ? attendanceWarning({ ...v, absent: v.absent }) : null;
                  const cell = (k: keyof Draft, placeholder = "") => (
                    <td className="p-1.5 text-center">
                      <input type="number" min={0} step={1} inputMode="numeric" className="ctl w-20 text-center tabnum" value={d[k]} placeholder={placeholder} disabled={!can}
                        aria-label={`${attendanceDeptLabel(r.dept)}: ${k}`} onChange={(e) => set(r.dept, k, e.target.value)} />
                    </td>
                  );
                  return (
                    <tr key={r.dept} className="border-t align-top">
                      <td className="p-2 font-semibold">{attendanceDeptLabel(r.dept)}</td>
                      <td className="p-2 text-center font-semibold tabnum" title="From Workers — not typed here">{v.roster ?? "—"}</td>
                      {cell("present")}
                      {cell("absent", filled && v.roster !== null ? String(Math.max(0, v.roster - v.present)) : "")}
                      {cell("overtime", "0")}
                      <td className="p-2 text-center font-semibold tabnum">{filled ? attendanceHours(v, hrs.short, hrs.overtime).hours : "—"}</td>
                      <td className="p-2 text-xs">
                        {r.source && !changed(r) && <span className="inline-flex items-center gap-1 text-ok-fg"><CheckCircle2 size={13} aria-hidden /> {SOURCE_WORD[r.source] ?? "Saved"}{r.recordedBy ? ` · ${r.recordedBy}` : ""}</span>}
                        {changed(r) && <span className="font-semibold text-warn-fg">Not saved</span>}
                        {!r.source && !changed(r) && <span className="text-muted">Not recorded</span>}
                        {r.perWorker > 0 && changed(r) && <span className="block text-warn-fg">Saving replaces its {r.perWorker} worker-by-worker rows.</span>}
                        {issue && <span className="mt-0.5 flex items-start gap-1 font-semibold text-bad-fg"><TriangleAlert size={12} className="mt-px shrink-0" aria-hidden />{issue}</span>}
                        {!issue && warn && <span className="mt-0.5 block text-warn-fg">{warn}</span>}
                      </td>
                    </tr>
                  );
                })}
                <tr className="border-t-2 bg-ok-bg/50 font-bold">
                  <td className="p-2">Total</td>
                  <td className="p-2 text-center tabnum">{tot.roster}</td>
                  <td className="p-2 text-center tabnum">{tot.present}</td>
                  <td className="p-2 text-center tabnum">{tot.absent}</td>
                  <td className="p-2 text-center tabnum">{tot.overtime}</td>
                  <td className="p-2 text-center tabnum">{Math.round(tot.hours * 10) / 10}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </section>
        );
      })}
      {lines.length === 0 && <p className="text-sm text-muted">No department in this filter.</p>}
      <div className="flex flex-wrap items-center justify-end gap-3 no-print">
        <span role="status" className={`text-xs ${msg ? (msg.ok ? "font-semibold text-ok-fg" : "font-semibold text-bad-fg") : "text-muted"}`}>
          {msg ? msg.text : `Man-hours = present × ${hrs.short} h + overtime people × ${hrs.overtime} h. Absent left empty = man-power − present.`}
        </span>
        {editableDepts.length > 0 && (
          <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving || toSave.length === 0 || problems.length > 0}>
            {saving && <Loader2 size={14} className="animate-spin" aria-hidden />} Save{toSave.length ? ` ${toSave.length}` : ""}
          </button>
        )}
      </div>
    </div>
  );
}
