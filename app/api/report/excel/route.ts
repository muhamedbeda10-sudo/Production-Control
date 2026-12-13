import { requireCan, deniedResponse } from "@/lib/server/access";
import { reportFileResponse } from "@/lib/server/reportFiles";
import { withServerTiming } from "@/lib/server/timing";

// The production report as an Excel file, the same file the planning sheet made (Beda 09-12 13:07): every recorded day
// of the newest day's month x every shift, with the sheet's day / shift / month pickers (lib/tracking/excelReport.ts).
// The same file through the API: GET /api/v1/reports/daily.xlsx (lib/server/reportFiles.ts, #604).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = withServerTiming(async (req: Request) => {
  const who = await requireCan("report.read");
  if (!who.ok) return deniedResponse(who);
  return reportFileResponse(who.user, "daily", new URL(req.url).searchParams.get("day"));
});
