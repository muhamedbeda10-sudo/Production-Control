// One KPI module (#628 phase 3, ADR 0089): the factory's standard production KPIs per line over a period (the week and
// the month to the report day), read by the Management report's screen and its Excel file alike. It adds no figure of
// its own: units made = the engine's done to date at the period's last recorded day less at the day before it (as the
// week's summary); the target = the line's management target of each working day of the period, summed (ADR 0088,
// dated by ADR 0123); plan
// attainment, Delayed and at risk are the engine's; man-hours are the engine's attendance rows by the department's area
// (Factory settings); stops are Shifts' machine stops. Quality is not recorded in the app. Pure: lib/server/kpis.ts reads.
import type { LineDelivery } from "./deliveryKpis";
import { addDaysISO, weekStartISO } from "@/lib/domain/dateSlicer";
import { manHours } from "@/lib/domain/attendanceFigures";
import { formatQty } from "@/lib/domain/format";
import { LINE_LABEL, PRODUCT_LINES, isShopLine, type ProductLine, type ShopLine } from "@/lib/domain/lines";
import { attendanceRecords, isOff, type Cell, type TrackSettings } from "./engine";
import { cellKey, cellNum } from "./cells";
import type { MgmtReport } from "./managementReport";
import { targetRows } from "./plantSettings";
import { targetOn } from "@/lib/domain/rules/targets";
import { LV_PANELS } from "@/lib/domain/rules/routing";
import { serialOf as serialOfISO } from "@/lib/domain/dates";

export type KpiPeriodKind = "week" | "month";

/** A period's first day: the factory week's Saturday or the month's 1st. */
export const periodStartISO = (kind: KpiPeriodKind, dayISO: string): string => (kind === "week" ? weekStartISO(dayISO) : `${dayISO.slice(0, 7)}-01`);

/** The working days `from`..`to` (ISO), the plant's off days left out. */
export function workingDays(from: string, to: string, offDays: string, serialOf: (iso: string) => number | null): number {
  let n = 0;
  for (let d = from; d <= to; d = addDaysISO(d, 1)) {
    const s = serialOf(d);
    if (s !== null && !isOff(s, offDays)) n++;
  }
  return n;
}

/** The man-hours of the attendance rows of days `from`..`to` (serials) per area (TR, LV = the box shop, the department's
 *  area in Factory settings): present × the short shift + overtime people × the overtime hours, as Shifts counts them. */
export function areaManHours(att: readonly (readonly Cell[])[], depts: TrackSettings["depts"], hrs: { short: number; overtime: number }, from: number, to: number): Record<ShopLine, number> {
  const areaOf = new Map(depts.map((d) => [cellKey(d.dept), d.area.toUpperCase()]));
  const out: Record<ShopLine, number> = { TR: 0, LV: 0 };
  for (const r of attendanceRecords(att as Cell[][])) {
    if (typeof r.date !== "number" || r.date < from || r.date >= to + 1) continue;
    const area = areaOf.get(cellKey(r.dept));
    if (!isShopLine(area)) continue;
    out[area] += manHours({ present: cellNum(r.present) ?? 0, overtime: cellNum(r.overtime) ?? 0 }, hrs.short, hrs.overtime);
  }
  return out;
}

/** A line's target on a day from the plan lines' targets valid on it (ADR 0123): TR = TX, LV = USS + PSS, MB = MB; null =
 *  none set. */
export function lineTarget(line: ProductLine, targets: TrackSettings["targets"], day: string): number | null {
  const rows = targetRows(targets);
  const of = (l: string) => targetOn(rows, { line: l }, day);
  const parts = (line === "TR" ? ["TX"] : line === "LV" ? LV_PANELS : ["MB"]).map(of).filter((t): t is number => t !== null);
  return parts.length ? parts.reduce((s, t) => s + t, 0) : null;
}

/** A line's target over `from`..`to`: each working day's own target summed; null when no day has one. */
export function periodTarget(line: ProductLine, from: string, to: string, targets: TrackSettings["targets"], offDays: string): number | null {
  let sum: number | null = null;
  for (let d = from; d <= to; d = addDaysISO(d, 1)) {
    const s = serialOfISO(d);
    if (s === null || isOff(s, offDays)) continue;
    const t = lineTarget(line, targets, d);
    if (t !== null) sum = (sum ?? 0) + t;
  }
  return sum;
}

