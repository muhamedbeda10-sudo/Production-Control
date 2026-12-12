import "server-only";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { downtimeByCause, stopsByMachine } from "@/lib/domain/downtime";
import { round1 } from "@/lib/domain/shifts";
import { managementReport } from "@/lib/tracking/managementReport";
import { weekSummaryOf, type WeekSummary } from "@/lib/tracking/weekSummary";
import { stopHoursIn } from "./downtime";
import { engineWeekly, reportFor } from "./tracking";

// The week's summary's server side (#530): the Management report of the week's last recorded day and of the day before
// the week (the engine's whole-day runs, the screens' own cache), TR's weekly sheet of the week and the week's machine
// stops, handed to lib/tracking/weekSummary.ts. Read by the assistant (get_week_summary) and sent on Saturday mornings
// (lib/server/watchAlerts.ts).

/** The summary of the factory week `from`..`to` (ISO; `to` at most today). Null when no inputs are loaded. `stops`
 *  false leaves the machine stops out (the person does not see Shifts). */
export async function weekSummary(from: string, to: string, now: Date, o: { stops?: boolean } = {}): Promise<WeekSummary | null> {
  const any = await reportFor(null, "full");
  if (!any) return null;
  const lo = serialOf(from), hi = serialOf(to);
  // the recorded days are newest first: the last one in the week, and the last one before it
  const endDay = any.days.find((d) => hi !== null && d <= hi && lo !== null && d >= lo) ?? null;
  const beforeDay = any.days.find((d) => lo !== null && d < lo) ?? null;
  // no paper in the week: the figures stand on the day before it (nothing made); none before it either: no figures
  const standOn = endDay ?? beforeDay;
  const [end, before, sheet, stops] = await Promise.all([
    standOn === null ? null : reportFor(isoOf(standOn), "full"),
    beforeDay === null ? null : reportFor(isoOf(beforeDay), "full"),
    engineWeekly(null, to).catch((e) => { console.error("week summary: the weekly view failed", e); return null; }),
    o.stops === false ? null : stopHoursIn(from, to, now),
  ]);
  const unplanned = stops && downtimeByCause(stops);
  return weekSummaryOf({
    from, to, asOf: endDay === null ? null : isoOf(endDay), countedFrom: beforeDay === null ? null : isoOf(beforeDay),
    end: end ? managementReport(end.out) : { lines: [] }, before: before ? managementReport(before.out) : null,
    // the sheet whose days the week holds (a week with no sheet of its own reads none)
    sheet: sheet?.planNo != null && sheet.days.some((d) => d.iso >= from && d.iso <= to) ? { planNo: sheet.planNo, req: sheet.req, covered: sheet.covered } : null,
    stops: stops && unplanned ? {
      hours: round1(unplanned.unplannedH),
      causes: unplanned.causes.filter((c) => !c.planned).map(({ code, label, hours, stops: n }) => ({ code, label, hours: round1(hours), stops: n })),
      machines: stopsByMachine(stops.map((r) => ({ machine: r.machine, dept: r.dept, hours: r.hours, reasonCode: r.reasonCode }))).map((m) => ({ ...m, hours: round1(m.hours) })),
    } : null,
  });
}
