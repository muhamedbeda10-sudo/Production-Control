"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Ban, Copy, FileImage, History, Pencil, Undo2 } from "lucide-react";
import { attendanceHours } from "@/lib/domain/attendanceFigures";
import type { SheetCols } from "@/lib/domain/sheet";
import { CellEditor, ColTh, EmptyRow, TableFrame, useSheet } from "@/components/DataTable";
import { useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { usePaperOnly, usePaperPanel } from "@/components/PaperPanel";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import type { Change } from "@/components/logChange";
import { reviewLog, saveLog } from "@/app/records/actions";
import { ATT_FIGURES, attFixIssue, type AttEntry, type AttFix } from "@/lib/tracking/recordingLog";
import { attTypedOfPaste, blankAttTyped, type AttTyped } from "@/lib/tracking/logTyping";

// The attendance rows as the Log keeps them (ADR 0120, #977): one row per paper's attendance row (the department's shift
// is the sum of its papers' rows), worked exactly as Log › Production (Beda 16-12): a click picks the row and opens its
// paper (a paper open shows only its rows, the Total row gives every row back), a double click edits a figure in its cell,
// the right click's menu (edit, duplicate, void, put back, History), the heads sort, filter and size, rows typed at the
// foot, Ctrl + D, a paste from Excel; the Total and picked sums. Voided rows only when Show = Voided.

const AttFixModal = dynamic(() => import("@/components/AttFixModal").then((m) => m.AttFixModal), { ssr: false });
const ChangeModal = dynamic(() => import("@/components/LogChangeModal").then((m) => m.ChangeModal), { ssr: false });
const HistoryPanel = dynamic(() => import("@/components/HistoryPanel").then((m) => m.HistoryPanel), { ssr: false });
// typing rows loads with its first use: the page's own bundle stays within its budget
const AttTypedRows = dynamic(() => import("@/components/AttTyping").then((m) => m.AttTypedRows), { ssr: false });

type Figure = (typeof ATT_FIGURES)[number];
/** What a fix's review asks before it is saved: the tick of a row that looks recorded already, a reviewed paper's reason. */
export type FixAsks = Pick<Extract<Awaited<ReturnType<typeof reviewLog>>, { ok: true }>["data"], "flags" | "reviewed">;
const HEAD: Record<Figure, string> = { present: "Present", absent: "Absent", vacation: "Vacation", rental: "Rental", overtime: "Overtime", leadman: "Leadman" };
const whatOf = (a: AttEntry) => `${a.day} ${a.shift} · ${a.dept} · attendance`;
export const attFixOf = (a: AttEntry): AttFix => ({ present: a.present, absent: a.absent, vacation: a.vacation, rental: a.rental, overtime: a.overtime, leadman: a.leadman, note: a.note });

export function AttendanceLog({ rows: all, hrs, canFix, empty, addTo }: {
  rows: readonly AttEntry[]; hrs: { short: number; overtime: number }; canFix: boolean; empty?: string;
  /** rows typed at the foot (Beda 16-12, as on Production): the page's day and its departments; into the open paper */
  addTo?: { day: string; depts: readonly string[] };
}) {
  const router = useRouter();
  const [typed, setTyped] = useState<AttTyped[]>([]);
  const [q] = useSavedFilter("log.q");
  const [onlyVoided] = useSavedToggle("log.voided");
  const hours = (a: AttEntry) => attendanceHours({ present: a.present ?? 0, overtime: a.overtime ?? 0 }, hrs.short, hrs.overtime).hours;
  const needle = q.trim().toLowerCase();
  // a figure nobody has on the day takes no column (the Leadman on most days); what is typed at the foot needs them all
  const figures = typed.length ? ATT_FIGURES : ATT_FIGURES.filter((k) => k !== "leadman" || all.some((a) => a.leadman !== null));
  const kept = all.filter((a) => (onlyVoided ? !!a.voided : !a.voided) && (!needle || [a.shift, a.dept, a.note, ...ATT_FIGURES.map((k) => String(a[k] ?? ""))].some((x) => x.toLowerCase().includes(needle))));
  const paperOnly = usePaperOnly(kept, (a) => a.recording);
  const sheet = useSheet(paperOnly.rows, attCols(hours), "log.attendance");
  const rows = sheet.rows;
  const { shown, open, papers } = usePaperPanel();
  // a department in a shift has a row per paper: the paper tells them apart
  const paperOf = (a: AttEntry) => (a.recording === null ? a.note : paperShort(papers[a.recording]?.files[0]?.name) || a.note);
  const [fixing, setFixing] = useState<{ row: AttEntry; preset?: AttFix; asks?: FixAsks } | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [historyOf, setHistoryOf] = useState<AttEntry | null>(null);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const done = () => router.refresh();
  const canEdit = (a: AttEntry) => canFix && !a.voided;
  const edit = (a: AttEntry) => { if (canEdit(a)) setFixing({ row: a }); };
  // a figure changed in its cell saves at once; a row of a reviewed paper asks its reason, one that now looks recorded
  // already its tick (ADR 0133), both in the row's popup
  const saveCell = async (a: AttEntry, k: Figure, v: string) => {
    const fix = { ...attFixOf(a), [k]: v === "" ? null : Number(v) };
    if (fix[k] === a[k]) return;
    const issue = attFixIssue(fix);
    if (issue) { setError(`${a.dept}: ${issue}.`); return; }
    setError("");
    const change = { kind: "att" as const, id: a.id, fix, was: attFixOf(a) };
    const r = await reviewLog({ change }).catch(() => ({ ok: false as const, error: "The change could not be checked: try again." }));
    if (!r.ok) { setError(r.error); return; }
    if (r.data.flags.length || r.data.reviewed) { setFixing({ row: a, preset: fix, asks: r.data }); return; }
    const s = await saveLog({ change, at: r.data.at, reason: "" }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
    if (s.ok) done();
    else setError(s.error);
  };
  const duplicate = (rs: AttEntry[]) => {
    if (!addTo) return;
    setTyped((t) => { const k = Math.max(0, ...t.map((r) => r.key)) + 1; return [...t, ...rs.map((a, i) => blankAttTyped(k + i, { shift: a.shift, dept: a.dept }))]; });
  };
  // a paste of Excel rows anywhere outside a field adds them as typed rows (as on Production)
  useEffect(() => {
    if (!addTo) return;
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target instanceof Element ? e.target : null, text = e.clipboardData?.getData("text/plain") ?? "";
      // only while the table shows (Shifts keeps the stops' view mounted beside it)
      if (!box.current?.offsetParent || el?.closest("input, textarea, [contenteditable]") || !text.includes("\t") || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      setTyped((t) => [...t, ...attTypedOfPaste(text, Math.max(0, ...t.map((r) => r.key)) + 1)]);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [addTo]);
  const voidRows = (rs: AttEntry[]) => { const live = rs.filter((a) => !a.voided); if (canFix && live.length) setChange({ kind: "void", ids: live.map((a) => a.id), what: live.length === 1 ? whatOf(live[0]) : `${live.length} attendance rows` }); };
  const paperRows = shown === null ? [] : rows.filter((a) => a.recording === shown).map((a) => a.id);
  const pick = useRowPick(rows, {
    follow: { key: shown, ids: paperRows },
    onOpen: (a) => { if (a.recording !== null && a.recording !== shown) open(a.recording, 0); },
    onEdit: edit,
    onVoid: canFix ? voidRows : undefined,
    onDuplicate: addTo ? duplicate : undefined,
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null, live = rs.filter((a) => !a.voided), gone = rs.filter((a) => a.voided);
      const entries: MenuEntry[] = [{ heading: one ? `${one.dept} · ${one.shift}` : `${rs.length} attendance rows picked` }];
      if (one?.recording != null) entries.push({ key: "paper", label: "Show its paper", icon: FileImage, onSelect: () => open(one.recording!, 0) });
      if (one && canEdit(one)) entries.push({ key: "edit", label: "Edit…", icon: Pencil, hint: "Or double-click a figure (E)", onSelect: () => edit(one) });
      if (addTo) entries.push({ key: "dup", label: rs.length === 1 ? "Duplicate as a new row" : `Duplicate as ${rs.length} rows`, icon: Copy, hint: "Ctrl + D: the shift and department", onSelect: () => duplicate(rs) });
      if (one) entries.push({ key: "history", label: "History", icon: History, onSelect: () => setHistoryOf(one) });
      if (canFix && (live.length || gone.length)) entries.push({ sep: true });
      if (canFix && live.length) entries.push({ key: "void", label: live.length === 1 ? "Void…" : `Void ${live.length} rows…`, icon: Ban, danger: true, hint: "Delete", onSelect: () => voidRows(live) });
      if (canFix && gone.length) entries.push({ key: "restore", label: gone.length === 1 ? "Put back" : `Put back ${gone.length} rows`, icon: Undo2, onSelect: () => setChange({ kind: "restore", ids: gone.map((a) => a.id), what: gone.length === 1 ? whatOf(gone[0]) : `${gone.length} attendance rows` }) });
      return entries;
    },
  });
  const counted = (rs: readonly AttEntry[]) => rs.filter((a) => !a.voided);
  const sum = (rs: readonly AttEntry[], f: (a: AttEntry) => number | null) => counted(rs).reduce((t, a) => t + (f(a) ?? 0), 0);
  return (
    <>
      <div ref={box} />
      {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
      <TableFrame density="own" sheet={sheet}>
        <table className="table-cards erp-table grid-lines w-full border-collapse log-table">
          <thead>
            <tr>
              <ColTh col="shift" name="Shift" /><ColTh col="dept" name="Department" />
              {figures.map((k) => <ColTh key={k} col={k} name={HEAD[k]} />)}
              <ColTh col="hours" name="Man-hours" title={`Present × ${hrs.short} h + overtime × ${hrs.overtime} h`} />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={figures.length + 3}>{paperOnly.none ?? <span className="text-muted">{empty ?? "No attendance recorded."}</span>}</EmptyRow>}
            {rows.map((a) => {
              const rp = pick.rowProps(a);
              const cls = [rp.className, a.review?.length && "row-review", a.voided && "log-voided", shown !== null && a.recording === shown && "paper-shown"].filter(Boolean).join(" ") || undefined;
              return (
                <tr key={a.id} {...rp} className={cls} title={[a.voided && `Voided${a.voided.by ? ` by ${a.voided.by}` : ""}${a.voided.reason ? `: ${a.voided.reason}` : ""}`, a.recording === null && "No paper (typed, or from the planning sheet)"].filter(Boolean).join("\n") || undefined}>
                  <td>{a.shift}</td>
                  <td>{a.dept}{paperOf(a) && <span className="fl-sub" title={paperOf(a)}>{paperOf(a)}</span>}</td>
                  {figures.map((k) => <FigureCell key={k} row={a} field={k} canEdit={canEdit(a)} onCommit={(v) => void saveCell(a, k, v)} />)}
                  <td className="tabnum text-right">{Math.round(hours(a) * 10) / 10}</td>
                </tr>
              );
            })}
            {addTo && <AttTypedRows key={addTo.day} rows={typed} set={setTyped} day={addTo.day} depts={addTo.depts} into={shown} onSaved={done} />}
          </tbody>
          <PickFoot shown={rows.length} picked={pick.picked.length}>{(which) => {
            const rs = which === "total" ? rows : pick.picked;
            return (
              <>
                <td colSpan={2}>{which === "total" ? (paperOnly.only ? "This paper" : "Total") : "Picked"} · {counted(rs).length}{which === "total" && paperOnly.toggle}</td>
                {figures.map((k) => <td key={k} className="tabnum text-right">{sum(rs, (a) => a[k])}</td>)}
                <td className="tabnum text-right">{Math.round(sum(rs, hours) * 10) / 10}</td>
              </>
            );
          }}</PickFoot>
        </table>
      </TableFrame>
      {pick.menu}
      {fixing && <AttFixModal row={fixing.row} preset={fixing.preset} asks={fixing.asks} onClose={() => setFixing(null)} onDone={done} />}
      {change && <ChangeModal change={change} onClose={() => setChange(null)} onDone={done} />}
      {historyOf && <HistoryPanel title={whatOf(historyOf)} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
    </>
  );
}

/** A paper's name without its day, shift and ending: "TX-Cutting B4-09". */
export const paperShort = (name: string | undefined): string => (name ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/^\d{4}-\d{2}-\d{2}[ _-]*/, "").replace(/[ _-]*(day|night)\b/gi, "").replace(/_/g, " ").trim();

/** The heads' sort and filter (every Log table filters from its column heads). */
export const attCols = (hours: (a: AttEntry) => number): SheetCols<AttEntry> => ({
  shift: (a) => a.shift, dept: (a) => a.dept, present: (a) => a.present, absent: (a) => a.absent, vacation: (a) => a.vacation, rental: (a) => a.rental,
  overtime: (a) => a.overtime, leadman: (a) => a.leadman, hours,
});

/** A figure a double click edits in its cell (as Production's Qty): Enter saves, Escape puts it back. */
function FigureCell({ row, field, canEdit, onCommit }: { row: AttEntry; field: Figure; canEdit: boolean; onCommit: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const cls = `tabnum text-right${field === "present" ? " font-bold" : ""}`;
  if (!editing) return <td className={cls} onDoubleClick={(e) => { if (!canEdit) return; e.stopPropagation(); window.getSelection()?.removeAllRanges(); setEditing(true); }} title={canEdit ? "Double-click to change it here" : undefined}>{row[field] ?? "—"}</td>;
  return (
    <td className={cls} data-own-click="" onBlur={() => setEditing(false)}>
      <CellEditor col={`att-${field}`} value={row[field] === null ? "" : String(row[field])} onCommit={(v) => { setEditing(false); onCommit(v); }} ariaLabel={`${HEAD[field]} of ${row.dept}`} min="0" step="1" inputMode="numeric" className="cell-inline" />
    </td>
  );
}
