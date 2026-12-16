"use client";

import type { ReactNode } from "react";
import { FileImage } from "lucide-react";
import { attendanceHours } from "@/lib/domain/attendanceFigures";
import { exportCol } from "@/lib/domain/exportCol";
import { TableFrame } from "@/components/DataTable";
import { usePaperPanel } from "@/components/PaperPanel";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import type { ProductLine } from "@/lib/domain/lines";

/** A department's attendance as the engine counts it (EngineAttendance draws its state on the server). */
export interface AttRow { dept: string; total: number; present: number; absent: number; overtime: number; noPaper: boolean; recs: readonly number[]; state: ReactNode }

/** One line's departments, worked as on Log › Recorded (#952): a click picks the row and opens its paper, Ctrl / Shift
 *  pick more, the right click's menu, the foot's Total and the picked rows' sums. */
export function AttendanceRows({ line, rows, hrs }: { line: ProductLine; rows: AttRow[]; hrs: { short: number; overtime: number } }) {
  const hours = (r: AttRow) => attendanceHours({ present: r.present, overtime: r.overtime }, hrs.short, hrs.overtime).hours;
  const { shown, open } = usePaperPanel();
  const items = rows.map((r, id) => ({ ...r, id }));
  const pick = useRowPick(items, {
    onOpen: (r) => { if (r.recs.length) open(r.recs[0], 0); },
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? one.dept : `${rs.length} departments picked` }];
      for (const [i, rec] of (one?.recs ?? []).entries()) entries.push({ key: `paper${rec}`, label: one!.recs.length > 1 ? `Show paper ${i + 1}` : "Show its paper", icon: FileImage, onSelect: () => open(rec, 0) });
      return entries;
    },
  });
  const foot = (which: "total" | "picked") => {
    const rs = which === "total" ? items : pick.picked;
    const t = rs.reduce((t, r) => ({ total: t.total + r.total, present: t.present + r.present, absent: t.absent + r.absent, overtime: t.overtime + r.overtime, hours: t.hours + hours(r) }), { total: 0, present: 0, absent: 0, overtime: 0, hours: 0 });
    return (
      <>
        <td className="p-2">{which === "total" ? "Total" : `Picked · ${rs.length}`}</td>
        <td className="p-2 text-center tabnum">{t.total}</td>
        <td className="p-2 text-center tabnum">{t.present}</td>
        <td className="p-2 text-center tabnum">{t.absent}</td>
        <td className="p-2 text-center tabnum">{t.overtime}</td>
        <td className="p-2 text-center tabnum">{Math.round(t.hours * 10) / 10}</td>
        <td />
      </>
    );
  };
  return (
    <TableFrame card enlarge={false}>
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="bg-surface-2 px-3 py-2 text-left font-bold">{line === "TR" ? "Transformers" : "LV panels & meter boxes"}</caption>
        <thead className="bg-brand-fill text-xs text-white">
          <tr>
            <th className="p-2 text-left">Department</th>
            <th className="p-2 text-center">Total Man-Power</th>
            <th className="p-2 text-center" {...exportCol("present")}>Present</th>
            <th className="p-2 text-center">Absent</th>
            <th className="p-2 text-center" title={`People who stayed for overtime — each ${hrs.overtime} h (Settings)`} {...exportCol("overtime")}>Overtime</th>
            <th className="p-2 text-center" title={`Present × ${hrs.short} h + overtime × ${hrs.overtime} h`} {...exportCol("hours", { op: "sum", of: ["present", "overtime"], w: [hrs.short, hrs.overtime], round: 1 })}>Man-hours</th>
            <th className="p-2 text-left">State</th>
          </tr>
        </thead>
        <tbody>
          {items.map((r) => {
            const rp = pick.rowProps(r);
            const cls = [rp.className, "border-t align-top", r.noPaper && "bg-bad-bg/40", shown !== null && r.recs.includes(shown) && "paper-shown"].filter(Boolean).join(" ");
            return (
              <tr key={r.dept} {...rp} className={cls}>
                <td className="p-2 font-semibold">{r.dept}</td>
                <td className="p-2 text-center font-semibold tabnum">{r.total}</td>
                <td className="p-2 text-center tabnum">{r.present}</td>
                <td className="p-2 text-center tabnum">{r.absent}</td>
                <td className="p-2 text-center tabnum">{r.overtime}</td>
                <td className="p-2 text-center font-semibold tabnum">{Math.round(hours(r) * 10) / 10}</td>
                <td className="p-2 text-xs">{r.state}</td>
              </tr>
            );
          })}
        </tbody>
        <PickFoot shown={items.length} picked={pick.picked.length}>{foot}</PickFoot>
      </table>
      {pick.menu}
    </TableFrame>
  );
}
