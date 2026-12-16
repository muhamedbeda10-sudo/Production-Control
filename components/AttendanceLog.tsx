"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Ban, FileImage, History, Pencil, Plus, Undo2, Users } from "lucide-react";
import { attendanceHours } from "@/lib/domain/attendanceFigures";
import { TableFrame } from "@/components/DataTable";
import { Button } from "@/components/primitives";
import { useSavedFilter } from "@/components/FilterControls";
import { usePaperPanel } from "@/components/PaperPanel";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import type { Change } from "@/components/logChange";
import { ATT_FIGURES, type AttEntry } from "@/lib/tracking/recordingLog";

// The attendance rows as the Log keeps them (ADR 0120, #977): one row per paper's attendance row (the department's shift
// is the sum of its papers' rows), worked as Log › Recorded: a click picks the row and opens its paper, a double click
// edits its figures in place, the right click's menu (edit, void, put back, History), the Total and picked sums. Log ›
// Attendance lists the day's; the paper's block on Recorded lists the paper's own.

const AttFixModal = dynamic(() => import("@/components/AttFixModal").then((m) => m.AttFixModal), { ssr: false });
const ChangeModal = dynamic(() => import("@/components/LogChangeModal").then((m) => m.ChangeModal), { ssr: false });
const HistoryModal = dynamic(() => import("@/components/HistoryModal").then((m) => m.HistoryModal), { ssr: false });

const HEAD: Record<(typeof ATT_FIGURES)[number], string> = { present: "Present", absent: "Absent", vacation: "Vacation", rental: "Rental", overtime: "Overtime", leadman: "Leadman" };
const whatOf = (a: AttEntry) => `${a.day} ${a.shift} · ${a.dept} · attendance`;

