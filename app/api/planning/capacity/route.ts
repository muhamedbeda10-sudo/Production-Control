import { parseKva } from "@/lib/domain/capacity";
import { capacityReader, getDailyView } from "@/lib/server/capacity";

// The capacity of a day as JSON (Planning → Capacity, spec #119) — for the
// in-app assistant and the planner: each machine group's and labour pool's
// hours, the load of the day's mix (each item's daily target, the
// transformers at ?kva= or the kVA most open orders are), utilisation, the
// bottleneck, what each item can make, and the gaps of the setup. A reader
// of the Capacity tab, or the planner's key.

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await capacityReader(request))) return Response.json({ error: "Not allowed." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const kva = parseKva(new URL(request.url).searchParams.get("kva"));
  const view = await getDailyView(null, kva);
  return Response.json(view, { headers: { "Cache-Control": "no-store" } });
}
