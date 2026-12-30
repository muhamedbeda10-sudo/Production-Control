"use client";

import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Button, Checkbox, Dialog, IconButton, Notice, NumberInput, Select } from "hadi-ui";
import { addPaperAtt } from "@/app/records/actions";
import { saveTypedAtt } from "@/app/records/attendanceActions";
import { SHIFT_PICKS } from "@/components/logChange";
import { useUnsaved } from "@/components/useUnsaved";
import { attendanceHours } from "@/lib/domain/attendanceFigures";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { AttendanceFeed } from "@/lib/server/recordsPage";
import { flagStops, type RowFlag, type RowTicks } from "@/lib/tracking/intake";
import { ATT_TYPED_FIGURES, attTypedEmpty, blankAttTyped, type AttTyped } from "@/lib/tracking/logTyping";
import { ATT_HEAD, ShiftPick } from "./AttendanceView";
import { NoProductionTick } from "./PapersView";

// Attendance typed by hand (Beda 09-12, 16-12): rows of a paper as in Excel, or one shift's departments at once. The
// checks are the server's: a row that looks recorded already comes back with its question under it (ADR 0133).

const NOT_REACHED = "Not saved: check your connection and try again.";
const key = (shift: string, dept: string) => `${shift.trim().toLowerCase()}|${dept.trim().replace(/\s+/g, " ").toLowerCase()}`;

