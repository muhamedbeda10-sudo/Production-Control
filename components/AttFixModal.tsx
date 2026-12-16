"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { Users } from "lucide-react";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { Button } from "@/components/primitives";
import { useLeaveGuard } from "@/components/useUnsaved";
import { reviewLog, saveLog } from "@/app/log/actions";
import { attFixOf } from "@/components/AttendanceLog";
import { ATT_FIGURES, attFixIssue, type AttEntry, type AttFix } from "@/lib/tracking/recordingLog";

// A paper's own attendance row fixed in place (ADR 0120, #977) from Log › Attendance (the menu's Edit, or a figure changed
// in its cell on a reviewed paper, which asks its reason), loaded with its first use. The department's shift is the sum
// of its papers' rows. Rows are added at the table's foot (components/AttTyping.tsx).

const LABEL: Record<(typeof ATT_FIGURES)[number], string> = { present: "Present", absent: "Absent", vacation: "Vacation", rental: "Rental", overtime: "Overtime", leadman: "Leadman" };

export function AttFixModal({ row, preset, onClose, onDone }: {
  /** the row fixed */ row: AttEntry;
  /** a figure already changed in its cell (a reviewed paper's row asks its reason here) */ preset?: AttFix;
  onClose: () => void; onDone: () => void;
}) {
  const start0 = attFixOf(row);
  const [fix, setFix] = useState<AttFix>(preset ?? start0);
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
    start(async () => {
      setError("");
      const change = { kind: "att" as const, id: row.id, fix };
      // an attendance row moves no MO: the review only takes the inputs' stamp the save is checked against
      const r = await reviewLog({ change }).catch(() => ({ ok: false as const, error: "The change could not be checked: try again." }));
      if (!r.ok) { setError(r.error); return; }
      const s = await saveLog({ change, at: r.data.at, reason }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
      if (s.ok) { onClose(); onDone(); } else setError(s.error);
    });
  };
  return (
    <Modal title={`${row.dept} · ${row.shift} · ${row.day}`} sub="This paper's own attendance" icon={Users} busy={pending} onClose={() => guard(onClose)} width="max-w-2xl">
      {dialog}
      <form id={formId} onSubmit={submit}>
        <ModalSection title="The row" hint="The department's shift is the sum of its papers' rows.">
          <div className="fix-grid">
            {ATT_FIGURES.map((k) => (
              <label key={k}>{LABEL[k]}
                <input className="ctl tabnum" type="number" inputMode="numeric" min={0} step={1} value={fix[k] ?? ""} onChange={(e) => set(k, e.target.value)} autoFocus={!preset && k === "present"} />
              </label>
            ))}
          </div>
          <label className="fix-reason">Note
            <textarea className="ctl w-full" rows={2} maxLength={500} value={fix.note} onChange={(e) => set("note", e.target.value)} />
          </label>
        </ModalSection>
        <label className="fix-reason">{preset ? "Why? Its paper was reviewed: the reason is kept in Change history" : "Why (optional)"}
          <input className="ctl w-full" type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What was wrong" maxLength={300} autoFocus={!!preset} />
        </label>
      </form>
      {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
      <ModalActions>
        <Button variant="ghost" onClick={() => guard(onClose)} disabled={pending}>Cancel</Button>
        <Button type="submit" form={formId} variant="primary" busy={pending} busyLabel="Saving…" disabled={!typed || (!!preset && !reason.trim())}>Save</Button>
      </ModalActions>
    </Modal>
  );
}