export function AttendanceLog({ rows: all, hrs, canFix, caption, empty, search = false, addTo }: {
  rows: readonly AttEntry[]; hrs: { short: number; overtime: number }; canFix: boolean;
  /** A caption above the heads (the paper's block); none on Log › Attendance, where the page says it. */
  caption?: string; empty?: string;
  /** Log › Attendance: the Log's one search over every column, and the Paper column (#1003) */
  search?: boolean;
  /** A row added to the paper open beside (Beda 16-12: what the reader missed): the page's day and its departments */
  addTo?: { day: string; depts: readonly string[] };
}) {
  const router = useRouter();
  const [q] = useSavedFilter("log.q");
  const needle = search ? q.trim().toLowerCase() : "";
  const rows = needle ? all.filter((a) => [a.shift, a.dept, a.note, ...ATT_FIGURES.map((k) => String(a[k] ?? ""))].some((x) => x.toLowerCase().includes(needle))) : all;
  const { shown, open } = usePaperPanel();
  const [fixing, setFixing] = useState<AttEntry | null>(null);
  const [adding, setAdding] = useState(false);
  const [change, setChange] = useState<Change | null>(null);
  const [historyOf, setHistoryOf] = useState<AttEntry | null>(null);
  const hours = (a: AttEntry) => attendanceHours({ present: a.present ?? 0, overtime: a.overtime ?? 0 }, hrs.short, hrs.overtime).hours;
  const edit = (a: AttEntry) => { if (canFix && !a.voided) setFixing(a); };
  const pick = useRowPick(rows, {
    onOpen: (a) => { if (a.recording !== null && a.recording !== shown) open(a.recording, 0); },
    onEdit: edit,
    onVoid: canFix ? (rs) => { const live = rs.filter((a) => !a.voided); if (live.length) setChange({ kind: "void", ids: live.map((a) => a.id), what: live.length === 1 ? whatOf(live[0]) : `${live.length} attendance rows` }); } : undefined,
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null, live = rs.filter((a) => !a.voided), gone = rs.filter((a) => a.voided);
      const entries: MenuEntry[] = [{ heading: one ? `${one.dept} · ${one.shift}` : `${rs.length} attendance rows picked` }];
      if (one?.recording != null) entries.push({ key: "paper", label: "Show its paper", icon: FileImage, onSelect: () => open(one.recording!, 0) });
      if (canFix && one && !one.voided) entries.push({ key: "edit", label: "Edit…", icon: Pencil, hint: "Or double-click the row (E)", onSelect: () => edit(one) });
      if (canFix && live.length) entries.push({ key: "void", label: live.length === 1 ? "Void…" : `Void ${live.length} rows…`, icon: Ban, danger: true, hint: "Delete", onSelect: () => setChange({ kind: "void", ids: live.map((a) => a.id), what: live.length === 1 ? whatOf(live[0]) : `${live.length} attendance rows` }) });
      if (canFix && gone.length) entries.push({ key: "restore", label: gone.length === 1 ? "Put back" : `Put back ${gone.length} rows`, icon: Undo2, onSelect: () => setChange({ kind: "restore", ids: gone.map((a) => a.id), what: gone.length === 1 ? whatOf(gone[0]) : `${gone.length} attendance rows` }) });
      if (one) entries.push({ key: "history", label: "History", icon: History, onSelect: () => setHistoryOf(one) });
      return entries;
    },
  });
  const counted = (rs: readonly AttEntry[]) => rs.filter((a) => !a.voided);
  const sum = (rs: readonly AttEntry[], f: (a: AttEntry) => number | null) => counted(rs).reduce((t, a) => t + (f(a) ?? 0), 0);
  const done = () => router.refresh();
  return (
    <>
      <TableFrame enlarge={false}>
        <table className="erp-table grid-lines w-full border-collapse log-table">
          {caption && <caption className="log-block-head"><Users size={14} className="inline -mt-0.5 me-1" aria-hidden />{caption}</caption>}
          <thead>
            <tr>
              <th scope="col">Shift</th><th scope="col">Department</th>
              {ATT_FIGURES.map((k) => <th key={k} scope="col" className="text-right">{HEAD[k]}</th>)}
              <th scope="col" className="text-right" title={`Present × ${hrs.short} h + overtime × ${hrs.overtime} h`}>Man-hours</th>
              <th scope="col">Note</th>
              {search && <th scope="col" className="text-center" title="The paper the row was read from: a click opens it">Paper</th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={search ? 11 : 10} className="text-center text-muted py-4">{empty ?? "No attendance recorded."}</td></tr>}
            {rows.map((a) => {
              const rp = pick.rowProps(a);
              const cls = [rp.className, a.review?.length && "row-review", a.voided && "log-voided", shown !== null && a.recording === shown && "paper-shown"].filter(Boolean).join(" ") || undefined;
              return (
                <tr key={a.id} {...rp} className={cls} title={a.voided ? `Voided${a.voided.by ? ` by ${a.voided.by}` : ""}${a.voided.reason ? `: ${a.voided.reason}` : ""}` : canFix ? "Double-click to edit" : undefined}>
                  <td>{a.shift}</td>
                  <td>{a.dept}</td>
                  {ATT_FIGURES.map((k) => <td key={k} className={`tabnum text-right${k === "present" ? " font-bold" : ""}`}>{a[k] ?? "—"}</td>)}
                  <td className="tabnum text-right">{Math.round(hours(a) * 10) / 10}</td>
                  <td className="log-wrap text-muted">{a.note || "—"}</td>
                  {search && <td className="text-center">{a.recording !== null
                    ? <button type="button" className="icon-btn" onClick={(ev) => { ev.stopPropagation(); open(a.recording!, 0); }} title="Open its paper" aria-label="Open its paper"><FileImage size={15} aria-hidden /></button>
                    : <span className="text-muted" title="Typed on Shifts or from the planning sheet: no paper">—</span>}</td>}
                </tr>
              );
            })}
          </tbody>
          {addTo && shown !== null && (
            <tbody>
              <tr className="row-typed-new" data-own-click=""><td colSpan={search ? 11 : 10}>
                <Button size="sm" variant="ghost" icon={Plus} onClick={() => setAdding(true)} title="An attendance row the reader missed, kept as this paper's own">Add attendance to this paper</Button>
              </td></tr>
            </tbody>
          )}
          {rows.length > 1 && (
            <PickFoot shown={rows.length} picked={pick.picked.length}>{(which) => {
              const rs = which === "total" ? rows : pick.picked;
              return (
                <>
                  <td colSpan={2}>{which === "total" ? "Total" : "Picked"} · {counted(rs).length}</td>
                  {ATT_FIGURES.map((k) => <td key={k} className="tabnum text-right">{sum(rs, (a) => a[k])}</td>)}
                  <td className="tabnum text-right">{Math.round(sum(rs, hours) * 10) / 10}</td>
                  <td colSpan={search ? 2 : 1} />
                </>
              );
            }}</PickFoot>
          )}
        </table>
      </TableFrame>
      {pick.menu}
      {fixing && <AttFixModal row={fixing} onClose={() => setFixing(null)} onDone={done} />}
      {adding && addTo && shown !== null && <AttFixModal add={{ recording: shown, day: addTo.day, depts: addTo.depts }} onClose={() => setAdding(false)} onDone={done} />}
      {change && <ChangeModal change={change} onClose={() => setChange(null)} onDone={done} />}
      {historyOf && <HistoryModal title={whatOf(historyOf)} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
    </>
  );
}
