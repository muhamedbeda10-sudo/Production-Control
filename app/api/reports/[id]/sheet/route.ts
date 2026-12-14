import { requireCan, deniedResponse } from "@/lib/server/access";
import { reportCopySheet } from "@/lib/server/reportCopies";
import { withServerTiming } from "@/lib/server/timing";

// A page of one sheet of the account's own report copy (#784, ADR 0102), read off the copy's bytes: what the preview
// draws is the file that will be exported. Another account's copy, or an expired one, answers 404 / 410 alike.

export const dynamic = "force-dynamic";

export const GET = withServerTiming(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const who = await requireCan("report.read");
  if (!who.ok) return deniedResponse(who);
  const { id } = await params, url = new URL(req.url);
  const from = Math.max(0, Math.floor(Number(url.searchParams.get("from") ?? 0)) || 0);
  const grid = await reportCopySheet(who.user, id, url.searchParams.get("name") ?? "", from);
  const headers = { "cache-control": "private, no-store" };
  if (grid === null) return Response.json({ error: "This report copy is not yours or it expired: refresh the preview." }, { status: 410, headers });
  if (grid === "no-sheet") return Response.json({ error: "The file has no such sheet." }, { status: 404, headers });
  return Response.json(grid, { headers });
});
