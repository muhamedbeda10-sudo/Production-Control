import "server-only";
import { addDaysISO, monthTitle, shiftMonthISO } from "@/lib/domain/dateSlicer";
import { serialOf } from "@/lib/domain/dates";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { PACE, type DecidePlan } from "@/lib/tracking/decideFirst";
import type { TrackOutput } from "@/lib/tracking/engine";
import { doneByLine } from "@/lib/tracking/engineJobs";
import { workingDays } from "@/lib/tracking/kpis";
import { boardOfRun } from "./orderBoard";
import { doneOnRecordedDay, recordedDays, type TrackerRun } from "./tracking";

// The month's plan of each line and its pace (R016): what Today and Orders name a plan that will not finish by.
// One read for both.

/** A line's plan of a month, with the units it planned. */
export interface LinePlan extends DecidePlan { planned: number }
export type LinePaces = Partial<Record<ProductLine, DecidePlan["pace"]>>;

/** What each line finished over its last recorded days up to the day: its units done then, less those done before them. */
export async function paceOf(day: string, now: Promise<TrackOutput | null>): Promise<LinePaces> {
  const days = ((await recordedDays()) ?? []).filter((x) => x <= serialOf(day)!), before = days[PACE], [was, out] = await Promise.all([before === undefined ? null : doneOnRecordedDay(before), now]), done = out && doneByLine(out);
  return was && done ? Object.fromEntries(PRODUCT_LINES.map((l) => [l, { made: Math.max(0, (done[l] ?? 0) - (was[l] ?? 0)), days: PACE }])) : {};
}

/** The first and the last day of the day's month. */
export const monthOf = (day: string) => { const from = `${day.slice(0, 7)}-01`; return { from, to: addDaysISO(shiftMonthISO(from, 1), -1) }; };

/** Each line's plan of the day's month: the units planned, those left on its open orders and the working days after it. */
export function linePlans(run: TrackerRun, lines: readonly ProductLine[], day: string, pace: LinePaces, offDays: string): LinePlan[] {
  const month = monthTitle(day), { to } = monthOf(day), workDays = day < to ? workingDays(addDaysISO(day, 1), to, offDays, serialOf) : 0;
  return lines.map((line) => {
    const mine = (closed: boolean) => boardOfRun(run, line, day, closed).board.rows.filter((r) => r.required > 0 && r.months[0] === month);
    return { line, month, planned: mine(true).reduce((n, r) => n + r.required, 0), left: mine(false).filter((r) => r.held !== "closed").reduce((n, r) => n + r.left, 0), workDays, pace: pace[line] ?? null };
  });
}
