import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { NOT_SIGNED_IN } from "@/lib/domain/result";
import { canSeePath } from "@/lib/domain/tabs";
import { reportWorkbook } from "@/lib/server/tracking";
import { XLSX_TYPE } from "@/lib/excel/workbook";
import { timed, withServerTiming } from "@/lib/server/timing";

// The production report as an Excel file, the same file the planning sheet made (Beda 09-12 13:07): every recorded day
// of the newest day's month x every shift, with the sheet's day / shift / month pickers (lib/tracking/excelReport.ts).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = withServerTiming(async (req: Request) => {
  const user = await getCurrentUser();
  if (!user) return new Response(NOT_SIGNED_IN, { status: 401 });
  if (!canSeePath(hiddenTabsOf(user), "/report")) return new Response("The production report is not among your tabs.", { status: 403 });
  try {
    const file = await timed("report", () => reportWorkbook(new URL(req.url).searchParams.get("day")));
    if (!file) return new Response("No production data yet.", { status: 404 });
    return new Response(file.bytes as Uint8Array<ArrayBuffer>, { // JSZip hands back a plain ArrayBuffer-backed array
      headers: {
        "content-type": XLSX_TYPE,
        "content-disposition": `attachment; filename="${file.name}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("report Excel file failed", e);
    return new Response("The report file could not be made (see the server log).", { status: 500 });
  }
});
