import { planningKeyOk } from "@/lib/server/planningKey";
import { planUnitsDone } from "@/lib/server/cutPlan";

// What accepted plans' own lines made complete, per order's item, and each
// order's item across them all (ADR 0032), as the planner reads it (one call for all its open plans, by its plan ids) whenever it builds: its backlog is planned less this
// (spec #124: the cutting papers reach Planning live, no Send). Behind the
// planner's key (lib/server/planningKey.ts).

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!planningKeyOk(request.headers.get("x-planning-key"))) return Response.json({ error: "Not allowed." }, { status: 401 });
  const ids = [...new Set(new URL(request.url).searchParams.getAll("plan").map((p) => p.trim()).filter(Boolean))];
  if (ids.length === 0) return Response.json({ error: "Give the planner's plan ids (?plan=…)." }, { status: 400 });
  return Response.json(await planUnitsDone(ids), { headers: { "Cache-Control": "no-store" } });
}
