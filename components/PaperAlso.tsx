"use client";

import { useRouter } from "next/navigation";
import { Wrench } from "lucide-react";
import { AttendanceLog } from "@/components/AttendanceLog";
import { useRowPick } from "@/components/RowPick";
import { TableFrame } from "@/components/DataTable";
import type { MenuEntry } from "@/components/ContextMenu";
import type { AttEntry, PaperStop } from "@/lib/tracking/recordingLog";
import { stopDurationLabel } from "@/lib/domain/downtime";

// What the paper open beside the Log recorded besides its production rows (Beda 16-12, #952): its own attendance rows
// (ADR 0120: the department's shift is the sum of its papers' rows; edited here in place, #977), its machine stops (#969,
// edited on Log › Machine stops); its extra work is among the Log's rows (#1003). Worked as the Log's rows: a click picks, a double click edits, the
// right click's menu.

const stopsHref = (s: PaperStop) => `/shifts?${new URLSearchParams({ day: s.day, view: "downtime" })}`;

export function PaperAlso({ recording, att, stops: allStops, hrs, canFix }: {
  recording: number; att: readonly AttEntry[]; stops: readonly PaperStop[];
  hrs: { short: number; overtime: number }; canFix: boolean;
}) {
  const router = useRouter();
  const rows = att.filter((a) => a.recording === recording && !a.voided);
  const stops = allStops.filter((s) => s.recording === recording);
  const stopPick = useRowPick(stops, {
    onEdit: (s) => router.push(stopsHref(s)),
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? `${one.machine} · ${one.why}` : `${rs.length} stops picked` }];
      if (one) entries.push({ key: "edit", label: "Edit on Machine stops…", icon: Wrench, hint: "Or double-click the row", onSelect: () => router.push(stopsHref(one)) });
      return entries;
    },
  });
  if (!rows.length && !stops.length) return null;
  return (
    <section className="log-paper-blocks" aria-label="Also on this paper">
      {rows.length > 0 && <AttendanceLog rows={rows} hrs={hrs} canFix={canFix} caption="Attendance on this paper" />}
      {stops.length > 0 && (
        <TableFrame enlarge={false}>
        <table className="erp-table grid-lines w-full border-collapse log-table">
          <caption className="log-block-head"><Wrench size={14} className="inline -mt-0.5 me-1" aria-hidden />Machine stops on this paper</caption>
          <thead><tr><th scope="col">Machine</th><th scope="col">Time</th><th scope="col">Duration</th><th scope="col">Why</th></tr></thead>
          <tbody>
            {stops.map((s) => (
              <tr key={s.id} {...stopPick.rowProps(s)} title="Double-click to edit it on Machine stops">
                <td>{s.machine}</td>
                <td className="tabnum whitespace-nowrap">{s.start ? `${s.start} → ${s.open ? "still open" : s.end ?? "—"}` : "—"}</td>
                <td className="tabnum font-bold">{s.open ? "open" : stopDurationLabel(s.hours)}</td>
                <td className="log-wrap">{s.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableFrame>
      )}
      {stopPick.menu}
    </section>
  );
}
