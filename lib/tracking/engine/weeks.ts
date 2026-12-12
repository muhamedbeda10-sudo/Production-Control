// The weekly plan's weeks and the week in force (D122; the one rule, #276): read by the engine's delay (weeklyPlan.ts),
// the week backlog (weekBacklog.ts) and the Weekly view.
import { isNum } from "./values";
import { ymd } from "./dates";
import type { WeeklyPlanLine } from "./inputs/tables";

/** The weekly plan's weeks (D122; the one rule, #276): every week number, each week's first oven day, and the week in
 *  force on the report day `rd` — the newest whose Saturday start is on or before it (the newest of all, rd null) —
 *  with its start. */
export function weeksInForce(weekly: readonly Pick<WeeklyPlanLine, "week" | "day">[], rd: number | null): { weeks: number[]; first: Record<number, number>; cur: number | null; curStart: number | null } {
  const first: Record<number, number> = {}, weeks = new Set<number>();
  let cur: number | null = null, curStart: number | null = null;
  weekly.forEach(function (r) {
    const w = r.week, d = r.day; if (!isNum(w)) return;
    weeks.add(w);
    if (isNum(d) && (first[w] === undefined || d < first[w])) first[w] = d;
  });
  Object.keys(first).forEach(function (k) { // a week starts on Saturday
    const w = +k, st = first[w] - (ymd(first[w])[3] + 1) % 7;
    if ((rd === null || st <= rd) && (cur === null || st > curStart! || (st === curStart && w > cur))) { cur = w; curStart = st; }
  });
  return { weeks: [...weeks], first, cur, curStart };
}
