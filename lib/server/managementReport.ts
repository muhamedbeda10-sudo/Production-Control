import "server-only";
import { APP_ROW0 } from "@/lib/tracking/intake";
import { delayNoteCells, delayNoteSubject, type DelayNote } from "@/lib/tracking/delayNotes";
import { managementReport, managementSheets, type MgmtReport } from "@/lib/tracking/managementReport";
import { kpiSheet } from "@/lib/tracking/kpis";
import { isoOf } from "@/lib/domain/dates";
import { screenLineOf } from "@/lib/domain/lines";
import { formatDateTime } from "@/lib/domain/format";
import { workbookBytes } from "@/lib/excel/workbook";
import { inputsChanged, reportFor, trackingWrite } from "@/lib/server/tracking";
import { audited } from "@/lib/server/audited";
import { kpisOf } from "@/lib/server/kpis";
import type { ReportFileMade } from "@/lib/domain/reportCopy";

// The Management report (spec #511): the report day's whole-day run read as management asks for it
// (lib/tracking/managementReport.ts), its Excel file, and a delayed MO's note written as the engine's MO Follow-up row
// under the tracking lock (lib/tracking/delayNotes.ts). A note is a new row each time: never changed, never deleted.

export interface MgmtView {
  /** The report day (YYYY-MM-DD) and the recorded days, newest first. */
  day: string;
  days: string[];
  /** When the data last changed. */
  importedAt: Date;
  report: MgmtReport;
  /** The run's consistency checks that failed: a report copy of it is blocked (ADR 0102). */
  failedChecks: { name: string; what: string }[];
}

/** The report of a recorded day (else the newest), or null when no inputs are loaded. */
export async function managementReportOf(day?: string | null): Promise<MgmtView | null> {
  const rep = await reportFor(day, "full");
  if (!rep?.out.result || rep.rd === null) return null;
  return {
    day: isoOf(rep.rd), days: rep.days.map(isoOf), importedAt: rep.importedAt, report: managementReport(rep.out),
    failedChecks: rep.out.result.checks.filter((c) => !c.ok).map(({ name, what }) => ({ name, what })),
  };
}

/** The report as an Excel file: Summary, the KPIs (left out, and named, when they cannot be read) and one sheet per line.
 *  Null when there is nothing to report. */
export async function managementWorkbook(day?: string | null): Promise<ReportFileMade | null> {
  const v = await managementReportOf(day);
  if (!v) return null;
  const [summary, ...lines] = managementSheets(v.report, v.day, formatDateTime(v.importedAt));
  const kpis = await kpisOf(v.day).catch((e: unknown) => { console.error("management file: the KPIs failed", e); return null; });
  const made = await workbookBytes([summary, ...(kpis ? [kpiSheet(kpis, summary.style.subtitle ?? "")] : []), ...lines]);
  if (!made.ok) throw new Error(made.error);
  return {
    name: `ATC_Management_Report_${v.day}.xlsx`, bytes: made.data, day: v.day, dataAt: v.importedAt.getTime(),
    failedChecks: v.failedChecks, sheetsFailed: kpis ? [] : [{ name: "KPIs", essential: false }], partial: null,
  };
}

export type DelayNoteSave = { saved: true } | { error: string };

/** Keeps a delayed MO's note (its fields checked by delayNoteSchema): checked against the report day's run (the MO is Delayed that day) and written only when
 *  the inputs did not move between that check and the lock (checked again once if they did). The caller checks the
 *  person's right. */
export async function saveDelayNote(n: DelayNote, by: { id: number | null; name: string | null }): Promise<DelayNoteSave> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const rep = await reportFor(n.day, "full");
    if (!rep?.out.result) return { error: "The tracking data is not loaded yet — try again in a minute." };
    if (rep.rd === null || isoOf(rep.rd) !== n.day) return { error: "That day has no recorded production: pick a recorded day." };
    const o = rep.out.result.orders.find((x) => x.moKey === n.moKey);
    if (!o) return { error: "This MO is not in the plans any more: refresh the page." };
    if (o.status !== "Delayed") return { error: `Only a delayed MO takes a delay note: this one is ${o.status || "not planned"} on that day.` };
    const at = rep.importedAt.getTime();
    const res = await trackingWrite(async (tx, { prev, now }): Promise<DelayNoteSave | "moved"> => {
      if (prev === null) return { error: "The tracking data is not loaded yet — try again in a minute." };
      if (prev !== at) return "moved";
      // every origin: a new row's rowNo comes after every stored one
      const last = await tx.trackRow.aggregate({ where: { tab: "mof", rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
      const cells = delayNoteCells(n);
      const row = await tx.trackRow.create({ data: { tab: "mof", rowNo: (last._max.rowNo ?? APP_ROW0 - 1) + 1, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: "typed on the Management report" } });
      await audited(tx, { entity: "TrackRow", id: row.id, action: "insert", subject: delayNoteSubject(cells), after: { cells }, line: screenLineOf(o.lineLabel) }, by);
      await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: 1 } } });
      return { saved: true };
    });
    if (res === "moved") continue;
    if ("saved" in res) inputsChanged();
    return res;
  }
  return { error: "Papers were being recorded while you saved: save again." };
}
