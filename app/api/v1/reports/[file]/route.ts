import { apiCall, apiRefusal } from "@/lib/server/apiTokens";
import { isReportFile, reportFileResponse, REPORT_FILES } from "@/lib/server/reportFiles";

// GET /api/v1/reports/<kind>.xlsx[?day=YYYY-MM-DD] — the report's Excel file for the token's account (#604, ADR 0076):
// daily (the production report, the sheet's own file) or management; the same bytes as the screens' downloads. The
// token is this route's gate (apiCall); the account must read the report (report.read, in reportFileResponse).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  return apiCall(request, async (user) => {
    const kind = (await params).file.replace(/\.xlsx$/i, "");
    if (!isReportFile(kind)) return apiRefusal(404, "not-found", `No such report: one of ${REPORT_FILES.map((k) => `${k}.xlsx`).join(", ")}.`);
    const day = new URL(request.url).searchParams.get("day");
    if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return apiRefusal(400, "invalid", "`day` is YYYY-MM-DD.");
    return reportFileResponse(user, kind, day);
  });
}
