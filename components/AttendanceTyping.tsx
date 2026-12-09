"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import { saveTypedAtt } from "@/app/shifts/actions";
import { attendanceHours } from "@/lib/domain/dailySheet";
import type { EngineAttRow } from "@/lib/tracking/oldTracker";

// One shift's attendance typed by hand (Beda 09-12 18:01: manual and Read papers both), in the old attendance table's
// look: the sheet's departments, Present / Absent / Overtime per department, saved into the same count the papers go
// to — the report, the Dashboard and the Shifts view read it at once. A department already recorded for the shift
// (typed or from a paper) starts from its figures; saving replaces them.

type Draft = { present: string; absent: string; overtime: string };
export type AttPrefill = Record<string, { present: number | null; absent: number | null; overtime: number | null; from: string }>;

const txt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const num = (s: string): number | null => (s.trim() === "" ? null : Number(s)); // a decimal is refused on save, never cut

type Props = {
  groups: { line: "TR" | "LV"; rows: EngineAttRow[] }[];
  dayISO: string;
  shift: "Day" | "Night";
  prefill: AttPrefill;
  editable: string[];
  hrs: { short: number; overtime: number };
  /** the inputs' load time: the form starts again from the saved figures when it moves */
  at: number;
};
type Msg = { ok: boolean; text: string } | null;

/** The save message outlives the form's restart after a save. */
export function AttendanceTyping(props: Props) {
  const [msg, setMsg] = useState<Msg>(null);
  return <TypingForm key={props.at} {...props} msg={msg} setMsg={setMsg} />;
}

function TypingForm({ groups, dayISO, shift, prefill, editable, hrs, msg, setMsg }: Props & { msg: Msg; setMsg: (m: Msg) => void }) {
  const router = useRouter();
  const keyOf = (dept: string) => `${shift.toLowerCase()}|${dept.trim().toLowerCase()}`;
  const start = () => Object.fromEntries(groups.flatMap((g) => g.rows).map((r) => {
    const p = prefill[keyOf(r.dept)];
    return [r.dept, { present: txt(p?.present), absent: txt(p?.absent), overtime: txt(p?.overtime) }];
  })) as Record<string, Draft>;
  const [drafts, setDrafts] = useState<Record<string, Draft>>(start);
  const [saving, startSave] = useTransition();

  const changed = (dept: string) => {
    const p = prefill[keyOf(dept)], d = drafts[dept];
    return d.present !== txt(p?.present) || d.absent !== txt(p?.absent) || d.overtime !== txt(p?.overtime);
  };
  // a department with Present filled is saved; one already recorded whose Present was emptied is cleared
  const toSave = groups.flatMap((g) => g.rows).filter((r) => editable.includes(r.dept) && changed(r.dept) && (drafts[r.dept].present.trim() !== "" || prefill[keyOf(r.dept)] !== undefined));
  const set = (dept: string, k: keyof Draft, v: string) => { setMsg(null); setDrafts((ds) => ({ ...ds, [dept]: { ...ds[dept], [k]: v } })); };

  function save() {
    setMsg(null);
    startSave(async () => {
      const res = await saveTypedAtt({
        rows: toSave.map((r) => ({ date: dayISO, shift, dept: r.dept, present: num(drafts[r.dept].present), absent: num(drafts[r.dept].absent), overtime: num(drafts[r.dept].overtime) })),
      });
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      const saved = res.added + res.changed;
      setMsg({ ok: true, text: [saved ? `${saved} department${saved === 1 ? "" : "s"} saved` : "", res.cleared ? `${res.cleared} cleared` : ""].filter(Boolean).join(", ") + " — the report counts it now." });
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {groups.map(({ line, rows }) => (
        <section key={line} className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <caption className="bg-surface-2 px-3 py-2 text-left font-bold">{line === "TR" ? "Transformers" : "LV panels & meter boxes"} · {shift} shift</caption>
            <thead className="bg-brand-fill text-xs text-white">
              <tr>
                <th className="p-2 text-left">Department</th>
                <th className="p-2 text-center">Present</th>
                <th className="p-2 text-center">Absent</th>
                <th className="p-2 text-center" title={`People who stayed for overtime — each ${hrs.overtime} h (Settings)`}>Overtime</th>
                <th className="p-2 text-center" title={`Present × ${hrs.short} h + overtime × ${hrs.overtime} h`}>Man-hours</th>
                <th className="p-2 text-left">State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = drafts[r.dept], p = prefill[keyOf(r.dept)];
                const can = editable.includes(r.dept) && !saving;
                const filled = d.present.trim() !== "";
                const cell = (k: keyof Draft) => (
                  <td className="p-1.5 text-center">
                    <input type="number" min={0} step={1} inputMode="numeric" className="ctl w-20 text-center tabnum" value={d[k]} disabled={!can}
                      aria-label={`${r.dept}: ${k}`} onChange={(e) => set(r.dept, k, e.target.value)} />
                  </td>
                );
                return (
                  <tr key={r.dept} className="border-t align-top">
                    <td className="p-2 font-semibold">{r.dept}</td>
                    {cell("present")}
                    {cell("absent")}
                    {cell("overtime")}
                    <td className="p-2 text-center font-semibold tabnum">
                      {filled ? Math.round(attendanceHours({ present: num(d.present) ?? 0, overtime: num(d.overtime) ?? 0 }, hrs.short, hrs.overtime).hours * 10) / 10 : "—"}
                    </td>
                    <td className="p-2 text-xs">
                      {changed(r.dept)
                        ? <span className="font-semibold text-warn-fg">{filled ? "Not saved" : p ? "Will be cleared" : "Type Present to save"}</span>
                        : p ? <span className="inline-flex items-center gap-1 text-ok-fg"><CheckCircle2 size={13} aria-hidden /> {p.from}</span>
                          : <span className="text-muted">Not recorded</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
      <div className="flex flex-wrap items-center justify-end gap-3 no-print">
        <span role="status" className={`text-xs ${msg ? (msg.ok ? "font-semibold text-ok-fg" : "font-semibold text-bad-fg") : "text-muted"}`}>
          {msg ? msg.text : "Saved into the same count as Read papers: the report, the Dashboard and this page read it at once."}
        </span>
        <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving || toSave.length === 0}>
          {saving && <Loader2 size={14} className="animate-spin" aria-hidden />} Save{toSave.length ? ` ${toSave.length}` : ""}
        </button>
      </div>
    </div>
  );
}
