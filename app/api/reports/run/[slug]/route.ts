import { requireCan, deniedResponse } from "@/lib/server/access";
import { baseOf, exportReport } from "@/lib/server/reports/export";
import { fileResponse } from "@/lib/server/reportFiles";
import { withServerTiming } from "@/lib/server/timing";

// A report's Excel file (ADR 0107, #802): every page of the report as the address filters it, one sheet a page, made
// on asking and logged in Change history. The figures link back to the app at the address the file was asked from.

export const dynamic = "force-dynamic";

export const GET = withServerTiming(async (req: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const who = await requireCan("report.read");
  if (!who.ok) return deniedResponse(who);
  const { slug } = await params;
  const got = await exportReport(who.user, slug, Object.fromEntries(new URL(req.url).searchParams), baseOf(req));
  if (!got.ok) return Response.json({ error: got.error }, { status: got.status, headers: { "cache-control": "private, no-store" } });
  return fileResponse(got);
});
