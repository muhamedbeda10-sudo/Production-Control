import { parseSimInput } from "@/lib/domain/capacity";
import { capacityReader, runSimulation, todayISO } from "@/lib/server/capacity";

// Load open orders (and what-if orders) on the plant before promising them
// (Planning → Capacity, spec #119), as JSON for the assistant and the
// planner. Body: { lines?: ["TR","LV","MB"], planWeek?, urgentOnly?, mos?: [],
// whatIf?: [{ line, code (CF…SET, TX for a whole transformer, USS, SMB, DMB,
// FP), qty, kva?, fg? }], whatIfFirst?, startISO?, days? }. Reads only: it
// changes no order, no plan and saves nothing.

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await capacityReader(request))) return Response.json({ error: "Not allowed." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The body is JSON." }, { status: 400 });
  }
  const input = parseSimInput(body, todayISO());
  if (typeof input === "string") return Response.json({ error: input }, { status: 400 });
  return Response.json(await runSimulation(input), { headers: { "Cache-Control": "no-store" } });
}
