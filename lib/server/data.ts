import "server-only";
import { prisma } from "@/lib/db";
import { currentPlanNo, type PlanWindow } from "@/lib/domain/findPlan";
import { factoryToday } from "@/lib/domain/dates";
import { DEFAULTS } from "@/lib/domain/constants";
import { DEFAULT_OFF_DAYS, DEFAULT_SHIFT_HOURS, type ShiftHours } from "@/lib/domain/shifts";
import { cache } from "react";

// request-cached: the first caller in a request pays for the query, every later one shares the rows
const loadPlans = cache(async () => prisma.plan.findMany({ orderBy: { planNo: "asc" } }));
const loadSettingsRow = cache(async () => prisma.settings.findUnique({ where: { id: 1 } }));

export async function getSettings() {
  const s = await loadSettingsRow();
  return {
    leadCut: s?.leadCut ?? DEFAULTS.leadCut,
    leadWeld: s?.leadWeld ?? DEFAULTS.leadWeld,
    capacityPerItem: s?.capacityPerItem ?? DEFAULTS.capacityPerItem,
    dailyTarget: s?.dailyTarget ?? DEFAULTS.dailyTarget,
    shiftShortH: s?.shiftShortH ?? DEFAULT_SHIFT_HOURS.short,
    shiftLongH: s?.shiftLongH ?? DEFAULT_SHIFT_HOURS.long,
    overtimeH: s?.overtimeH ?? DEFAULT_SHIFT_HOURS.overtime,
    nightOvertimeH: s?.nightOvertimeH ?? DEFAULT_SHIFT_HOURS.nightOvertime!,
    offDays: s?.offDays ?? DEFAULT_OFF_DAYS,
    aiRing: s?.aiRing ?? null,
    aiRingLook: s?.aiRingLook ?? null,
    aiHeadTools: s?.aiHeadTools ?? null,
  };
}

/** What a shift and the "+OT" button are worth — every man-hour the app
 *  counts is measured with these. */
export async function getShiftHours(): Promise<ShiftHours> {
  const s = await getSettings();
  return { short: s.shiftShortH, long: s.shiftLongH, overtime: s.overtimeH, nightOvertime: s.nightOvertimeH, offDays: s.offDays };
}

export async function getPlanWindows(): Promise<PlanWindow[]> {
  const plans = await loadPlans();
  return plans.map((p) => ({ planNo: p.planNo, startDate: p.startDate }));
}

/** The weekly plan of the week today falls in — what a screen or a tool
 *  reads when no plan is picked (lib/domain/findPlan.ts currentPlanNo). */
export async function getCurrentPlanNo(): Promise<number | null> {
  return currentPlanNo(await getPlanWindows(), factoryToday());
}

export async function getPlanNos(): Promise<number[]> {
  // planNo 0 is the synthetic "setup balances" bucket — never a pickable plan
  const plans = await prisma.plan.findMany({
    where: { planNo: { gt: 0 } },
    orderBy: { planNo: "desc" },
    select: { planNo: true },
  });
  return plans.map((p) => p.planNo);
}

