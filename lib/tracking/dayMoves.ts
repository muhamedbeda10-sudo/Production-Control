// What moved on an order between two recorded days, off the stored facts (ADR 0145): the units its stages gained, for the
// bars under the side panel's days. Pure.
import type { DayStage } from "./panelSays";

/** The units each day added over all the stages, a component through all of its own aside. The first day has none to
 *  compare with, so it is null; a correction that takes units back adds nothing. */
export function movedByDay(days: readonly string[], rows: readonly DayStage[]): (number | null)[] {
  const key = (r: DayStage) => `${r.component}|${r.stage}`, of = (day: string) => new Map(rows.filter((r) => r.day === day && r.stage).map((r) => [key(r), r.done]));
  return days.map((day, i) => {
    if (!i) return null;
    const was = of(days[i - 1]);
    return [...of(day)].reduce((n, [k, done]) => n + Math.max(0, done - (was.get(k) ?? done)), 0);
  });
}
