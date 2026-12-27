import "server-only";
import { endKey } from "@/lib/domain/orderEnd";
import type { WeekReality } from "@/lib/domain/weekReality";
import { mtrLines, mtrOutOf, weeklyPlanLines } from "@/lib/tracking/engine";
import { delayOf, sheetModels, weekReality } from "@/lib/tracking/weekReality";
import { componentFinishView, endOfKey, orderEndsView } from "./componentFlow";
import { oncePerInputs } from "./perInputs";
import { weekPlan } from "./planViews";
import { paperDay } from "./tracking";

/** The weekly sheet in work on `day` beside what the plant does (ADR 0144): each line's order with its one expected finish, and
 *  what of the line is finished by the week's end. Null for any other week (one a newer sheet has followed, one ahead
 *  that has not begun) and when no day is recorded. The transformers' alone: the other lines' plans carry no week. */
export const weekRealityOf = oncePerInputs(async (day: string): Promise<WeekReality | null> => {
  const [feed, flow, orders] = await Promise.all([weekPlan(null, day), paperDay(day).then(componentFinishView), orderEndsView(day)]);
  if (!feed || !flow) return null;
  const weekly = weeklyPlanLines(flow.inp.weekly), out = mtrOutOf(mtrLines(flow.inp.mtr), flow.inp.settings.mtrItems, sheetModels(weekly));
    return weekReality(feed.plan, {
    spent: flow.spent, papersTo: flow.papersTo, isOff: flow.isOff, delay: delayOf(weekly, out, flow.spent + 1),
    endOf: (mo, component) => flow.ends.get(endOfKey("TR", mo, component)), held: (mo, component) => (flow.finished.has(endOfKey("TR", mo, component)) ? "made" : flow.planned.has(endKey("TR", mo)) ? "noPart" : "noPlan"), orderEnd: (mo) => orders.get(endKey("TR", mo)),
  });
});
