import "server-only";
import { logError } from "@/lib/server/errorLog";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { stopsPareto } from "@/lib/domain/downtime";
import { round1 } from "@/lib/domain/shifts";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { deliveryRiskOf } from "@/lib/tracking/deliveryRisk";
import { areaManHours, kpiDeliveryOf, kpiPeriodOf, periodStartISO, workingDays, type KpiPeriod, type KpiPeriodKind } from "@/lib/tracking/kpis";
import { managementReport } from "@/lib/tracking/managementReport";
import { weekDays } from "@/lib/tracking/weekSummary";
import { getShiftHours } from "./data";
import { stopHoursIn } from "./downtime";
import { engineDelivery, engineWipAging, recordedDays, reportFor } from "./tracking";
import { wipSummary } from "@/lib/tracking/stuckWork";

// The KPI module's server side (#628 phase 3, ADR 0089): the week and the month to a report day, each read off the
// engine's whole-day runs of the period's last recorded day and of the day before the period (the screens' own cache),
// with the period's attendance and machine stops, handed to lib/tracking/kpis.ts. Read by the Management report's page
// and its Excel file, so both show the same figures.

const KINDS: readonly KpiPeriodKind[] = ["week", "month"];

/** The week's and the month's KPIs to the recorded day `day` (ISO). Null when no inputs are loaded. */
export async function kpisOf(day: string, now = new Date()): Promise<KpiPeriod[] | null> {
  const [serials, hrs, wipNow, del] = await Promise.all([
    recordedDays(), getShiftHours(), engineWipAging(now).catch(() => null),
    engineDelivery(now).catch((e) => { logError("KPIs: the delivery KPIs failed", e); return null; }), // once a report: a run per oven day
  ]);
  const wip = wipNow ? Object.fromEntries(PRODUCT_LINES.map((l) => [l, wipSummary(wipNow, l)])) : undefined;
  const delivery = del ? Object.fromEntries(del.lines.map((l) => [l.line, kpiDeliveryOf(l)])) : undefined;
  if (!serials) return null;
  const days = serials.map(isoOf);
  const runs = new Map<string, ReturnType<typeof reportFor>>();
  const runOf = (d: string) => { if (!runs.has(d)) runs.set(d, reportFor(d, "full")); return runs.get(d)!; };
  return Promise.all(KINDS.map(async (kind): Promise<KpiPeriod> => {
    const from = periodStartISO(kind, day);
    const { end, before } = weekDays(days, from, day);
    // no paper in the period: its figures stand on the day before it (nothing made); none before it either: no figures
    const endDay = end ?? before;
    const [endRun, beforeRun, stops] = await Promise.all([endDay ? runOf(endDay) : null, before ? runOf(before) : null, stopHoursIn(from, day, now)]);
    const inp = endRun?.inp, out = endRun?.out;
    const risk = out ? deliveryRiskOf(out, endRun.rd) : null;
    const p = stopsPareto(stops);
    const fromS = serialOf(from)!, toS = serialOf(day)!;
    return kpiPeriodOf({
      kind, from, to: day, workingDays: workingDays(from, day, String(inp?.settings.offDays ?? hrs.offDays), serialOf),
      asOf: end, countedFrom: before,
      end: out ? managementReport(out) : { lines: [] }, before: beforeRun ? managementReport(beforeRun.out) : null,
      atRisk: Object.fromEntries(PRODUCT_LINES.map((l) => [l, risk?.byLine[l].length ?? 0])), wip, delivery,
      targets: inp?.settings.targets ?? [], offDays: String(inp?.settings.offDays ?? hrs.offDays),
      manHours: inp ? areaManHours(inp.att, inp.settings.depts, hrs, fromS, toS) : { TR: 0, LV: 0 },
      stops: { hours: round1(p.unplannedH), topCause: p.unplanned[0]?.label ?? null, topMachine: p.machines[0]?.machine ?? null },
    });
  }));
}
