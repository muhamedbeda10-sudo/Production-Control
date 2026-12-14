import "server-only";
import type { User } from "@prisma/client";
import { forbiddenText, userCan } from "@/lib/server/access";
import { extraWorkOf, reportWorkbook } from "@/lib/server/tracking";
import { managementWorkbook } from "@/lib/server/managementReport";
import { XLSX_TYPE } from "@/lib/excel/workbook";
import { timed } from "@/lib/server/timing";
import { kpisOf } from "@/lib/server/kpis";
import { kpiFirstSheet } from "@/lib/tracking/kpis";
import { withFirstSheet, withSheet } from "@/lib/tracking/xlsxFirstSheet";
import { extraWorkSheet } from "@/lib/tracking/extraWork";
import { formatDayShort } from "@/lib/domain/format";
import { REPORT_KINDS, isReportKind, type ReportFileMade, type ReportKind, type ReportRange } from "@/lib/domain/reportCopy";

// The report's Excel files, one way for the screens and the API (#604, ADR 0076): the production report (the sheet's
// own file, lib/tracking/excelReport.ts) and the Management report (#511), each gated by report.read, built by its one
// builder. The screens get a file only through a report copy, previewed first (lib/server/reportCopies.ts, ADR 0102);
// `GET /api/v1/reports/<kind>.xlsx` gives the same builder's bytes to the API's programs.

export const REPORT_FILES = REPORT_KINDS;
export type ReportFile = ReportKind;
export const isReportFile = isReportKind;

/** The production report file (the Dashboard's Excel, the one management gets; Beda 14-12) with the KPIs of its report
 *  day first (the same KpiPeriods as the Management report, ADR 0089) and the extra work of the days it holds last (ADR
 *  0090). Either failing leaves the file without it, and says so. `range` "day": the report day alone (#785). */
async function dailyWithKpis(day: string | null, range: ReportRange = "month"): Promise<ReportFileMade | null> {
  const file = await reportWorkbook(day, range);
  if (!file) return null;
  const sheetsFailed: ReportFileMade["sheetsFailed"] = [];
  const from = range === "day" ? file.day : `${file.day.slice(0, 7)}-01`;
  let bytes = await extraWorkOf(from, file.day).then((rows) => withSheet(file.bytes, extraWorkSheet(rows, `${formatDayShort(from)} to ${formatDayShort(file.day)} · TR, LV, MB`), "last"))
    .catch((e) => { console.error("report file: the extra work failed", e); sheetsFailed.push({ name: "Extra work", essential: false }); return file.bytes; });
  const kpis = await kpisOf(file.day).catch((e) => { console.error("report file: the KPIs failed", e); return null; });
  if (kpis) bytes = await withFirstSheet(bytes, kpiFirstSheet(kpis, `Week and month to ${formatDayShort(file.day)} · TR, LV, MB`));
  else sheetsFailed.push({ name: "KPIs", essential: false });
  return {
    name: file.name, bytes, day: file.day, dataAt: file.dataAt, sheetsFailed,
    failedChecks: file.checkFailed ? [{ name: "Report file check", what: "A day x shift of the file, or the day chain, failed the engine's consistency check" }] : [],
    partial: file.days.in < file.days.of ? `The file holds ${file.days.in} of the month's ${file.days.of} recorded days (the time limit of one file)` : null,
    dayGaps: file.dayGaps,
  };
}

/** Each report's builder: the file as of `day` (none: the newest recorded day), or null with no data. `range` is the
 *  production report's (the Management report is one day). */
export const REPORT_BUILD: Record<ReportKind, (day: string | null, range?: ReportRange) => Promise<ReportFileMade | null>> = {
  daily: dailyWithKpis,
  management: (day) => managementWorkbook(day),
};

const text = (body: string, status: number) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** The file as a download (the API's: it reads files directly). */
export const fileResponse = (file: Pick<ReportFileMade, "name" | "bytes">) => new Response(file.bytes as Uint8Array<ArrayBuffer>, { // JSZip hands back a plain ArrayBuffer-backed array
  headers: { "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "private, no-store" },
});

/** The report's file for this account as of `day` (none: the newest recorded day), or why not (the API's door). */
export async function reportFileResponse(user: User, kind: ReportFile, day: string | null): Promise<Response> {
  if (!userCan(user, "report.read")) return text(forbiddenText("report.read"), 403);
  try {
    const file = await timed(kind, () => REPORT_BUILD[kind](day));
    if (!file) return text("No production data yet.", 404);
    return fileResponse(file);
  } catch (e) {
    console.error(`${kind} report file failed`, e);
    return text("The report file could not be made (see the server log).", 500);
  }
}
