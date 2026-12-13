import { requireCan, deniedResponse } from "@/lib/server/access";
import { reportFileResponse } from "@/lib/server/reportFiles";
import { withServerTiming } from "@/lib/server/timing";

// The Management report as an Excel file (spec #511): Summary + one sheet per line, the same rows as the screen.
// The same file through the API: GET /api/v1/reports/management.xlsx (lib/server/reportFiles.ts, #604).

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = withServerTiming(async (req: Request) => {
  const who = await requireCan("report.read");
  if (!who.ok) return deniedResponse(who);
  return reportFileResponse(who.user, "management", new URL(req.url).searchParams.get("day"));
});
