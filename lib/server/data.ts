import "server-only";
import { weeklyRegistryRows } from "@/lib/domain/registryView";
import { prisma } from "@/lib/db";
import { currentPlanNo, type PlanWindow } from "@/lib/domain/findPlan";
import { factoryToday, toISODate } from "@/lib/domain/dates";
import { DEFAULTS } from "@/lib/domain/constants";
import { DEFAULT_OFF_DAYS, DEFAULT_SHIFT_HOURS, type ShiftHours } from "@/lib/domain/shifts";
import { cache } from "react";
import { weeklyPlan, weeklyPlans } from "./weeklyPlans";

// request-cached: the first caller in a request pays for the query, every later one shares the row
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
  return (await weeklyPlans()).map((p) => ({ planNo: p.planNo, startDate: p.startDate }));
}

/** The weekly plan of the week today falls in — what a screen or a tool
 *  reads when no plan is picked (lib/domain/findPlan.ts currentPlanNo). */
export async function getCurrentPlanNo(): Promise<number | null> {
  return currentPlanNo(await getPlanWindows(), factoryToday());
}

export async function getPlanNos(): Promise<number[]> {
  return (await weeklyPlans()).map((p) => p.planNo).reverse();
}


/** The weekly registry of one plan: its first day and its rows with their daily promises (the engine's weekly rows). */
export async function getWeeklyRegistry(planNo: number | null) {
  const plan = planNo === null ? null : await weeklyPlan(planNo);
  if (!plan) return { startISO: null, rows: [] };
  const startISO = toISODate(plan.startDate);
  const rows = weeklyRegistryRows(plan.orders, plan.schedules.map((s) => ({ mo: s.mo, item: s.item, ovenDateISO: toISODate(s.ovenDate), qty: s.qty })), startISO);
  return { startISO, rows };
}
