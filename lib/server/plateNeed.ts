import "server-only";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { plateNeedOf, type IssueRow, type PlateNeed } from "@/lib/domain/plateNeed";
import { planner } from "./plannerApi";
import { getRecordingSlot } from "./recordingSlot";

// The plate the accepted cutting plans still need (#528), from the planner's own day issue tables of those plans.

export interface PlanPlate extends PlateNeed {
  plans: { id: number; name: string; firstDay: string; lastDay: string; active: boolean }[];
  /** The plan days summed (ISO), from today on. */
  days: string[];
}

/** The plate of the days from today on: of Machine plan `planId`, else of every plan on the machines (a plan a newer one
 *  replaced is no longer active, so their days never overlap). By material, thickness and size. A string when there is
 *  no such plan or no day left. */
export async function planPlateNeed(planId?: number | null, signal?: AbortSignal): Promise<PlanPlate | string> {
  const today = toISODate((await getRecordingSlot()).date);
  const plans = await prisma.cutPlan.findMany({
    where: planId ? { id: planId } : { active: true, lastDay: { gte: new Date(`${today}T00:00:00Z`) } },
    orderBy: { firstDay: "asc" },
  });
  if (plans.length === 0) return planId ? `No Machine plan ${planId}.` : "No cutting plan on the machines has days from today on (Machine plan).";
  // each plan's day sheets by their names, as its lines keep them ("13-Dec Sun" -> its day)
  const labels = await prisma.cutPlanLine.findMany({ where: { cutPlanId: { in: plans.map((p) => p.id) } }, distinct: ["cutPlanId", "dayLabel"], select: { cutPlanId: true, dayLabel: true, day: true } });
  const reads = await Promise.all(plans.map((p) => planner<{ issue: Record<string, IssueRow[]> }>(`/api/plan?path=${encodeURIComponent(p.plannerPath)}`, { timeoutMs: 120_000, signal })));
  const issue: Record<string, IssueRow[]> = {};
  plans.forEach((p, i) => {
    for (const l of labels.filter((x) => x.cutPlanId === p.id)) {
      const iso = toISODate(l.day);
      if (iso >= today && reads[i].issue?.[l.dayLabel]) (issue[iso] ??= []).push(...reads[i].issue[l.dayLabel]);
    }
  });
  const days = Object.keys(issue).sort();
  if (days.length === 0) return `${plans.map((p) => p.name).join(", ")}: no plan day from ${today} on.`;
  return {
    plans: plans.map((p) => ({ id: p.id, name: p.name, firstDay: toISODate(p.firstDay), lastDay: toISODate(p.lastDay), active: p.active })),
    days,
    ...plateNeedOf(issue),
  };
}
