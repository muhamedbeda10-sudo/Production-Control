import "server-only";
import type { User } from "@prisma/client";
import { forbiddenText, userCan } from "@/lib/server/access";
import { extraWorkOf, reportWorkbook } from "@/lib/server/tracking";
import { XLSX_TYPE } from "@/lib/excel/workbook";
import { timed } from "@/lib/server/timing";
import { withSheet } from "@/lib/tracking/xlsxFirstSheet";
import { extraWorkSheet } from "@/lib/tracking/extraWork";
import { formatDayShort } from "@/lib/domain/format";

// The old production report file (the sheet's own file, lib/tracking/excelReport.ts) through the API only (#604, ADR
// 0076): `GET /api/v1/reports/daily.xlsx`, gated by report.read. Reports' own production report replaces it (#802, ADR
// 0107); this one goes once Beda approves the new one. A report on Reports leaves through lib/server/reports/export.ts.

export const REPORT_FILES = ["daily"] as const;
export type ReportFile = (typeof REPORT_FILES)[number];
export const isReportFile = (v: unknown): v is ReportFile => typeof v === "string" && (REPORT_FILES as readonly string[]).includes(v);

/** A report's file: its name and bytes. */
export interface ReportFileMade { name: string; bytes: Uint8Array }

/** The production report file of the month of `day` (none: the newest recorded day) with the extra work of the days it
 *  holds last (ADR 0090); that failing leaves the file without it. */
async function dailyFile(day: string | null): Promise<ReportFileMade | null> {
  const file = await reportWorkbook(day);
  if (!file) return null;
  const from = `${file.day.slice(0, 7)}-01`;
  const bytes = await extraWorkOf(from, file.day).then((rows) => withSheet(file.bytes, extraWorkSheet(rows, `${formatDayShort(from)} to ${formatDayShort(file.day)} · TR, LV, MB`), "last"))
    .catch((e) => { console.error("report file: the extra work failed", e); return file.bytes; });
  return { name: file.name, bytes };
}

const text = (body: string, status: number) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** The file as a download. */
export const fileResponse = (file: ReportFileMade) => new Response(file.bytes as Uint8Array<ArrayBuffer>, { // JSZip hands back a plain ArrayBuffer-backed array
  headers: { "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "private, no-store" },
});

/** The report's file for this account as of `day` (none: the newest recorded day), or why not (the API's door). */
export async function reportFileResponse(user: User, kind: ReportFile, day: string | null): Promise<Response> {
  if (!userCan(user, "report.read")) return text(forbiddenText("report.read"), 403);
  try {
    const file = await timed(kind, () => dailyFile(day));
    if (!file) return text("No production data yet.", 404);
    return fileResponse(file);
  } catch (e) {
    console.error(`${kind} report file failed`, e);
    return text("The report file could not be made (see the server log).", 500);
  }
}
