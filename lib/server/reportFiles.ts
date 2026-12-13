import "server-only";
import type { User } from "@prisma/client";
import { forbiddenText, userCan } from "@/lib/server/access";
import { reportWorkbook } from "@/lib/server/tracking";
import { managementWorkbook } from "@/lib/server/managementReport";
import { XLSX_TYPE } from "@/lib/excel/workbook";
import { timed } from "@/lib/server/timing";

// The report's Excel files, one way for the screens and the API (#604, ADR 0076): the production report (the sheet's
// own file, lib/tracking/excelReport.ts) and the Management report (#511), each gated by report.read, built by its one
// builder. The screens' downloads and `GET /api/v1/reports/<kind>.xlsx` give the same bytes.

export const REPORT_FILES = ["daily", "management"] as const;
export type ReportFile = (typeof REPORT_FILES)[number];
export const isReportFile = (v: unknown): v is ReportFile => typeof v === "string" && (REPORT_FILES as readonly string[]).includes(v);

const BUILD: Record<ReportFile, (day: string | null) => Promise<{ name: string; bytes: Uint8Array } | null>> = {
  daily: reportWorkbook,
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
