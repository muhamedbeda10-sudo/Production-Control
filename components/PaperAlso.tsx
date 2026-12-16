"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, History, PackagePlus, Users, Wrench } from "lucide-react";
import { PickFoot, useRowPick } from "@/components/RowPick";
import { TableFrame } from "@/components/DataTable";
import type { MenuEntry } from "@/components/ContextMenu";
import { formatQty } from "@/lib/domain/format";
import type { AttEntry, LogEntry, PaperStop } from "@/lib/tracking/recordingLog";
import { stopDurationLabel } from "@/lib/domain/downtime";

// What the paper open beside the Log recorded besides its production rows (Beda 16-12, #952): its attendance rows
// (counted on Log › Attendance, edited there), its machine stops (#969, edited on Log › Machine stops) and its extra work. Worked as the Log's rows: a click picks, a double
// click opens the attendance to edit it, the right click's menu.

const attHref = (a: AttEntry, recording: number) => `/shifts?${new URLSearchParams({ day: a.day, rec: a.shift.toLowerCase(), paper: String(recording) })}`;

const stopsHref = (s: PaperStop) => `/shifts?${new URLSearchParams({ day: s.day, view: "downtime" })}`;

export function PaperAlso({ recording, att, extra, stops: allStops, onExtra, onHistory }: {
  recording: number; att: readonly AttEntry[]; extra: readonly LogEntry[]; stops: readonly PaperStop[]; onExtra: () => void;
  onHistory: (h: { id: number; title: string }) => void;
}) {
  const router = useRouter();
  const rows = att.filter((a) => a.recording === recording && !a.voided);
  const xtra = extra.filter((e) => e.recording === recording && !e.voided);
  const pick = useRowPick(rows, {
    onEdit: (a) => router.push(attHref(a, recording)),
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? `${one.dept} · ${one.shift}` : `${rs.length} attendance rows picked` }];
      if (one) {
        entries.push({ key: "edit", label: "Edit on Attendance…", icon: Users, hint: "Or double-click the row", onSelect: () => router.push(attHref(one, recording)) });
        entries.push({ key: "history", label: "History", icon: History, onSelect: () => onHistory({ id: one.id, title: `${one.day} ${one.shift} · ${one.dept} · attendance` }) });
      }
      return entries;
    },
  });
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
  if (!rows.length && !xtra.length && !stops.length) return null;
  const sum = (rs: readonly AttEntry[], f: (a: AttEntry) => number | null) => rs.reduce((t, a) => t + (f(a) ?? 0), 0);
  return (
    <section className="card p-0 overflow-hidden" aria-label="Also on this paper">
      {rows.length > 0 && (
        <TableFrame enlarge={false}>
        <table className="erp-table grid-lines w-full border-collapse log-table">
          <caption className="text-left px-3 py-1.5 text-sm font-semibold bg-surface-2"><Users size={14} className="inline -mt-0.5 me-1" aria-hidden />Attendance on this paper</caption>
          <thead><tr><th scope="col">Shift</th><th scope="col">Department</th><th scope="col">Present</th><th scope="col">Absent</th><th scope="col">Overtime</th><th scope="col">Note</th></tr></thead>
          <tbody>
            {rows.map((a) => {
              const rp = pick.rowProps(a);
              return (
                <tr key={a.id} {...rp} className={[rp.className, a.review?.length && "row-review"].filter(Boolean).join(" ") || undefined} title="Double-click to edit it on Attendance">
                  <td>{a.shift}</td>
                  <td>{a.dept}</td>
                  <td className="tabnum font-bold">{a.present ?? "—"}</td>
                  <td className="tabnum">{a.absent ?? "—"}</td>
                  <td className="tabnum">{a.overtime ?? "—"}</td>
                  <td className="log-wrap text-muted">{a.note || "—"}</td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 1 && (
            <PickFoot shown={rows.length} picked={pick.picked.length}>{(which) => {
              const rs = which === "total" ? rows : pick.picked;
              return <><td colSpan={2}>{which === "total" ? "Total" : "Picked"}</td><td className="tabnum">{sum(rs, (a) => a.present)}</td><td className="tabnum">{sum(rs, (a) => a.absent)}</td><td className="tabnum">{sum(rs, (a) => a.overtime)}</td><td /></>;
            }}</PickFoot>
          )}
        </table>
        </TableFrame>
      )}
      {stops.length > 0 && (
        <TableFrame enlarge={false}>
        <table className="erp-table grid-lines w-full border-collapse log-table">
          <caption className="text-left px-3 py-1.5 text-sm font-semibold bg-surface-2"><Wrench size={14} className="inline -mt-0.5 me-1" aria-hidden />Machine stops on this paper</caption>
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
      {xtra.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm !m-0 border-t">
          <PackagePlus size={14} aria-hidden /><b>Extra work on this paper:</b>
          {xtra.map((e) => <span key={e.id}>{e.part} {formatQty(e.qty)}</span>).reduce<ReactNode[]>((out, el, i) => (i ? [...out, " · ", el] : [el]), [])}
          <button type="button" className="link inline-flex items-center gap-1" onClick={onExtra}>Show them<ExternalLink size={12} aria-hidden /></button>
        </p>
      )}
      {pick.menu}
      {stopPick.menu}
    </section>
  );
}
