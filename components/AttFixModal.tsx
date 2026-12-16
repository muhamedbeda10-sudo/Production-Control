"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { Users } from "lucide-react";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { Button, Select } from "@/components/primitives";
import { useLeaveGuard } from "@/components/useUnsaved";
import { addPaperAtt, reviewLog, saveLog } from "@/app/log/actions";
import { ATT_FIGURES, attFixIssue, type AttEntry, type AttFix } from "@/lib/tracking/recordingLog";

// A paper's own attendance row fixed in place (ADR 0120, #977) from Log › Attendance, or added to the paper open there
// (`add`, Beda 16-12: what the reader missed), loaded with its first use. The department's shift is the sum of its
// papers' rows.

const LABEL: Record<(typeof ATT_FIGURES)[number], string> = { present: "Present", absent: "Absent", vacation: "Vacation", rental: "Rental", overtime: "Overtime", leadman: "Leadman" };

export const attFixOfEntry = (a: AttEntry): AttFix => ({ present: a.present, absent: a.absent, vacation: a.vacation, rental: a.rental, overtime: a.overtime, leadman: a.leadman, note: a.note });

const BLANK: AttFix = { present: null, absent: null, vacation: null, rental: null, overtime: null, leadman: null, note: "" };

export function AttFixModal({ row, add, onClose, onDone }: {
  /** the row fixed */ row?: AttEntry;
  /** or a row added to the open paper: its recording, the day and the departments to pick from */ add?: { recording: number; day: string; depts: readonly string[] };
  onClose: () => void; onDone: () => void;
}) {
  const start0 = row ? attFixOfEntry(row) : BLANK;
  const [shift, setShift] = useState("Day");
  const [dept, setDept] = useState("");
  const [fix, setFix] = useState<AttFix>(start0);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const typed = JSON.stringify(fix) !== JSON.stringify(start0);
  const { guard, dialog } = useLeaveGuard(typed && "The figures typed here");
  const formId = useId();
  const set = (k: keyof AttFix, v: string) => setFix((f) => ({ ...f, [k]: k === "note" ? v : v.trim() === "" ? null : Number(v) }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const issue = attFixIssue(fix);
    if (issue) { setError(`The attendance: ${issue}.`); return; }
    if (add && !dept) { setError("Pick the department."); return; }
    start(async () => {
      setError("");
      if (add) {
        const s = await addPaperAtt({ recording: add.recording, date: add.day, shift, dept, fix }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
        if (s.ok) { onClose(); onDone(); } else setError(s.error);
        return;
      }
      if (!row) return;
      const change = { kind: "att" as const, id: row.id, fix };
      // an attendance row moves no MO: the review only takes the inputs' stamp the save is checked against
      const r = await reviewLog({ change }).catch(() => ({ ok: false as const, error: "The change could not be checked: try again." }));
      if (!r.ok) { setError(r.error); return; }
      const s = await saveLog({ change, at: r.data.at, reason }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
      if (s.ok) { onClose(); onDone(); } else setError(s.error);
    });
  };
  return (
    <Modal title={row ? `${row.dept} · ${row.shift} · ${row.day}` : `Add attendance · ${add?.day ?? ""}`} sub={row ? "This paper's own attendance" : "A row the reader missed, kept as the open paper's own"} icon={Users} busy={pending} onClose={() => guard(onClose)} width="max-w-2xl">
      {dialog}
      <form id={formId} onSubmit={submit}>
        <ModalSection title="The row" hint="The department's shift is the sum of its papers' rows.">
          {add && (
            <div className="fix-grid">
              <label>Shift
                <Select value={shift} onChange={(e) => setShift(e.target.value)}><option>Day</option><option>Night</option></Select>
              </label>
              <label>Department
                <Select value={dept} onChange={(e) => setDept(e.target.value)} autoFocus>
                  <option value="">Pick…</option>
                  {add.depts.map((d) => <option key={d}>{d}</option>)}
                </Select>
              </label>
            </div>
          )}
          <div className="fix-grid">
            {ATT_FIGURES.map((k) => (
              <label key={k}>{LABEL[k]}
                <input className="ctl tabnum" type="number" inputMode="numeric" min={0} step={1} value={fix[k] ?? ""} onChange={(e) => set(k, e.target.value)} autoFocus={!add && k === "present"} />
              </label>
            ))}
          </div>
          <label className="fix-reason">Note
            <textarea className="ctl w-full" rows={3} maxLength={500} value={fix.note} onChange={(e) => set("note", e.target.value)} />
          </label>
        </ModalSection>
        {row && <label className="fix-reason">Why (optional)
          <input className="ctl w-full" type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What was wrong" maxLength={300} />
        </label>}
      </form>
      {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
      <ModalActions>
        <Button variant="ghost" onClick={() => guard(onClose)} disabled={pending}>Cancel</Button>
        <Button type="submit" form={formId} variant="primary" busy={pending} busyLabel="Saving…" disabled={!typed}>{add ? "Add" : "Save"}</Button>
      </ModalActions>
    </Modal>
  );
}
