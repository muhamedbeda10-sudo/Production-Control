import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { getDailyReport } from "@/lib/server/dailyReport";
import { workbookBytes, XLSX_TYPE } from "@/lib/excel/workbook";
import { PCT_HEADS, headOf, reportSheets } from "@/lib/domain/dailyReport";
import { canSeePath } from "@/lib/domain/tabs";
import { factoryDayISO, pastDayOr } from "@/lib/domain/dates";

// The daily production report as an Excel file (spec #130): Summary, Transformers, LV.

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (!canSeePath(hiddenTabsOf(user), "/dashboards/daily")) return new Response("No access to the daily report.", { status: 403 });
  const day = pastDayOr(new URL(req.url).searchParams.get("day"), factoryDayISO(new Date()));
  const report = await getDailyReport(day);
  const file = await workbookBytes(reportSheets(report, day).map(({ name, rows, kind }) => ({
    name,
    rows,
    style: {
      title: `Daily production report — ${name}`, subtitle: `Steel Fabrication · ${day}`, banded: true,
      ...(kind === "orders" && {
        formats: PCT_HEADS.map((column) => ({ column, format: "percentNumber" as const })), freezeColumns: 3,
        highlight: [
          { column: headOf("status"), when: "eq" as const, text: "Delayed", color: "red" as const, row: true },
          { column: headOf("status"), when: "eq" as const, text: "Completed", color: "green" as const },
        ],
      }),
    },
  })));
  if (!file.ok) return new Response(file.error, { status: 500 });
  return new Response(file.data, {
    headers: { "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="daily-production-report-${day}.xlsx"`, "cache-control": "no-store" },
  });
}
