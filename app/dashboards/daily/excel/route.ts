import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { getDailyReport } from "@/lib/server/dailyReport";
import { workbookBytes, XLSX_TYPE } from "@/lib/excel/workbook";
import { reportSheets } from "@/lib/domain/dailyReport";
import { canSeePath } from "@/lib/domain/tabs";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";

// The daily production report as an Excel file (spec #130): Summary, Transformers, LV.

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (!canSeePath(hiddenTabsOf(user), "/dashboards/daily")) return new Response("No access to the daily report.", { status: 403 });
  const today = factoryDayISO(new Date());
  const asked = new URL(req.url).searchParams.get("day");
  const day = asked && parseISODate(asked) && asked <= today ? asked : today;
  const report = await getDailyReport(day);
  const pctCols = ["Achievement %", "Shortage %"].map((column) => ({ column, format: "percentNumber" as const }));
  const file = await workbookBytes(reportSheets(report, day).map((s) => ({
    ...s,
    style: {
      title: `Daily production report — ${s.name}`, subtitle: `Steel Fabrication · ${day}`, banded: true,
      ...(s.name === "Summary" ? {} : {
        formats: pctCols, freezeColumns: 3,
        highlight: [{ column: "Status", when: "eq" as const, text: "Delayed", color: "red" as const, row: true }],
      }),
    },
  })));
  if (!file.ok) return new Response(file.error, { status: 500 });
  return new Response(file.data, {
    headers: { "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="daily-production-report-${day}.xlsx"`, "cache-control": "no-store" },
  });
}
