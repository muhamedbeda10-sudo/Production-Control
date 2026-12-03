import { prisma } from "@/lib/db";
import { planningKeyOk } from "@/lib/server/planningKey";
import { toISODate } from "@/lib/domain/dates";
import { weeklyPlanFeed } from "@/lib/domain/planningFeed";

// The week's plan as the planner reads it (lib/domain/planningFeed.ts): the
// WEEK-nn workbook imported here once — Import plans — is the planner's
// demand and due dates, so the planner keeps no upload of its own. The
// transformers' weekly plan; ?week=N names one, else the newest. Behind the
// planner's key (lib/server/planningKey.ts).

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!planningKeyOk(request.headers.get("x-planning-key"))) return Response.json({ error: "Not allowed." }, { status: 401 });
  const asked = Number(new URL(request.url).searchParams.get("week"));
  const plan = Number.isInteger(asked) && asked > 0
    ? await prisma.plan.findUnique({ where: { planNo: asked } })
    : await prisma.plan.findFirst({ where: { orders: { some: {} } }, orderBy: { startDate: "desc" } });
  if (!plan) return Response.json({ error: asked ? `No weekly plan ${asked} is imported.` : "No weekly plan is imported yet." }, { status: 404 });
  const [orders, schedules] = await Promise.all([
    prisma.planOrder.findMany({ where: { planNo: plan.planNo } }),
    prisma.planSchedule.findMany({ where: { planNo: plan.planNo } }),
  ]);
  const masters = await prisma.masterOrder.findMany({ where: { mo: { in: [...new Set(orders.map((o) => o.mo))] } }, select: { mo: true, kva: true, rating: true, planQty: true, line: true } });
  const lv = new Set(masters.filter((m) => m.line === "LV").map((m) => m.mo));
  const feed = weeklyPlanFeed(
    { planNo: plan.planNo, startISO: toISODate(plan.startDate) },
    orders.filter((o) => !lv.has(o.mo)),
    schedules.filter((s) => !lv.has(s.mo)).map((s) => ({ mo: s.mo, item: s.item, ovenISO: toISODate(s.ovenDate), qty: s.qty })),
    new Map(masters.map((m) => [m.mo, m])),
  );
  return Response.json(feed, { headers: { "Cache-Control": "no-store" } });
}
