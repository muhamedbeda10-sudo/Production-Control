import { requireCan, deniedResponse } from "@/lib/server/access";
import { managementWorkbook } from "@/lib/server/managementReport";
import { XLSX_TYPE } from "@/lib/excel/workbook";
import { timed, withServerTiming } from "@/lib/server/timing";

// The Management report as an Excel file (spec #511): Summary + one sheet per line, the same rows as the screen.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = withServerTiming(async (req: Request) => {
  const who = await requireCan("report.read");
  if (!who.ok) return deniedResponse(who);
  try {
    const file = await timed("management", () => managementWorkbook(new URL(req.url).searchParams.get("day")));
    if (!file) return new Response("No production data yet.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    return new Response(file.bytes, {
      headers: { "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "private, no-store" },
    });
  } catch (e) {
    console.error("management report file failed", e);
    return new Response("The report file could not be made (see the server log).", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
});
