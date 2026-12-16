import { requireCan, deniedResponse } from "@/lib/server/access";
import { fileResponse } from "@/lib/server/reports/export";
import { reportFile } from "@/lib/server/reports/preview";

// A report's Excel file as it was previewed (#953): the kept bytes, not a file made again, so what is downloaded and
// sent is what was looked at. ?name= is the file's name as the export gave it.

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const who = await requireCan("report.read");
  if (!who.ok) return deniedResponse(who);
  const bytes = await reportFile((await params).file);
  if (!bytes) return Response.json({ error: "This preview's file is gone (a preview is kept a day): make the preview again." }, { status: 404, headers: { "cache-control": "private, no-store" } });
  const asked = new URL(req.url).searchParams.get("name") ?? "";
  const name = /^[\w.-]{1,120}\.xlsx$/.test(asked) ? asked : "report.xlsx";
  return fileResponse({ name, bytes: new Uint8Array(bytes) });
}
