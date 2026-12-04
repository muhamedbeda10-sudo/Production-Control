// The management's daily production report (spec #130): one row per order of
// both lines, read off what the app already records. Pure, so every figure is
// tested without a database; the page and the Excel download render its output.

import type { ProductLine } from "./lines";
import { monthInputFromLabel } from "./dates";

export type MoStatus = "Completed" | "In Progress" | "Delayed";

/** One order as the report reads it, gathered by lib/server/dailyReport.ts. */
export interface ReportOrder {
  line: ProductLine;
  mo: string;
  soi: string | null;
  /** The product (LV) or the transformer's BOM (TR). */
  product: string;
  fgCode: string | null;
  /** The order's quantity (the monthly plan's). */
  orderQty: number;
  /** Complete units at the line's last stage, up to the end of the report day. */
  made: number;
  /** …and up to the end of the day before: made − this = made on the day. */
  madeBefore: number;
  /** Planned on the report day (the weekly plan's units due that day), or null when no plan gives one. */
  plannedToday: number | null;
  /** The last day a plan puts it on (ISO), or null when no plan has it. */
  lastPlanDay: string | null;
  /** Transferred to Finished Goods (Close-out rows ticked Done). */
  fg: number;
  onHold: boolean;
}

export interface ReportRow extends ReportOrder {
  so: string | null;
  madeToday: number;
  /** Order quantity − transferred to FG, never below nothing. */
  remaining: number;
  status: MoStatus;
  /** made ÷ order quantity in %, or null with no quantity. */
  achievementPct: number | null;
  shortagePct: number | null;
}

export interface ReportSummary {
  orders: number;
  completed: number;
  inProgress: number;
  delayed: number;
  plannedToday: number;
  madeToday: number;
  /** Made on the day by the orders a plan gave units that day. */
  madePlannedToday: number;
  /** madePlannedToday ÷ plannedToday in %, or null when nothing was planned. */
  dayAchievementPct: number | null;
}

/** The sales order of a sales order item: "S00908-1" → "S00908"; several joined by "&" read each. */
export function soOf(soi: string | null): string | null {
  if (!soi) return null;
  const sos = [...new Set(soi.split("&").map((s) => s.trim().replace(/-\d+$/, "")).filter(Boolean))];
  return sos.length ? sos.join(" & ") : null;
}

const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** Completed once nothing is left to transfer; Delayed when the last day a plan
 *  gave it has passed and units are still to make; In Progress otherwise. */
export function statusOf(o: Pick<ReportOrder, "orderQty" | "made" | "fg" | "lastPlanDay" | "onHold">, dayISO: string): MoStatus {
  if (o.orderQty > 0 && o.fg >= o.orderQty) return "Completed";
  // a paused order waits on the planner, not on the floor: it is not late
  if (!o.onHold && o.lastPlanDay !== null && o.lastPlanDay < dayISO && o.made < o.orderQty) return "Delayed";
  return "In Progress";
}

export function reportRow(o: ReportOrder, dayISO: string): ReportRow {
  const achievementPct = pct(Math.min(o.made, o.orderQty), o.orderQty);
  return {
    ...o,
    so: soOf(o.soi),
    madeToday: Math.max(0, o.made - o.madeBefore),
    remaining: Math.max(0, o.orderQty - o.fg),
    status: statusOf(o, dayISO),
    achievementPct,
    shortagePct: achievementPct === null ? null : Math.round((100 - achievementPct) * 10) / 10,
  };
}

const STATUS_ORDER: Record<MoStatus, number> = { Delayed: 0, "In Progress": 1, Completed: 2 };

/** The report of a day: its rows (delayed first, then by line and MO) and the summary on top. */
export function buildDailyReport(orders: readonly ReportOrder[], dayISO: string): { rows: ReportRow[]; summary: ReportSummary } {
  const rows = orders
    .map((o) => reportRow(o, dayISO))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.line.localeCompare(b.line) || a.mo.localeCompare(b.mo));
  const count = (s: MoStatus) => rows.filter((r) => r.status === s).length;
  const plannedToday = rows.reduce((t, r) => t + (r.plannedToday ?? 0), 0);
  const madeToday = rows.reduce((t, r) => t + r.madeToday, 0);
  const madePlannedToday = rows.reduce((t, r) => t + (r.plannedToday === null ? 0 : r.madeToday), 0);
  return {
    rows,
    summary: {
      orders: rows.length,
      completed: count("Completed"),
      inProgress: count("In Progress"),
      delayed: count("Delayed"),
      plannedToday,
      madeToday,
      madePlannedToday,
      dayAchievementPct: pct(madePlannedToday, plannedToday),
    },
  };
}

/** The last day of a monthly plan's month ("December 2026" → "2026-12-31"), or null when it is no month. */
export function monthEndISO(label: string): string | null {
  const v = monthInputFromLabel(label);
  if (!v) return null;
  const [y, m] = v.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** The report as the Excel download's sheets: the summary, then one sheet per line,
 *  the same figures as the page (one builder, two renderings). */
export function reportSheets(report: { rows: readonly ReportRow[]; summary: ReportSummary }, dayISO: string): { name: string; rows: Record<string, string | number>[] }[] {
  const s = report.summary;
  const pctCell = (v: number | null) => v ?? "—";
  const line = (l: ProductLine) =>
    report.rows.filter((r) => r.line === l).map((r) => ({
      SO: r.so ?? "—", SOI: r.soi ?? "—", MO: r.mo, Product: r.product, "FG number": r.fgCode ?? "—",
      "Order qty": r.orderQty, "Planned today": r.plannedToday ?? "—", "Made today": r.madeToday, "Made to date": r.made,
      "Transferred to FG": r.fg, Remaining: r.remaining, Status: r.status,
      "Achievement %": pctCell(r.achievementPct), "Shortage %": pctCell(r.shortagePct), "Plan due": r.lastPlanDay ?? "—",
      "On hold": r.onHold ? "Yes" : "",
    }));
  return [
    {
      name: "Summary",
      rows: [
        { Figure: "Day", Value: dayISO },
        { Figure: "Orders", Value: s.orders },
        { Figure: "Completed", Value: s.completed },
        { Figure: "In progress", Value: s.inProgress },
        { Figure: "Delayed", Value: s.delayed },
        { Figure: "Planned today (transformers)", Value: s.plannedToday },
        { Figure: "Made today (both lines)", Value: s.madeToday },
        { Figure: "Made today by the planned orders", Value: s.madePlannedToday },
        { Figure: "Day achievement %", Value: s.dayAchievementPct === null ? "—" : `${s.dayAchievementPct}%` },
      ],
    },
    { name: "Transformers", rows: line("TR") },
    { name: "LV", rows: line("LV") },
  ];
}
