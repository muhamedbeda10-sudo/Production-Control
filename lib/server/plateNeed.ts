import "server-only";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { planDayISO } from "@/lib/domain/cutPlan";
import { plateNeedOf, type IssueRow, type PlateNeed } from "@/lib/domain/plateNeed";
import { planWindowStart } from "./cutPlan";
import { planner } from "./plannerApi";
import { getRecordingSlot } from "./recordingSlot";

// The plate the accepted cutting plans still need (#528), from the planner's own day issue tables of those plans.

export interface PlanPlate extends PlateNeed {
  plans: { id: number; name: string; firstDay: string; lastDay: string; active: boolean }[];
  /** The plan days summed (ISO), from today on. */
  days: string[];
}

/** The plate of the days from today on: of Machine plan `planId`, else of the plans cut on them (each plan until the
 *  day before the window of the plan that replaced it, as the papers count, lib/server/cutPlan.ts). By material,
 *  thickness and size. A string when there is no such plan or no day left. */
export async function planPlateNeed(planId?: number | null, signal?: AbortSignal): Promise<PlanPlate | string> {
  const today = toISODate((await getRecordingSlot()).date), from = new Date(`${today}T00:00:00Z`);
  const plans = await prisma.cutPlan.findMany({
    where: planId ? { id: planId } : { lastDay: { gte: from }, OR: [{ active: true }, { replacedBy: { firstDay: { gt: from } } }] },
    include: { replacedBy: { select: { firstDay: true, importedAt: true } } },
    orderBy: { firstDay: "asc" },
  });
  if (plans.length === 0) return planId ? `No Machine plan ${planId}.` : "No cutting plan on the machines has days from today on (Machine plan).";
  const reads = await Promise.all(plans.map((p) => planner<{ issue?: Record<string, IssueRow[]> }>(`/api/plan?path=${encodeURIComponent(p.plannerPath)}`, { timeoutMs: 120_000, signal })));
  const issue: Record<string, IssueRow[]> = {};
  plans.forEach((p, i) => {
    const until = p.replacedBy && !planId ? toISODate(planWindowStart(p.replacedBy)) : null;
    for (const [label, rows] of Object.entries(reads[i].issue ?? {})) {
      const iso = planDayISO(label, p.firstDay);
      if (iso && iso >= today && (!until || iso < until)) (issue[iso] ??= []).push(...rows);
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
