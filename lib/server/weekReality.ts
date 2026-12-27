import "server-only";
import { factoryDayISO, serialOf } from "@/lib/domain/dates";
import { mtrLines, mtrOutOf, weeklyPlanLines } from "@/lib/tracking/engine";
import type { WeekReality } from "@/lib/domain/weekReality";
import { delayOf, sheetModels, weekReality } from "@/lib/tracking/weekReality";
import { paceOn } from "./componentFlow";
import { oncePerInputs } from "./perInputs";
import { weekPlan } from "./planViews";
import { paperDay, recordedDays } from "./tracking";

/** The weekly sheet in work on `day` beside what the plant does (ADR 0144): each line's likely day out and what fits by the
 *  week's end. Null for any other week (one a newer sheet has followed, one ahead that has not begun) and when no
 *  day is recorded. The transformers' alone: the other lines' plans carry no week. */
export const weekRealityOf = oncePerInputs(async (day: string): Promise<WeekReality | null> => {
  const papers = await paperDay(day), newest = (await recordedDays())?.[0], shown = serialOf(day), today = serialOf(factoryDayISO(new Date()));
  // from the newest day with papers on (the page opens on it) the days are counted off today, an older day off itself
  const at = shown !== null && today !== null && newest !== undefined && shown >= newest ? Math.max(shown, today) : shown, [feed, flow] = await Promise.all([weekPlan(null, day), paceOn("TR", papers)]);
  if (!feed || !flow || at === null) return null;
  const weekly = weeklyPlanLines(flow.inp.weekly), out = mtrOutOf(mtrLines(flow.inp.mtr), flow.inp.settings.mtrItems, sheetModels(weekly));
  return weekReality(feed.plan, { day: at, papersTo: flow.rd, isOff: flow.isOff, delay: delayOf(weekly, out, at), pace: flow.pace });
});
