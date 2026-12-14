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

// The report's Excel files, one way for the screens and the API (#604, ADR 0076): the production report (the sheet's
// own file, lib/tracking/excelReport.ts) and the Management report (#511), each gated by report.read, built by its one
// builder. The screens' downloads and `GET /api/v1/reports/<kind>.xlsx` give the same bytes.

export const REPORT_FILES = ["daily", "management"] as const;
export type ReportFile = (typeof REPORT_FILES)[number];
export const isReportFile = (v: unknown): v is ReportFile => typeof v === "string" && (REPORT_FILES as readonly string[]).includes(v);

/** The production report file (the Dashboard's Excel, the one management gets; Beda 14-12) with the KPIs of its report
 *  day first: the same KpiPeriods as the Management report (ADR 0089). KPIs that cannot be read leave the file as it was. */
async function dailyWithKpis(day: string | null): Promise<{ name: string; bytes: Uint8Array } | null> {
  const file = await reportWorkbook(day);
  if (!file) return null;
  // the month's extra work to the report day (ADR 0090), the last sheet; it failing leaves the file without it
  const from = `${file.day.slice(0, 7)}-01`;
  const bytes = await extraWorkOf(from, file.day).then((rows) => withSheet(file.bytes, extraWorkSheet(rows, `${formatDayShort(from)} to ${formatDayShort(file.day)} · TR, LV, MB`), "last"))
    .catch((e) => { console.error("report file: the extra work failed", e); return file.bytes; });
  const kpis = await kpisOf(file.day).catch((e) => { console.error("report file: the KPIs failed", e); return null; });
  if (!kpis) return { name: file.name, bytes };
  return { name: file.name, bytes: await withFirstSheet(bytes, kpiFirstSheet(kpis, `Week and month to ${formatDayShort(file.day)} · TR, LV, MB`)) };
}

const BUILD: Record<ReportFile, (day: string | null) => Promise<{ name: string; bytes: Uint8Array } | null>> = {
  daily: dailyWithKpis,
  management: managementWorkbook,
};

const text = (body: string, status: number) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** The report's file for this account as of `day` (none: the newest recorded day), or why not. */
export async function reportFileResponse(user: User, kind: ReportFile, day: string | null): Promise<Response> {
  if (!userCan(user, "report.read")) return text(forbiddenText("report.read"), 403);
  try {
    const file = await timed(kind, () => BUILD[kind](day));
    if (!file) return text("No production data yet.", 404);
    return new Response(file.bytes as Uint8Array<ArrayBuffer>, { // JSZip hands back a plain ArrayBuffer-backed array
      headers: { "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "private, no-store" },
    });
  } catch (e) {
    console.error(`${kind} report file failed`, e);
    return text("The report file could not be made (see the server log).", 500);
  }
}