export function TypedAttendance({ rows, set, day, depts, into, onSaved }: { rows: AttTyped[]; set: (rows: AttTyped[]) => void; day: string; depts: string[]; /** the photo they join */ into: number | null; onSaved: () => void }) {
  const [flags, setFlags] = useState<Record<number, RowFlag>>({}), [ticks, setTicks] = useState<Record<number, RowTicks>>({}), [error, setError] = useState(""), [busy, start] = useTransition();
  /** A row edited is asked again, with the rows of the department shifts it leaves and joins: one may repeat only it. */
  const forget = (r: AttTyped, to: Partial<AttTyped> = {}) => {
    const near = new Set(rows.filter((x) => [r, { ...r, ...to }].some((g) => x.shift === g.shift && x.dept === g.dept)).map((x) => x.key));
    const without = <T,>(all: Record<number, T>) => Object.fromEntries(Object.entries(all).filter(([k]) => !near.has(Number(k)))) as Record<number, T>;
    setFlags(without); setTicks(without);
  };
  const put = (r: AttTyped, part: Partial<AttTyped>) => { forget(r, part); set(rows.map((x) => (x.key === r.key ? { ...x, ...part } : x))); };
  const next = () => set([...rows, blankAttTyped(Math.max(0, ...rows.map((r) => r.key)) + 1, { shift: rows.at(-1)?.shift })]);
  const send = rows.filter((r) => r.dept || !attTypedEmpty(r)), undecided = send.some((r) => flagStops(flags[r.key], ticks[r.key] ?? {}));
  const save = () => { if (send.length && !undecided) start(async () => {
    setError("");
    const r = await addPaperAtt({ recording: into, rows: send.map((t) => ({ date: day, shift: t.shift, dept: t.dept, fix: { present: t.present, absent: t.absent, vacation: t.vacation, rental: t.rental, overtime: t.overtime, leadman: t.leadman, note: "" }, ...ticks[t.key] })) }).catch(() => ({ ok: false as const, error: NOT_REACHED }));
    if (r.ok) { onSaved(); return; }
    setError(r.error);
    if ("detail" in r && r.detail) setFlags(Object.fromEntries(r.detail.att.flatMap((f, i) => (f ? [[send[i].key, f]] : []))));
  }); };
  const keys = (r: AttTyped) => (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.defaultPrevented || e.target instanceof HTMLButtonElement) return;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); save(); }
    else if ((e.target as HTMLElement).getAttribute("aria-label") === ATT_HEAD.leadman && rows.at(-1)?.key === r.key) { e.preventDefault(); next(); }
  };
  const box = useRef<HTMLElement>(null), count = rows.length, was = useRef(0);
  // the row just added takes the typing
  useEffect(() => { if (count > was.current) box.current?.querySelector<HTMLElement>("tbody tr:last-child select")?.focus(); was.current = count; }, [count]);
  return (
    <section className="new-typed" ref={box} aria-label="Attendance rows being typed">
      <header><b>{formatFigure(rows.length)} {rows.length === 1 ? "row" : "rows"} being typed, not saved</b><span className="hd-muted">{into === null ? "Paste rows from Excel to add them." : "They join the photo open beside."} Enter in the last figure adds the next row, Ctrl + Enter saves.</span></header>
      <div className="new-scroll"><table>
        <thead><tr>{["Shift", "Department", ...ATT_TYPED_FIGURES.map((k) => ATT_HEAD[k])].map((h) => <th key={h} scope="col">{h}</th>)}<th scope="col"><span className="hd-sr">Remove</span></th></tr></thead>
        <tbody>{rows.flatMap((r) => [
          <tr key={r.key} onKeyDown={keys(r)}>
            <td><Select aria-label="Shift" placeholder="Shift" options={SHIFT_PICKS} value={r.shift} onChange={(e) => put(r, { shift: e.target.value })} /></td>
            <td><Select aria-label="Department" placeholder="Department" options={[...new Set(depts)].map((x) => ({ value: x, label: x }))} value={r.dept} onChange={(e) => put(r, { dept: e.target.value })} /></td>
            {ATT_TYPED_FIGURES.map((k) => <td key={k}><NumberInput aria-label={ATT_HEAD[k]} min={0} value={r[k]} onChange={(v) => put(r, { [k]: v })} /></td>)}
            <td><IconButton label="Remove this typed row" icon={<X size={16} aria-hidden />} onClick={() => { forget(r); set(rows.filter((x) => x.key !== r.key)); }} /></td>
          </tr>,
          flags[r.key] && <tr key={`${r.key}f`}><td colSpan={9}><Notice tone="warning">{flags[r.key].why.join(". ")}.{flags[r.key].replaces && <Checkbox label="Replace the typed figure" checked={!!ticks[r.key]?.replace} onChange={(e) => { const replace = e.target.checked; setTicks((t) => ({ ...t, [r.key]: { ...t[r.key], replace } })); }} />}{flags[r.key].again && <Checkbox label="Record it all the same" checked={!!ticks[r.key]?.anyway} onChange={(e) => { const anyway = e.target.checked; setTicks((t) => ({ ...t, [r.key]: { ...t[r.key], anyway } })); }} />}</Notice></td></tr>,
        ])}</tbody>
      </table></div>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="new-actions"><Button icon={<Plus size={16} aria-hidden />} onClick={next}>Another row</Button><Button onClick={() => set([])}>Drop them</Button><Button variant="main" busy={busy} disabled={!send.length || undecided} title={undecided ? "Tick each row asked about, or remove it" : undefined} onClick={save}>Save them</Button></div>
    </section>
  );
}

type Draft = { present: number | null; absent: number | null; overtime: number | null };
const FIELDS = ["present", "absent", "overtime"] as const;

/** One shift's departments at once: a department a paper recorded is changed on its own row, so its figures only show.
 *  A department that made nothing is said here too. */
