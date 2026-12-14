import "server-only";
import { cache } from "react";
import type { Grid } from "@/lib/tracking/engine";
import { weeklyPlansOf, type WeeklyPlan } from "@/lib/tracking/weeklyRows";
import { trackingInputs } from "./tracking";

// The TR weekly plans the app imported, read back from the engine's Weekly Plan rows: their one store (ADR 0084). The
// Orders registry, the planner's feed, Trace and the plan picks read them here; nothing writes a plan anywhere else.

const made = new WeakMap<Grid, WeeklyPlan[]>();

/** Every imported weekly plan, oldest first (the inputs in force; their rows read once per inputs, the inputs once per
 *  request). */
export const weeklyPlans = cache(async (): Promise<WeeklyPlan[]> => {
  const weekly = (await trackingInputs())?.weekly;
  if (!weekly) return [];
  let plans = made.get(weekly);
  if (!plans) made.set(weekly, (plans = weeklyPlansOf(weekly)));
  return plans;
});

/** Weekly plan `planNo`, or null when it was never imported. */
export async function weeklyPlan(planNo: number): Promise<WeeklyPlan | null> {
  return (await weeklyPlans()).find((p) => p.planNo === planNo) ?? null;
}
