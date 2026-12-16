import { requireCan, deniedResponse } from "@/lib/server/access";
import { reportFileSheet } from "@/lib/server/reports/preview";

// One sheet of a previewed report file as text (#953), for the preview page's table.

export const dynamic = "force-dynamic";
const HEADERS = { "cache-control": "private, no-store" };

export async function GET(_req: Request, { params }: { params: Promise<{ file: string; n: string }> }) {
  const who = await requireCan("report.read");
  if (!who.ok) return deniedResponse(who);
  const { file, n } = await params;
  const sheet = /^\d{1,2}$/.test(n) ? await reportFileSheet(file, Number(n)) : null;
  return sheet ? Response.json(sheet, { headers: HEADERS }) : Response.json({ error: "This sheet is not there: make the preview again." }, { status: 404, headers: HEADERS });
}
