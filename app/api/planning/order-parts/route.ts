import { planningKeyOk } from "@/lib/server/planningKey";
import { engineCuttingOrders } from "@/lib/server/tracking";

// Free nesting from orders (#392, ADR 0039 addendum), as the planner reads it: the transformer plan orders still to cut
// (no ?mo), or the picked MOs (?mo=…&mo=…) with each part #'s needed / cut / left pieces at Cutting and its drawings in
// the cutting library (lib/tracking/cuttingOrders.ts; the figures are the engine's). Behind the planner's key
// (lib/server/planningKey.ts); read only.

export const dynamic = "force-dynamic";

const MAX_MOS = 200;

export async function GET(request: Request) {
  if (!planningKeyOk(request.headers.get("x-planning-key"))) return Response.json({ error: "Not allowed." }, { status: 401 });
  const mos = [...new Set(new URL(request.url).searchParams.getAll("mo").map((m) => m.trim()).filter(Boolean))];
  if (mos.length > MAX_MOS) return Response.json({ error: `At most ${MAX_MOS} MOs at once.` }, { status: 400 });
  const got = await engineCuttingOrders(mos.length ? mos : undefined);
  if (!got) return Response.json({ error: "The papers are not loaded yet: try again in a minute." }, { status: 503 });
  return Response.json(got, { headers: { "Cache-Control": "no-store" } });
}
