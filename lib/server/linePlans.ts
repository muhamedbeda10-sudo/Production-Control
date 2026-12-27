import "server-only";
import { addDaysISO, monthTitle, shiftMonthISO } from "@/lib/domain/dateSlicer";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { PACE, type DecidePlan } from "@/lib/tracking/workRules";
import type { LinePlan } from "@/lib/tracking/planRoads";
import { workdayAfter } from "@/lib/tracking/componentFlow";
import { isOff, type TrackOutput } from "@/lib/tracking/engine";
import { doneByLine } from "@/lib/tracking/engineJobs";
import { workingDays } from "@/lib/tracking/kpis";
import { boardOfRun } from "./orderBoard";
import { doneOnRecordedDay, recordedDays, type TrackerRun } from "./tracking";

// The month's plan of each line and its pace (R016): what Today, Orders and Plans name a plan that will not finish by.
// One read for both.

export type LinePaces = Partial<Record<ProductLine, DecidePlan["pace"]>>;

/** What each line finished over its last recorded days up to the day: its units done then, less those done before them. */
export async function paceOf(day: string, now: Promise<TrackOutput | null>): Promise<LinePaces> {
  const days = ((await recordedDays()) ?? []).filter((x) => x <= serialOf(day)!), before = days[PACE], [was, out] = await Promise.all([before === undefined ? null : doneOnRecordedDay(before), now]), done = out && doneByLine(out);
  return was && done ? Object.fromEntries(PRODUCT_LINES.map((l) => [l, { made: Math.max(0, (done[l] ?? 0) - (was[l] ?? 0)), days: PACE }])) : {};
}

/** The first and the last day of the day's month. */
export const monthOf = (day: string) => { const from = `${day.slice(0, 7)}-01`; return { from, to: addDaysISO(shiftMonthISO(from, 1), -1) }; };

/** The working days of the day's month after it. */
export const workDaysLeft = (day: string, offDays: string) => { const { to } = monthOf(day); return day < to ? workingDays(addDaysISO(day, 1), to, offDays, serialOf) : 0; };

/** The day what is left is made at the pace, on the plant's working days (R022). */
function endsOn(day: string, left: number, pace: DecidePlan["pace"], offDays: string): string | null {
  const perDay = pace?.days ? pace.made / pace.days : 0;
  return left > 0 && perDay > 0 ? isoOf(workdayAfter(serialOf(day)!, Math.ceil(left / perDay - 1e-9), (d) => isOff(d, offDays))) : null;
}

/** Each line's plan of the day's month: the units planned, those left on its open orders and the working days after it. */
export function linePlans(run: TrackerRun, lines: readonly ProductLine[], day: string, pace: LinePaces, offDays: string): LinePlan[] {
  const month = monthTitle(day), workDays = workDaysLeft(day, offDays);
  return lines.map((line) => {
    const mine = (closed: boolean) => boardOfRun(run, line, day, closed).board.rows.filter((r) => r.required > 0 && r.months[0] === month);
    const left = mine(false).filter((r) => r.held !== "closed").reduce((n, r) => n + r.left, 0);
    return { line, month, planned: mine(true).reduce((n, r) => n + r.required, 0), left, workDays, pace: pace[line] ?? null, ends: endsOn(day, left, pace[line] ?? null, offDays) };
  });
}
