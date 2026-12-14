import { requireCan, deniedResponse } from "@/lib/server/access";
import { exportReportCopy } from "@/lib/server/reportCopies";
import { fileResponse } from "@/lib/server/reportFiles";
import { withServerTiming } from "@/lib/server/timing";

// Export: the account's own report copy as the Excel file it previewed (#784, ADR 0102). The right is checked again here;
// the copy must be the account's, kept, not blocked and made from the data in force, else the refusal says why
// (`changed`: the data moved after the review, the screen offers Refresh preview). The export is logged.

export const dynamic = "force-dynamic";

export const POST = withServerTiming(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const who = await requireCan("report.read");
  if (!who.ok) return deniedResponse(who);
  const { id } = await params;
  const body = await req.json().catch(() => ({})) as { note?: unknown };
  const got = await exportReportCopy(who.user, id, typeof body.note === "string" ? body.note : "");
  if (!got.ok) return Response.json({ error: got.error, ...(got.changed && { changed: true }) }, { status: got.status, headers: { "cache-control": "private, no-store" } });
  return fileResponse(got);
});
