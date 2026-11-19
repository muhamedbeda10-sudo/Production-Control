// FindPlanForDate — exact port of modShared.FindPlanForDate.
//
// The plan whose window covers the day is the one with the LATEST start date such
// that (start - lead) <= day. Returns null when no plan covers the day.

import { dayNumber } from "./dates";

export interface PlanWindow {
  planNo: number;
  startDate: Date;
}

export function findPlanForDate(
  plans: PlanWindow[],
  day: Date,
  lead: number
): number | null {
  const dt = dayNumber(day);
  let bestStart = -Infinity;
  let result: number | null = null;
  for (const p of plans) {
    if (!p || p.planNo === 0) continue;
    const sst = dayNumber(p.startDate);
    if (sst - lead <= dt && sst > bestStart) {
      bestStart = sst;
      result = p.planNo;
    }
  }
  return result;
}

/** The weekly plan a screen opens on when none is picked: the plan of the
 *  week today falls in — the latest one that has begun. Next week's plan,
 *  imported while this week still runs, waits for its own first day. Before
 *  any plan has begun it is the one that begins soonest; null with no plan.
 *  The setup bucket (plan 0) is never it. Not the plan a record is booked
 *  to: that one opens the lead days earlier (findPlanForDate with a lead). */
export function currentPlanNo(plans: readonly PlanWindow[], today: Date): number | null {
  const real = plans.filter((p) => p && p.planNo > 0);
  const begun = findPlanForDate(real, today, 0);
  if (begun !== null) return begun;
  let soonest: PlanWindow | null = null;
  for (const p of real) if (!soonest || p.startDate < soonest.startDate) soonest = p;
  return soonest?.planNo ?? null;
}