export function TypeShift({ feed, groups, day, shift, onShift, onClose, onSaved }: { feed: AttendanceFeed; groups: AttendanceFeed["groups"]; day: string; shift: "Day" | "Night"; onShift: (s: "day" | "night") => void; onClose: () => void; onSaved: () => void }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}), [error, setError] = useState(""), [busy, start] = useTransition();
  const kept = (dept: string) => feed.typed?.rows[key(shift, dept)], draftOf = (dept: string): Draft => { const p = kept(dept); return drafts[dept] ?? { present: p?.present ?? null, absent: p?.absent ?? null, overtime: p?.overtime ?? null }; };
  const can = (dept: string) => feed.typable.includes(dept) && !feed.onPaper.includes(key(shift, dept));
  const changed = (dept: string) => { const p = kept(dept), x = draftOf(dept); return FIELDS.some((k) => x[k] !== (p?.[k] ?? null)); };
  const send = groups.flatMap((g) => g.depts).filter((x) => can(x) && changed(x) && (draftOf(x).present !== null || kept(x)));
  useUnsaved(send.length > 0 && "The attendance typed here");
  const wait = feed.notStarted[shift], shown = new Set(groups.flatMap((g) => g.depts.map((x) => x.trim().toLowerCase()))), quiet = (feed.noProduction[shift] ?? []).filter((r) => shown.has(r.dept.trim().toLowerCase()) && (r.ticked || (r.rows === 0 && r.can)));
  const save = () => start(async () => {
    setError("");
    const r = await saveTypedAtt({ rows: send.map((dept) => { const p = kept(dept); return { date: day, shift, dept, ...draftOf(dept), was: p ? { present: p.present, absent: p.absent, overtime: p.overtime } : null }; }) }).catch(() => ({ ok: false as const, error: `${NOT_REACHED} Your figures are still here.` }));
    if (r.ok) { onSaved(); onClose(); } else setError(r.error);
  });
  return (
    <Dialog open wide title={`Attendance of ${formatDayShort(day)}, ${shift.toLowerCase()}`} dirty={send.length > 0} onClose={() => { if (!busy) onClose(); }}
      actions={<><Button disabled={busy} onClick={onClose}>Close</Button><Button variant="main" busy={busy} disabled={!send.length || !!wait} onClick={save}>{send.length ? `Save ${formatFigure(send.length)} ${send.length === 1 ? "department" : "departments"}` : "Save"}</Button></>}>
      <div className="new-day-head"><ShiftPick value={shift} onChange={(s) => { if (!send.length) onShift(s); else setError("Save these figures first, or close without them."); }} />{!wait && <span className="hd-muted">Present saves a department; empty it to clear what was typed.</span>}</div>
      {wait ? <Notice tone="warning">{wait}</Notice> : <div className="new-typed new-scroll"><table>
        <thead><tr>{["Department", "Present", "Absent", "Overtime", "Man-hours", "Now"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{groups.map((g) => [<tr key={g.line}><th scope="rowgroup" colSpan={6}>{g.line === "TR" ? "Transformers" : "LV panels and meter boxes"}</th></tr>, ...g.depts.map((dept) => {
          const x = draftOf(dept), p = kept(dept), open = can(dept);
          return <tr key={g.line + dept}><th scope="row">{dept}</th>
            {FIELDS.map((k) => <td key={k}><NumberInput aria-label={`${dept}: ${k}`} min={0} value={x[k]} disabled={!open || busy} onChange={(v) => setDrafts((s) => ({ ...s, [dept]: { ...draftOf(dept), [k]: v } }))} /></td>)}
            <td>{x.present === null ? "–" : formatFigure(attendanceHours({ present: x.present, overtime: x.overtime ?? 0 }, feed.hours.short, feed.hours.overtime).hours)}</td>
            <td className="hd-muted">{open && changed(dept) ? (x.present !== null ? "Not saved" : p ? "Will be cleared" : "Present is needed") : feed.onPaper.includes(key(shift, dept)) ? "On its paper: change it in the list" : p ? p.from : "Not recorded"}</td></tr>;
        })])}</tbody>
      </table></div>}
      {!wait && quiet.length > 0 && <section className="new-moved"><h3>Made nothing on this shift?</h3>{[...new Set(quiet.map((r) => r.dept))].map((dept) => <div key={dept}><b>{dept}</b><NoProductionTick rows={quiet.filter((r) => r.dept === dept)} day={day} shift={shift} onSaved={onSaved} /></div>)}</section>}
      {error && <Notice tone="danger">{error}</Notice>}
    </Dialog>
  );
}
