// One KPI module (#628 phase 3, ADR 0089): the factory's standard production KPIs per line over a period (the week and
// the month to the report day), read by the Management report's screen and its Excel file alike. It adds no figure of
// its own: units made = the engine's done to date at the period's last recorded day less at the day before it (as the
// week's summary); the target = the line's management target a day (ADR 0088) × the period's working days; plan
// attainment, Delayed and at risk are the engine's; man-hours are the engine's attendance rows by the department's area
// (Factory settings); stops are Shifts' machine stops. Quality is not recorded in the app. Pure: lib/server/kpis.ts reads.
import type { FirstSheet, FirstSheetFormat } from "./xlsxFirstSheet";
import type { LineDelivery } from "./deliveryKpis";
import { addDaysISO, weekStartISO } from "@/lib/domain/dateSlicer";
import { manHours } from "@/lib/domain/attendanceFigures";
import { formatQty } from "@/lib/domain/format";
import { LINE_LABEL, PRODUCT_LINES, isShopLine, type ProductLine, type ShopLine } from "@/lib/domain/lines";
import { attendanceRecords, isOff, type Cell, type TrackSettings } from "./engine";
import { cellKey, cellNum } from "./cells";
import type { MgmtReport, MgmtSheet } from "./managementReport";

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

/** A line's target a day from the plan lines' management targets: TR = TX, LV = USS + PSS, MB = MB; null = none set. */
export function lineTarget(line: ProductLine, targets: TrackSettings["targets"]): number | null {
  const of = (l: string) => { const t = targets.find((x) => x.line.toUpperCase() === l)?.target; return typeof t === "number" ? t : null; };
  const parts = (line === "TR" ? ["TX"] : line === "LV" ? ["USS", "PSS"] : ["MB"]).map(of).filter((t): t is number => t !== null);
  return parts.length ? parts.reduce((s, t) => s + t, 0) : null;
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
  targets: TrackSettings["targets"]; manHours: Record<ShopLine, number>; stops: KpiPeriod["stops"];
}): KpiPeriod {
  const doneBefore = new Map(a.before?.lines.map((l) => [l.summary.line, l.summary.done]) ?? []);
  const lines = PRODUCT_LINES.map((line): KpiLine => {
    const s = a.end.lines.find((l) => l.summary.line === line)?.summary;
    const before = doneBefore.get(line), perDay = lineTarget(line, a.targets);
    const made = s && before !== undefined ? s.done - before : null, target = perDay === null ? null : perDay * a.workingDays;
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
    { kpi: "Target", how: `The line's management target a day × ${days} (Factory settings › Line targets)`, format: "integer", values: by((l) => l.target) },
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
    { kpi: "Quality (scrap / rework)", how: "Not recorded in the app yet", format: "integer", values: { TR: "not tracked", LV: "not tracked", MB: "not tracked" } },
  ];
}

/** The period's machine stops in words (factory-wide: a machine serves more than one line). */
export function stopsText(p: KpiPeriod): string {
  const s = p.stops;
  if (!(s.hours > 0)) return "No unplanned machine stop recorded in the period.";
  return `${s.hours} machine-hours lost to unplanned stops${s.topCause ? `; most by ${s.topCause}` : ""}${s.topMachine ? `, most on ${s.topMachine}` : ""}.`;
}

/** A period's name: "Week 12-12 → 14-12" / "Month 01-12 → 14-12" (ISO days, as exports keep them). */
export const periodName = (p: KpiPeriod): string => `${p.kind === "week" ? "Week" : "Month"} ${p.from} → ${p.to}`;

const KPI_COLS = ["Period", "Line", "Units made", "Target", "Output vs target", "Plan attainment", "Done to date", "Planned", "Delayed MOs", "Plan MOs", "At risk", "On-time delivery", "Overdue units", "Kits ready", "WIP orders", "Oldest WIP (days)", "Man-hours", "Units per 100 man-hours", "Quality"] as const;

/** The management Excel file's KPIs sheet: a row per period and line (so each column keeps one number format), then
 *  the period's machine stops; the same KpiPeriod the screen shows. */
export function kpiSheet(periods: readonly KpiPeriod[], sub: string): MgmtSheet {
  const rows: MgmtSheet["rows"] = [];
  for (const p of periods) {
    for (const l of p.lines) {
      rows.push(l.none ? { Period: periodName(p), Line: l.name, "Units made": "not planned" } : {
        Period: periodName(p), Line: l.name, "Units made": l.made, Target: l.target, "Output vs target": l.outputVsTarget, "Plan attainment": l.attainment,
        "Done to date": l.done, Planned: l.planned, "Delayed MOs": l.delayed, "Plan MOs": l.mos, "At risk": l.atRisk, "On-time delivery": onTimeCell(l.delivery), "Overdue units": l.delivery?.overdue ?? null, "Kits ready": l.delivery?.kits ?? null,
        "WIP orders": l.wip?.open ?? null, "Oldest WIP (days)": l.wip?.oldestDays ?? null, "Man-hours": manHoursOf(p, l.line), "Units per 100 man-hours": l.line === "TR" ? p.shops[0].unitsPer100Mh : null, Quality: "not tracked",
      });
    }
    rows.push({ Period: periodName(p), Line: "Machine stops", "Units made": stopsText(p) });
  }
  const ints = ["Units made", "Target", "Done to date", "Planned", "Delayed MOs", "Plan MOs", "At risk", "Overdue units", "WIP orders", "Oldest WIP (days)", "Man-hours"];
  return {
    name: "KPIs",
    rows: rows.map((r) => Object.fromEntries(KPI_COLS.map((c) => [c, r[c] ?? null]))),
    style: {
      title: "Production KPIs — week and month to date", subtitle: sub,
      formats: [...ints.map((column) => ({ column, format: "integer" as const })), { column: "Output vs target", format: "percent" }, { column: "Plan attainment", format: "percent" }, { column: "On-time delivery", format: "percent" }, { column: "Kits ready", format: "percent" }, { column: "Units per 100 man-hours", format: "decimal1" }],
      highlight: [], freezeColumns: 2,
    },
    centered: true,
  };
}

/** The same KPIs sheet as a plain table put first in the production report file (Beda 14-12: the Dashboard's Excel is
 *  the file management gets; lib/tracking/xlsxFirstSheet.ts). */
export function kpiFirstSheet(periods: readonly KpiPeriod[], sub: string): FirstSheet {
  const m = kpiSheet(periods, sub);
  return {
    name: m.name, title: m.style.title ?? m.name, subtitle: sub, columns: KPI_COLS,
    rows: m.rows.map((r) => KPI_COLS.map((c) => r[c] ?? null)),
    formats: Object.fromEntries((m.style.formats ?? []).map((f) => [f.column, f.format as FirstSheetFormat])),
    freezeColumns: m.style.freezeColumns,
  };
}
