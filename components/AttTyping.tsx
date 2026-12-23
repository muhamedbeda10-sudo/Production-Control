"use client";

import { Fragment, useEffect, useState, useTransition, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { HoverSelect } from "@/components/HoverSelect";
import { Button, Checkbox, IconButton } from "@/components/primitives";
import { addPaperAtt } from "@/app/records/actions";
import { flagStops, SHIFT_NAMES, type RowFlag, type RowTicks } from "@/lib/tracking/intake";
import { ATT_TYPED_FIGURES, attTypedEmpty, blankAttTyped, type AttTyped } from "@/lib/tracking/logTyping";

// Attendance rows typed on Log › Attendance as on Production (#941, Beda 16-12): the empty row at the table's foot takes
// a row, Enter in its last figure adds the next one (the shift kept), Ctrl + D duplicates the rows picked, a paste from
// Excel adds its rows; Save records them into the paper open beside the rows, else as one typed recording. The checks
// are the server's (addPaperAttendance in lib/server/paperIntake.ts): a row that looks recorded already comes back with
// its reason and its tick under it, as Production's typed rows (ADR 0133), nothing saved
// and every row in its place. Loaded with its first use (the page's budget).

const SHIFTS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
const HEAD: Record<(typeof ATT_TYPED_FIGURES)[number], string> = { present: "Present", absent: "Absent", vacation: "Vacation", rental: "Rental", overtime: "Overtime", leadman: "Leadman" };

export function AttTypedRows({ rows, set, day, depts, into, onSaved }: {
  rows: AttTyped[]; set: (rows: AttTyped[]) => void; day: string; depts: readonly string[]; into: number | null; onSaved: () => void;
}) {
  const [error, setError] = useState("");
  // the check's questions by the row's key, and the person's yes on each; a row edited after is asked again
  const [flags, setFlags] = useState<Record<number, RowFlag>>({});
  const [ticks, setTicks] = useState<Record<number, RowTicks>>({});
  // (with the rows of its department shift, the one it leaves and the one it joins: one may repeat only it)
  const forget = (key: number, to?: Partial<AttTyped>) => {
    const r = rows.find((x) => x.key === key), groups = r ? [r, { ...r, ...to }] : [];
    const near = new Set(rows.filter((x) => groups.some((g) => x.shift === g.shift && x.dept === g.dept)).map((x) => x.key));
    const without = <T,>(all: Record<number, T>) => Object.fromEntries(Object.entries(all).filter(([k]) => !near.has(Number(k)))) as Record<number, T>;
    setFlags(without); setTicks(without);
  };
  const [asked, setAsked] = useState(0); // times the check asked: its first question comes into view, off the Total row
  useEffect(() => { if (asked) document.querySelector("tr[data-att-asked]")?.scrollIntoView({ block: "center" }); }, [asked]);
  const [pending, start] = useTransition();
  const deptPicks = [...new Set(depts)].map((d) => ({ value: d, label: d }));
  const put = (key: number, f: keyof AttTyped, v: string) => { forget(key, { [f]: v }); set(rows.map((r) => (r.key !== key ? r : f === "shift" || f === "dept" ? { ...r, [f]: v } : { ...r, [f]: v.trim() === "" ? null : Number(v) }))); };
  const add = (like?: AttTyped) => {
    const key = Math.max(0, ...rows.map((r) => r.key)) + 1;
    set([...rows, blankAttTyped(key, like ?? rows.at(-1))]);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`tr[data-att-typed="${key}"] [data-typed-first] button`)?.focus());
  };
  const send = rows.filter((r) => r.dept || !attTypedEmpty(r));
  const undecided = send.some((r) => flagStops(flags[r.key], ticks[r.key] ?? {}));
  const save = () => !undecided && start(async () => {
    setError("");
    const r = await addPaperAtt({
      recording: into,
      rows: send.map((t) => ({ date: day, shift: t.shift, dept: t.dept, fix: { present: t.present, absent: t.absent, vacation: t.vacation, rental: t.rental, overtime: t.overtime, leadman: t.leadman, note: "" }, ...ticks[t.key] })),
    }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
    if (r.ok) { set([]); setFlags({}); setTicks({}); onSaved(); return; }
    setError(r.error);
    if ("detail" in r && r.detail) { setFlags(Object.fromEntries(r.detail.att.flatMap((f, i) => (f ? [[send[i].key, f]] : [])))); setAsked((n) => n + 1); }
  });
  const tick = (key: number, t: RowTicks) => setTicks((s) => ({ ...s, [key]: { ...s[key], ...t } }));
  const keys = (r: AttTyped) => (e: ReactKeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (send.length) save(); }
    else if (e.key === "Enter" && (e.target as HTMLElement).getAttribute("aria-label") === HEAD.leadman && rows.at(-1)?.key === r.key) { e.preventDefault(); add(r); }
  };
  return (
    <>
      {rows.map((r) => (
        <Fragment key={r.key}>
        <tr data-att-typed={r.key} className="row-typed" onKeyDown={keys(r)} data-own-click="">
          <td data-typed-first=""><HoverSelect hover={false} label="Shift" value={r.shift} options={SHIFTS} onChange={(v) => put(r.key, "shift", v)} display={r.shift || "—"} /></td>
          <td><HoverSelect hover={false} label="Department" value={r.dept} options={deptPicks} onChange={(v) => put(r.key, "dept", v)} display={r.dept || "—"} /></td>
          {ATT_TYPED_FIGURES.map((k) => (
            <td key={k}><input className="ctl cell-inline tabnum text-right" aria-label={HEAD[k]} type="number" inputMode="numeric" min={0} step={1} value={r[k] ?? ""} onChange={(e) => put(r.key, k, e.target.value)} title={k === "leadman" ? "Enter: the next row · Ctrl + Enter: save" : undefined} /></td>
          ))}
          <td className="text-right"><IconButton icon={X} label="Remove this typed row" onClick={() => { forget(r.key); set(rows.filter((x) => x.key !== r.key)); }} /></td>
        </tr>
        {flags[r.key] && (
          <tr className="row-typed" data-own-click="" data-att-asked={r.key}>
            <td colSpan={9}>
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-warn-fg" role="alert">{flags[r.key].why.join(" · ")}</span>
                {flags[r.key].replaces && <Checkbox warn label="Replace the typed figure" checked={!!ticks[r.key]?.replace} onChange={(e) => tick(r.key, { replace: e.target.checked })} />}
                {flags[r.key].again && <Checkbox warn label="Record anyway" checked={!!ticks[r.key]?.anyway} onChange={(e) => tick(r.key, { anyway: e.target.checked })} />}
              </span>
            </td>
          </tr>
        )}
        </Fragment>
      ))}
      <tr className="row-typed-new" data-own-click="">
        <td colSpan={9}>
          <span className="inline-flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => add()}>New row</Button>
            <span className="text-muted text-sm">or paste rows from Excel (Shift, Department, Present, Absent, Vacation, Rental, Overtime, Leadman) · Ctrl + D duplicates the rows picked</span>
            {send.length > 0 && <Button className="ms-auto" size="sm" variant="primary" busy={pending} busyLabel="Saving…" onClick={save} disabled={undecided} title={undecided ? "Tick each marked row, or remove it" : undefined}>{into !== null ? "Save to this paper" : "Save"} · {send.length} row{send.length === 1 ? "" : "s"}</Button>}
          </span>
          {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
        </td>
      </tr>
    </>
  );
}
