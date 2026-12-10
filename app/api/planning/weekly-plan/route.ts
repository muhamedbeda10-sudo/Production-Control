import { prisma } from "@/lib/db";
import { planningKeyOk } from "@/lib/server/planningKey";
import { toISODate } from "@/lib/domain/dates";
import { feedInfoFromTracker, weeklyPlanFeed } from "@/lib/domain/planningFeed";
import { engineTracker } from "@/lib/server/tracking";

// The week's plan as the planner reads it (lib/domain/planningFeed.ts): the
// WEEK-nn workbook imported here once — Import plans — is the planner's
// demand and due dates, so the planner keeps no upload of its own. The
// transformers' weekly plan; ?week=N names one, else the newest. Behind the
// planner's key (lib/server/planningKey.ts). Each MO's line, kVA and rating
// come from the engine (the Plan Tracker's rows), as the screens show them.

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
  // each MO's line, kVA, rating and quantity as the Plan Tracker shows them (the engine's plan rows)
  const { lv, info } = feedInfoFromTracker([...orders.map((o) => o.mo), ...schedules.map((s) => s.mo)], await engineTracker());
  const feed = weeklyPlanFeed(
    { planNo: plan.planNo, startISO: toISODate(plan.startDate) },
    orders.filter((o) => !lv.has(o.mo)),
    schedules.filter((s) => !lv.has(s.mo)).map((s) => ({ mo: s.mo, item: s.item, ovenISO: toISODate(s.ovenDate), qty: s.qty })),
    info,
  );
  return Response.json(feed, { headers: { "Cache-Control": "no-store" } });
}