export interface KpiLine {
  line: ProductLine; name: string; none: boolean;
  /** Whole units finished in the period; null when no day before it is recorded to count from. */
  made: number | null;
  /** The management target × the period's working days, and made ÷ it. */
  target: number | null; outputVsTarget: number | null;
  /** The plan to date (every plan MO): the Dashboard's planned, done and weighted achievement (plan attainment). */
  planned: number; done: number; attainment: number | null;
  mos: number; delayed: number; atRisk: number;
  /** Work in progress now (#628 phase 5, stuckWork.ts wipAgingOf): open orders a paper started, the oldest one's age (days). */
  wip: { open: number; oldestDays: number | null } | null;
  /** Delivery now (brief phase 5, lib/tracking/deliveryKpis.ts): null when it could not be read. */
  delivery: KpiDelivery | null;
}
/** A line's delivery readings now: on-time by quantity this month (null with `known` false = no receipt source, LV / MB),
 *  the overdue open balance, and the kits ready for the orders due in the next 3 working days (null = none due). */
export interface KpiDelivery { onTime: number | null; known: boolean; overdue: number; kits: number | null }

/** The delivery KPIs' figures the KPI table shows (they are deliveryKpis.ts', never worked out here). */
export const kpiDeliveryOf = (l: LineDelivery): KpiDelivery => ({ onTime: l.onTime?.pct ?? null, known: l.onTime !== null, overdue: l.overdue.qty, kits: l.kits.pct });
export interface KpiShop {
  /** TR = the transformer shop, LV = the box shop (LV panels and meter boxes share one attendance). */
  shop: ShopLine; manHours: number;
  /** TR only: units made per 100 man-hours (the box shop makes panels and boxes, which do not add up). */
  unitsPer100Mh: number | null;
}
export interface KpiPeriod {
  kind: KpiPeriodKind; from: string; to: string; workingDays: number;
  /** The recorded day the figures stand on and the one before the period the units count from. */
  asOf: string | null; countedFrom: string | null;
  lines: KpiLine[]; shops: KpiShop[];
  /** The machine-hours lost to unplanned stops in the period, the cause and the machine that cost the most. */
  stops: { hours: number; topCause: string | null; topMachine: string | null };
}

const share = (part: number, whole: number | null) => (whole && whole > 0 ? part / whole : null);

/** A period's KPIs from the Management report of its last recorded day (`end`) and of the day before it (`before`). */
export function kpiPeriodOf(a: {
  kind: KpiPeriodKind; from: string; to: string; workingDays: number; asOf: string | null; countedFrom: string | null;
  end: MgmtReport; before: MgmtReport | null; atRisk: Partial<Record<ProductLine, number>>; wip?: Partial<Record<ProductLine, { open: number; oldestDays: number | null }>>;
  delivery?: Partial<Record<ProductLine, KpiDelivery>>;
  /** the targets and the off days: the period's target = the sum of each working day's own (ADR 0123) */
  targets: TrackSettings["targets"]; offDays: string; manHours: Record<ShopLine, number>; stops: KpiPeriod["stops"];
}): KpiPeriod {
  const doneBefore = new Map(a.before?.lines.map((l) => [l.summary.line, l.summary.done]) ?? []);
  const lines = PRODUCT_LINES.map((line): KpiLine => {
    const s = a.end.lines.find((l) => l.summary.line === line)?.summary;
    const before = doneBefore.get(line), target = periodTarget(line, a.from, a.to, a.targets, a.offDays);
    const made = s && before !== undefined ? s.done - before : null;
    return {
      line, name: LINE_LABEL[line], none: !s || s.none, made, target, outputVsTarget: made === null ? null : share(made, target),
      planned: s?.planned ?? 0, done: s?.done ?? 0, attainment: s?.achievement ?? null,
      mos: s?.mos ?? 0, delayed: s?.delayed ?? 0, atRisk: a.atRisk[line] ?? 0, wip: a.wip?.[line] ?? null, delivery: a.delivery?.[line] ?? null,
    };
  });
  const trMade = lines.find((l) => l.line === "TR")?.made ?? null;
  return {
    kind: a.kind, from: a.from, to: a.to, workingDays: a.workingDays, asOf: a.asOf, countedFrom: a.countedFrom, lines, stops: a.stops,
    shops: [
      { shop: "TR", manHours: a.manHours.TR, unitsPer100Mh: trMade === null || a.manHours.TR <= 0 ? null : (trMade / a.manHours.TR) * 100 },
      { shop: "LV", manHours: a.manHours.LV, unitsPer100Mh: null },
    ],
  };
}

