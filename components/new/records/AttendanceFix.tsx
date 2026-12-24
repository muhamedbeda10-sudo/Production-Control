"use client";

import { useState, useTransition } from "react";
import { Button, Checkbox, Dialog, Field, Notice, NumberInput, Textarea, TextInput } from "hadi-next";
import { reviewLog, saveLog } from "@/app/records/actions";
import { useUnsaved } from "@/components/useUnsaved";
import { formatDayShort } from "@/lib/domain/format";
import { ATT_FIGURES, attFixIssue, type AttEntry, type AttFix } from "@/lib/tracking/recordingLog";
import { ATT_HEAD, attFixOf } from "./AttendanceView";

/** What the check asks of a change before it saves: a row that now looks recorded already, a reviewed photo. */
export interface FixAsks { flags: { id: number; why: string[] }[]; reviewed?: boolean }

/** A paper's own attendance row fixed (ADR 0120, #977): its figures and its note. A figure changed in its cell opens it
 *  only when the check asks for a yes or a reason. */
export function AttendanceFix({ row, preset, asks: asked, onClose, onDone }: { row: AttEntry; /** a figure already changed in its cell, with what its check asks */ preset?: AttFix; asks?: FixAsks; onClose: () => void; onDone: (saved: AttFix) => void }) {
  const start0 = attFixOf(row), [fix, setFix] = useState<AttFix>(preset ?? start0), [reason, setReason] = useState(""), [asks, setAsks] = useState<FixAsks>(asked ?? { flags: [] });
  const [anyway, setAnyway] = useState(false), [error, setError] = useState(""), [busy, start] = useTransition();
  const typed = JSON.stringify(fix) !== JSON.stringify(start0), unticked = asks.flags.length > 0 && !anyway, noReason = !!asks.reviewed && !reason.trim();
  useUnsaved(typed && "The figures typed here");
  // another figure is another question: the yes given for the last one does not pass it
  const set = (part: Partial<AttFix>) => { setAsks((a) => ({ ...a, flags: [] })); setAnyway(false); setFix((f) => ({ ...f, ...part })); };
  const save = () => {
    const issue = attFixIssue(fix);
    if (issue) { setError(`The attendance: ${issue}.`); return; }
    start(async () => {
      setError("");
      const change = { kind: "att" as const, id: row.id, fix, was: start0, anyway: anyway ? [row.id] : [] };
      const r = await reviewLog({ change }).catch(() => ({ ok: false as const, error: "The change could not be checked: try again." }));
      if (!r.ok) { setError(r.error); return; }
      setAsks(r.data);
      if ((r.data.flags.length && !anyway) || (r.data.reviewed && !reason.trim())) return;
      const s = await saveLog({ change, at: r.data.at, reason }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
      if (s.ok) { onDone(fix); onClose(); } else setError(s.error);
    });
  };
  return (
    <Dialog open wide title={`${row.dept}, ${row.shift.toLowerCase()}, ${formatDayShort(row.day)}`} dirty={typed && !preset} onClose={() => { if (!busy) onClose(); }}
      actions={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant="main" busy={busy} disabled={!typed || unticked || noReason} title={unticked ? "Tick it, or change the figures" : noReason ? "Say why it changes" : undefined} onClick={save}>Save</Button></>}>
      <div className="new-change">
      <div className="new-fix">
        {ATT_FIGURES.map((k) => <Field key={k} label={ATT_HEAD[k]}><NumberInput min={0} value={fix[k]} onChange={(v) => set({ [k]: v })} /></Field>)}
      </div>
      <Field label="Note" optional><Textarea rows={2} maxLength={500} value={fix.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      {asks.flags.map((f) => <Notice key={f.id} tone="warning">{f.why.join(". ")}. <Checkbox label="Save it all the same" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} /></Notice>)}
      <Field label="Why it changes" optional={!asks.reviewed} hint={asks.reviewed ? "Its photo was reviewed: the reason is kept in its history" : undefined}><TextInput value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></Field>
      {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Dialog>
  );
}
