import { duplicateChecks, stageChecks } from "@/app/report/intakeActions";
import { deniedResponse, requireCan } from "@/lib/server/access";

// Read papers' live checks of the rows under review (#266, PERF-2): the flags (already recorded, a possible re-read,
// twice, the paper recorded before) and the stage warnings (a whole-day run), in one request. A route, not a server
// action: the browser cancels a check an edit made stale (AbortController), and Confirm, a server action, never
// queues behind one. The route asks the matrix first; each check also checks the right itself; null = not answered.

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const gate = await requireCan("papers.record");
  if (!gate.ok) return deniedResponse(gate);
  const body = (await req.json().catch(() => null)) as Parameters<typeof duplicateChecks>[0] | null;
  if (!body || !Array.isArray(body.log) || !Array.isArray(body.att) || !Array.isArray(body.files)) return Response.json({ error: "Not a review." }, { status: 400 });
  const [flags, stages] = await Promise.all([duplicateChecks(body), stageChecks(body.log)]);
  return Response.json({ flags, stages }, { headers: { "cache-control": "private, no-store" } });
}
