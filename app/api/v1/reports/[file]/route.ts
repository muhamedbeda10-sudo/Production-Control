import { apiCall, apiRefusal } from "@/lib/server/apiTokens";
import { forbiddenText, userCan } from "@/lib/server/access";
import { isReportFile, reportFileResponse, fileResponse } from "@/lib/server/reportFiles";
import { baseOf, exportReport } from "@/lib/server/reports/export";

// GET /api/v1/reports/<name>.xlsx — a report's Excel file for the token's account: a report on Reports by its slug
// (ADR 0107, #802: its filters as the address takes them, e.g. ?day= or ?from=&to=, &shift=, &line=; logged as the
// screen's export), or the old production report file `daily` (#604; ?day=, its month) until #802's second part. The
// token is this route's gate (apiCall); the account must read reports (report.read).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  return apiCall(request, async (user) => {
    const name = (await params).file.replace(/\.xlsx$/i, ""), url = new URL(request.url);
    if (isReportFile(name)) {
      const day = url.searchParams.get("day");
      if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return apiRefusal(400, "invalid", "`day` is YYYY-MM-DD.");
      return reportFileResponse(user, name, day);
    }
    if (!userCan(user, "report.read")) return apiRefusal(403, "forbidden", forbiddenText("report.read"));
    const got = await exportReport(user, name, Object.fromEntries(url.searchParams), baseOf(request));
    if (!got.ok) return apiRefusal(got.status === 409 ? 409 : 404, got.status === 409 ? "invalid" : "not-found", got.error);
    return fileResponse(got);
  });
}
