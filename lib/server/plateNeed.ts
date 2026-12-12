import "server-only";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { plateNeedOf, type IssueRow, type PlateNeed } from "@/lib/domain/plateNeed";
import { planner } from "./plannerApi";

// The plate the accepted cutting plan needs (#528), from the planner's own day issue tables of that plan.

export interface PlanPlate extends PlateNeed {
  plan: { id: number; name: string; firstDay: string; lastDay: string; active: boolean };
}

/** Machine plan `planId`, else the newest plan on the machines (the coming days'): its plate by material, thickness and
 *  size. A string when there is no such plan. */
export async function planPlateNeed(planId?: number | null, signal?: AbortSignal): Promise<PlanPlate | string> {
  const p = planId
    ? await prisma.cutPlan.findUnique({ where: { id: planId } })
    : await prisma.cutPlan.findFirst({ where: { active: true }, orderBy: { firstDay: "desc" } });
  if (!p) return planId ? `No Machine plan ${planId}.` : "No cutting plan is on the machines yet (Machine plan).";
  const read = await planner<{ issue: Record<string, IssueRow[]> }>(`/api/plan?path=${encodeURIComponent(p.plannerPath)}`, { timeoutMs: 120_000, signal });
  return { plan: { id: p.id, name: p.name, firstDay: toISODate(p.firstDay), lastDay: toISODate(p.lastDay), active: p.active }, ...plateNeedOf(read.issue ?? {}) };
}
