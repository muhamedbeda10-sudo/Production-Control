import "server-only";
import { prisma } from "@/lib/db";
import { parseISODate, toISODate } from "@/lib/domain/dates";
import { feedInfoFromTracker, weeklyPlanFeed, type WeeklyPlanFeed } from "@/lib/domain/planningFeed";
import { bomKey, compareWeekPlans, type WeekCompare } from "@/lib/domain/weekPlanCompare";
import { machinePlanUnits, trackerCutOf } from "./cutPlan";
import { bomsInCutSet, bomsWithNoPartsMap } from "./partsMap";
import { engineTracker, engineWeekBacklog } from "./tracking";

// The TR week's plans side by side: the planning department's weekly sheet as the planner reads it (its feed) and the
// plan on the machines (#527).

/** The week's plan as the planner reads it (lib/domain/planningFeed.ts): weekly sheet `week`, else the newest imported
 *  (that starts by `startsBy`, when given). Each MO's line, kVA and rating from the engine (the Plan Tracker's rows),
 *  and the backlog the engine adds to the week (ADR 0049) carried as balance (ADR 0052). A string when no such sheet
 *  is imported. */
export async function weekPlanFeed(week?: number | null, startsBy?: Date): Promise<WeeklyPlanFeed | string> {
  const plan = week
    ? await prisma.plan.findUnique({ where: { planNo: week } })
    : await prisma.plan.findFirst({ where: { orders: { some: {} }, ...(startsBy ? { startDate: { lte: startsBy } } : {}) }, orderBy: { startDate: "desc" } });
  if (!plan) return week ? `No weekly plan ${week} is imported.` : "No weekly plan is imported yet.";
  const [orders, schedules, added, tracker] = await Promise.all([
    prisma.planOrder.findMany({ where: { planNo: plan.planNo } }),
    prisma.planSchedule.findMany({ where: { planNo: plan.planNo } }),
    engineWeekBacklog(plan.planNo),
    engineTracker(),
  ]);
  const { lv, info } = feedInfoFromTracker([...orders.map((o) => o.mo), ...schedules.map((s) => s.mo), ...added.map((a) => a.mo)], tracker);
  return weeklyPlanFeed(
    { planNo: plan.planNo, startISO: toISODate(plan.startDate) },
    orders.filter((o) => !lv.has(o.mo)),
    schedules.filter((s) => !lv.has(s.mo)).map((s) => ({ mo: s.mo, item: s.item, ovenISO: toISODate(s.ovenDate), qty: s.qty })),
    info,
    added.filter((a) => !lv.has(a.mo)).map((a) => ({ mo: a.mo, bom: a.bom, soi: a.soi, item: a.component, qty: a.qty, fromWeek: a.oldest, due: a.oldestDay })),
  );
}

export interface WeekPlansCompared extends WeekCompare {
  plan: { id: number; name: string; firstDay: string; lastDay: string; active: boolean };
  sheet: { start: string; end: string };
  /** Whether the plan's cutting days fall in the sheet's week (start .. last oven day): when not, they are two weeks. */
  sameWeek: boolean;
}

/** Weekly sheet `week` against Machine plan `planId` (else the one Machine plan opens on); with no week, the newest
 *  sheet that starts by the plan's last day (the week the plan cuts for). A string when either is missing. */
export async function compareWeekPlansNow(week?: number | null, planId?: number | null): Promise<WeekPlansCompared | string> {
  const [mp, t] = await Promise.all([machinePlanUnits(planId), engineTracker()]);
  if (!mp) return "No cutting plan is on the machines yet (Machine plan).";
  const { plan } = mp;
  if (planId && plan.id !== planId) return `No Machine plan ${planId} (the newest are listed on Machine plan).`;
  const feed = await weekPlanFeed(week, parseISODate(plan.lastDay)!);
  if (typeof feed === "string") return feed;
  const boms = [...new Set([...feed.rows, ...mp.orders].map((r) => r.model.trim()))].filter(Boolean);
  const [library, noMap] = await Promise.all([bomsInCutSet(boms), bomsWithNoPartsMap(boms)]);
  const c = compareWeekPlans(feed, mp.orders, {
    libraryBoms: new Set(library.map(bomKey)),
    noPartsMap: new Set(noMap.map(bomKey)),
    cut: t ? trackerCutOf(t.tr) : () => null,
  });
  return { ...c, plan, sheet: { start: feed.start, end: feed.end }, sameWeek: plan.firstDay <= feed.end && plan.lastDay >= feed.start };
}
