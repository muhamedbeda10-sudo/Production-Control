import { planningKeyOk } from "@/lib/server/planningKey";
import { planUnitsDone } from "@/lib/server/cutPlan";

// What an accepted plan's own lines made complete, per order's item, as the
// planner reads it whenever it builds: its backlog is planned less this
// (spec #124: the floor's records reach Planning live, no Send). Behind the
// planner's key (lib/server/planningKey.ts).

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!planningKeyOk(request.headers.get("x-planning-key"))) return Response.json({ error: "Not allowed." }, { status: 401 });
  const path = new URL(request.url).searchParams.get("path")?.trim();
  if (!path) return Response.json({ error: "Give the plan's path." }, { status: 400 });
  return Response.json(await planUnitsDone(path), { headers: { "Cache-Control": "no-store" } });
}
