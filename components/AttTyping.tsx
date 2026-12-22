"use client";

import { useState, useTransition, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { HoverSelect } from "@/components/HoverSelect";
import { Button, IconButton } from "@/components/primitives";
import { addPaperAtt } from "@/app/records/actions";
import { SHIFT_NAMES } from "@/lib/tracking/intake";
import { ATT_TYPED_FIGURES, attTypedEmpty, blankAttTyped, type AttTyped } from "@/lib/tracking/logTyping";

// Attendance rows typed on Log › Attendance as on Production (#941, Beda 16-12): the empty row at the table's foot takes
// a row, Enter in its last figure adds the next one (the shift kept), Ctrl + D duplicates the rows picked, a paste from
// Excel adds its rows; Save records them into the paper open beside the rows, else as one typed recording. The checks
// are the server's (addPaperAttendance in lib/server/paperIntake.ts). Loaded with its first use (the page's budget).

const SHIFTS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
const HEAD: Record<(typeof ATT_TYPED_FIGURES)[number], string> = { present: "Present", absent: "Absent", vacation: "Vacation", rental: "Rental", overtime: "Overtime", leadman: "Leadman" };

export function AttTypedRows({ rows, set, day, depts, into, onSaved }: {
  rows: AttTyped[]; set: (rows: AttTyped[]) => void; day: string; depts: readonly string[]; into: number | null; onSaved: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const deptPicks = [...new Set(depts)].map((d) => ({ value: d, label: d }));
  const put = (key: number, f: keyof AttTyped, v: string) => set(rows.map((r) => (r.key !== key ? r : f === "shift" || f === "dept" ? { ...r, [f]: v } : { ...r, [f]: v.trim() === "" ? null : Number(v) })));
  const add = (like?: AttTyped) => {
    const key = Math.max(0, ...rows.map((r) => r.key)) + 1;
    set([...rows, blankAttTyped(key, like ?? rows.at(-1))]);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`tr[data-att-typed="${key}"] [data-typed-first] button`)?.focus());
  };
  const send = rows.filter((r) => r.dept || !attTypedEmpty(r));
  const save = () => start(async () => {
    setError("");
    const r = await addPaperAtt({
      recording: into,
      rows: send.map((t) => ({ date: day, shift: t.shift, dept: t.dept, fix: { present: t.present, absent: t.absent, vacation: t.vacation, rental: t.rental, overtime: t.overtime, leadman: t.leadman, note: "" } })),
    }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
    if (r.ok) { set([]); onSaved(); } else setError(r.error);
  });
  const keys = (r: AttTyped) => (e: ReactKeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (send.length) save(); }
    else if (e.key === "Enter" && (e.target as HTMLElement).getAttribute("aria-label") === HEAD.leadman && rows.at(-1)?.key === r.key) { e.preventDefault(); add(r); }
  };
  return (
    <>
      {rows.map((r) => (
        <tr key={r.key} data-att-typed={r.key} className="row-typed" onKeyDown={keys(r)} data-own-click="">
          <td data-typed-first=""><HoverSelect hover={false} label="Shift" value={r.shift} options={SHIFTS} onChange={(v) => put(r.key, "shift", v)} display={r.shift || "—"} /></td>
          <td><HoverSelect hover={false} label="Department" value={r.dept} options={deptPicks} onChange={(v) => put(r.key, "dept", v)} display={r.dept || "—"} /></td>
          {ATT_TYPED_FIGURES.map((k) => (
            <td key={k}><input className="ctl cell-inline tabnum text-right" aria-label={HEAD[k]} type="number" inputMode="numeric" min={0} step={1} value={r[k] ?? ""} onChange={(e) => put(r.key, k, e.target.value)} title={k === "leadman" ? "Enter: the next row · Ctrl + Enter: save" : undefined} /></td>
          ))}
          <td className="text-right"><IconButton icon={X} label="Remove this typed row" onClick={() => set(rows.filter((x) => x.key !== r.key))} /></td>
        </tr>
      ))}
      <tr className="row-typed-new" data-own-click="">
        <td colSpan={9}>
          <span className="inline-flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => add()}>New row</Button>
            <span className="text-muted text-sm">or paste rows from Excel (Shift, Department, Present, Absent, Vacation, Rental, Overtime, Leadman) · Ctrl + D duplicates the rows picked</span>
            {send.length > 0 && <Button className="ms-auto" size="sm" variant="primary" busy={pending} busyLabel="Saving…" onClick={save}>{into !== null ? "Save to this paper" : "Save"} · {send.length} row{send.length === 1 ? "" : "s"}</Button>}
          </span>
          {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
        </td>
      </tr>
    </>
  );
}