/** On-time delivery as a cell: the share, or why there is none. */
const onTimeCell = (d: KpiDelivery | null): number | string | null => (!d ? null : !d.known ? "not available" : d.onTime);

/** A line's man-hours: its shop's; the meter boxes share the box shop's, shown once on LV. */
const manHoursOf = (p: KpiPeriod, line: ProductLine): number | string => (line === "MB" ? "with LV" : p.shops.find((s) => s.shop === line)?.manHours ?? 0);

/** The KPIs as rows (one per KPI, a column per line), the screen's table and the Excel sheet alike. `value` is a number
 *  in its `format` (percent = a share), or text. */
export interface KpiRow { kpi: string; how: string; format: "integer" | "percent" | "decimal"; values: Record<ProductLine, number | string | null> }

export function kpiRows(p: KpiPeriod): KpiRow[] {
  const by = (f: (l: KpiLine) => number | string | null) => Object.fromEntries(p.lines.map((l) => [l.line, l.none ? null : f(l)])) as KpiRow["values"];
  const shop = (s: KpiShop["shop"]) => p.shops.find((x) => x.shop === s)!;
  const days = `${p.workingDays} working day${p.workingDays === 1 ? "" : "s"}`;
  return [
    { kpi: "Units made", how: "Whole units finished in the period (done to date at its end less before it)", format: "integer", values: by((l) => l.made) },
    { kpi: "Target", how: `The line's target of each of the ${days}, summed (Factory settings › Targets: a dated target holds on its own days)`, format: "integer", values: by((l) => l.target) },
    { kpi: "Output vs target", how: "Units made ÷ target", format: "percent", values: by((l) => l.outputVsTarget) },
    { kpi: "Plan attainment", how: "Every plan MO's progress, weighted by its quantity (the Dashboard's Achievement)", format: "percent", values: by((l) => l.attainment) },
    { kpi: "Done / planned", how: "Whole units done to date of the plan's units", format: "integer", values: by((l) => `${formatQty(l.done)} / ${formatQty(l.planned)}`) },
    { kpi: "Delayed MOs", how: "Plan MOs past their due day and short (the engine's Delayed)", format: "integer", values: by((l) => `${formatQty(l.delayed)} of ${formatQty(l.mos)}`) },
    { kpi: "At risk", how: "Open MOs due within 3 working days the line's pace finishes after it", format: "integer", values: by((l) => l.atRisk) },
    { kpi: "Work in progress", how: "Open orders a paper has started, now (the oldest first: Assistant get_wip_aging)", format: "integer", values: by((l) => l.wip?.open ?? null) },
    { kpi: "Oldest WIP (days)", how: "Calendar days since the first paper of the oldest open started order, now", format: "integer", values: by((l) => l.wip?.oldestDays ?? null) },
    { kpi: "On-time delivery", how: "This month to today: quantity met by its weekly sheet's oven day ÷ quantity due (TR; LV / MB have no receipt source)", format: "percent", values: by((l) => onTimeCell(l.delivery)) },
    { kpi: "Overdue units", how: "Now: the open balance of the Delayed MOs", format: "integer", values: by((l) => l.delivery?.overdue ?? null) },
    { kpi: "Kits ready (due in 3 days)", how: "Now: kits made, not yet transferred, against the balance due in the next 3 working days", format: "percent", values: by((l) => l.delivery?.kits ?? null) },
    { kpi: "Man-hours", how: "The attendance's man-hours in the period (LV and MB share the box shop)", format: "integer", values: by((l) => manHoursOf(p, l.line)) },
    { kpi: "Units per 100 man-hours", how: "TR units made ÷ the transformer shop's man-hours × 100 (the box shop's panels and boxes do not add up)", format: "decimal", values: { TR: shop("TR").unitsPer100Mh, LV: null, MB: null } },
    { kpi: "Quality (scrap / rework)", how: "Not a figure of the app yet: scrap and rework are rows of extra work since 27-12, Today counts them", format: "integer", values: { TR: "not tracked", LV: "not tracked", MB: "not tracked" } },
  ];
}

