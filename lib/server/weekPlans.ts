import "server-only";
import { prisma } from "@/lib/db";
import { parseISODate, toISODate } from "@/lib/domain/dates";
import { feedInfoFromTracker, weeklyPlanFeed, type WeeklyPlanFeed } from "@/lib/domain/planningFeed";
import { unitKey } from "@/lib/domain/cutPlan";
import { compareWeekPlans, type WeekCompare } from "@/lib/domain/weekPlanCompare";
import { isItem } from "@/lib/domain/constants";
import { norm } from "@/lib/tracking/partsMap";
import { getMachinePlan } from "./cutPlan";
import { bomsWithNoPartsMap } from "./partsMap";
import { engineTracker, engineWeekBacklog } from "./tracking";

// The TR week's plans side by side: the planning department's weekly sheet as the planner reads it (its feed) and the
// plan on the machines (#527).

/** The week's plan as the planner reads it (lib/domain/planningFeed.ts): weekly sheet `week`, else the newest imported.
 *  Each MO's line, kVA and rating from the engine (the Plan Tracker's rows), and the backlog the engine adds to the week
 *  (ADR 0049) carried as balance (ADR 0052). A string when no such sheet is imported. */
export async function weekPlanFeed(week?: number | null): Promise<WeeklyPlanFeed | string> {
  const plan = week
    ? await prisma.plan.findUnique({ where: { planNo: week } })
    : await prisma.plan.findFirst({ where: { orders: { some: {} } }, orderBy: { startDate: "desc" } });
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
  const [mp, t] = await Promise.all([getMachinePlan(planId), engineTracker()]);
  if (!mp.plan) return "No cutting plan is on the machines yet (Machine plan).";
  if (planId && mp.plan.id !== planId) return `No Machine plan ${planId} (the newest are listed on Machine plan).`;
  const sheetWeek = week ?? (await prisma.plan.findFirst({
    where: { orders: { some: {} }, startDate: { lte: parseISODate(mp.plan.lastDay)! } }, orderBy: { startDate: "desc" }, select: { planNo: true },
  }))?.planNo;
  const feed = await weekPlanFeed(sheetWeek);
  if (typeof feed === "string") return feed;
  const lastDay = new Map<string, string>();
  for (const l of mp.lines) { const k = unitKey(l); if ((lastDay.get(k) ?? "") < l.day) lastDay.set(k, l.day); }
  const cut = new Map<string, number>();
  const cutKey = (mo: string, it: string) => `${mo.trim().toUpperCase()}|${it}`;
  for (const r of t?.tr ?? []) {
    for (const [it, v] of Object.entries(r.items)) if (isItem(it)) cut.set(cutKey(r.mo, it), (cut.get(cutKey(r.mo, it)) ?? 0) + v.cut);
  }
  const boms = [...new Set([...feed.rows.map((r) => r.model.trim()), ...mp.orders.map((o) => o.model.trim())])].filter(Boolean);
  const [library, noMap] = await Promise.all([
    prisma.libCutPart.findMany({ where: { modelId: { in: boms, mode: "insensitive" } }, select: { modelId: true, inCutSet: true } }),
    bomsWithNoPartsMap(boms),
  ]);
  // a BoM the planner cuts: cut parts in the library's cut set (as lib/tracking/partsMap.ts libraryOfModel reads it)
  const libraryBoms = new Set(library.filter((m) => norm(m.inCutSet ?? "").startsWith("yes")).map((m) => norm(m.modelId)));
  const c = compareWeekPlans(
    feed,
    mp.orders.map((o) => ({ model: o.model, mo: o.mo, item: o.item, planned: o.planned, lastDay: lastDay.get(unitKey(o)) ?? "" })),
    { libraryBoms, noPartsMap: new Set(noMap), cut: (mo, it) => cut.get(cutKey(mo, it)) ?? null },
  );
  const { id, name, firstDay, lastDay: last, active } = mp.plan;
  return { ...c, plan: { id, name, firstDay, lastDay: last, active }, sheet: { start: feed.start, end: feed.end }, sameWeek: firstDay <= feed.end && last >= feed.start };
}
