import "server-only";
import { factoryDayISO, isoOf } from "@/lib/domain/dates";
import { TREND_WEEKS, machineStopTrend, stopsPareto, type MachineTrend } from "@/lib/domain/downtime";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { round1 } from "@/lib/domain/shifts";
import { managementReport } from "@/lib/tracking/managementReport";
import { sheetOfWeek, weekDays, weekSummaryOf, type WeekSummary } from "@/lib/tracking/weekSummary";
import { stopHoursByWindow } from "./downtime";
import { engineWeekly, recordedDays, reportFor } from "./tracking";

// The week's summary's server side (#530): the Management report of the week's last recorded day and of the day before
// the week (the engine's whole-day runs, the screens' own cache), TR's weekly sheet of the week and the week's machine
// stops, handed to lib/tracking/weekSummary.ts. Read by the assistant (get_week_summary) and sent on Saturday mornings
// (lib/server/watchAlerts.ts); whom the stops are not for, the caller strips them from.

/** The Management report of a recorded day (ISO), null for none. */
const reportOf = async (day: string | null) => {
  const rep = day ? await reportFor(day, "full") : null;
  return rep ? managementReport(rep.out) : null;
};

/** The stops' trend (#532) as the summary gives it: figures to a tenth, and whether the week is still running. */
const trendOf = (weeks: Parameters<typeof machineStopTrend>[0], cut: boolean) => {
  const { top, growing } = machineStopTrend(weeks, cut);
  const r = (t: MachineTrend) => ({ ...t, hours: round1(t.hours), before: t.before.map(round1), usual: round1(t.usual) });
  return { top: top && r(top), growing: growing.map(r), cut };
};

/** The summary of the factory week `from`..`to` (ISO; `to` at most today). Null when no inputs are loaded. */
export async function weekSummary(from: string, to: string, now: Date): Promise<WeekSummary | null> {
  const cut = addDaysISO(from, 6) >= factoryDayISO(now); // its Friday not over yet
  // the week, then the TREND_WEEKS whole weeks before it, newest first (#532)
  const weeks = [{ from, to }, ...Array.from({ length: TREND_WEEKS }, (_, i) => ({ from: addDaysISO(from, -7 * (i + 1)), to: addDaysISO(from, -7 * i - 1) }))];
  const [days, sheet, [stops, ...earlier]] = await Promise.all([
    recordedDays(),
    engineWeekly(null, to).catch((e) => { console.error("week summary: the weekly view failed", e); return null; }),
    stopHoursByWindow(weeks, now),
  ]);
  if (!days) return null;
  const { end, before } = weekDays(days.map(isoOf), from, to);
  // no paper in the week: the figures stand on the day before it (nothing made); none before it either: no figures
  const [endReport, beforeReport] = await Promise.all([reportOf(end ?? before), reportOf(before)]);
  const p = stopsPareto(stops);
  return weekSummaryOf({
    from, to, asOf: end, countedFrom: before, end: endReport ?? { lines: [] }, before: beforeReport,
    sheet: sheetOfWeek(sheet, from, to),
    stops: {
      hours: round1(p.unplannedH), causes: p.unplanned.map((c) => ({ ...c, hours: round1(c.hours) })), machines: p.machines.map((m) => ({ ...m, hours: round1(m.hours) })),
      trend: trendOf([stops, ...earlier], cut),
    },
  });
}
