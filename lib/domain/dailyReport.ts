// The management's daily production report (spec #130): one row per order of
// both lines, read off what the app already records. Pure, so every figure is
// tested without a database; the page and the Excel download render its output.

import type { ProductLine } from "./lines";
import { monthEndISO, monthLabelSortKey } from "./dates";
import { monthsOf } from "./sheetOrder";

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
  /** …of them made on the report day. */
  madeToday: number;
  /** …of them on the day shift, and on the night shift (spec #130). A row recorded
   *  with no shift (before the shift was asked) counts on neither (ReportRow.madeNoShift). */
  madeDay: number;
  madeNight: number;
  /** Planned on the report day (the weekly plan's units due that day), or null when no plan gives one. */
  plannedToday: number | null;
  /** The last day a plan puts it on (ISO), or null when no plan has it. */
  lastPlanDay: string | null;
  /** Transferred to Finished Goods (Close-out rows ticked Done). */
  fg: number;
  onHold: boolean;
  /** Late as the tracking engine judges it (its Delayed MOs: the weekly sheet in force for TX, the plan month for the
   *  panels); when given it decides Delayed instead of lastPlanDay. */
  delayed?: boolean;
}

export interface ReportRow extends ReportOrder {
  so: string | null;
  /** Made today on records that carry no shift (from before it was asked), counted apart. */
  madeNoShift: number;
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
  madeDay: number;
  madeNight: number;
  madeNoShift: number;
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
export function statusOf(o: Pick<ReportOrder, "orderQty" | "made" | "fg" | "lastPlanDay" | "onHold" | "delayed">, dayISO: string): MoStatus {
  if (o.orderQty > 0 && o.fg >= o.orderQty) return "Completed";
  if (o.delayed !== undefined) return o.delayed && !o.onHold ? "Delayed" : "In Progress";
  // a paused order waits on the planner, not on the floor: it is not late
  if (!o.onHold && o.lastPlanDay !== null && o.lastPlanDay < dayISO && o.made < o.orderQty) return "Delayed";
  return "In Progress";
}

function reportRow(o: ReportOrder, dayISO: string): ReportRow {
  const achievementPct = pct(Math.min(o.made, o.orderQty), o.orderQty);
  return {
    ...o,
    so: soOf(o.soi),
    madeNoShift: Math.max(0, o.madeToday - o.madeDay - o.madeNight),
    remaining: Math.max(0, o.orderQty - o.fg),
    status: statusOf(o, dayISO),
    achievementPct,
    shortagePct: achievementPct === null ? null : Math.round((100 - achievementPct) * 10) / 10,
  };
}

/** The last day of the newest monthly plan an order came with, or null. */
export function monthPlanEnd(o: { months: string; source: string | null }): string | null {
  const month = monthsOf(o).sort((x, y) => monthLabelSortKey(x) - monthLabelSortKey(y)).pop();
  return month ? monthEndISO(month) : null;
}

/** An order the day's report lists: one the day moved, or one open on it
 *  (made by then, not closed before it). `day` and `next` bound the day. */
export function onTheDay(o: { status: string; createdAt: Date; closedAt: Date | null; autoClosedAt: Date | null }, day: Date, next: Date, moved: boolean): boolean {
  if (moved) return true;
  if (o.createdAt >= next) return false;
  const closed = o.closedAt ?? o.autoClosedAt;
  return o.status === "open" || (closed !== null && closed >= day);
}

const STATUS_ORDER: Record<MoStatus, number> = { Delayed: 0, "In Progress": 1, Completed: 2 };

/** The report of a day: its rows (delayed first, then by line and MO) and the summary on top. */
export function buildDailyReport(orders: readonly ReportOrder[], dayISO: string): { rows: ReportRow[]; summary: ReportSummary } {
  const rows = orders
    .map((o) => reportRow(o, dayISO))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.line.localeCompare(b.line) || a.mo.localeCompare(b.mo));
  const count = (s: MoStatus) => rows.filter((r) => r.status === s).length;
  const sum = (f: (r: ReportRow) => number) => rows.reduce((t, r) => t + f(r), 0);
  const plannedToday = sum((r) => r.plannedToday ?? 0);
  const madeToday = sum((r) => r.madeToday);
  const madePlannedToday = sum((r) => (r.plannedToday === null ? 0 : r.madeToday));
  return {
    rows,
    summary: {
      orders: rows.length,
      completed: count("Completed"),
      inProgress: count("In Progress"),
      delayed: count("Delayed"),
      plannedToday,
      madeToday,
      madeDay: sum((r) => r.madeDay),
      madeNight: sum((r) => r.madeNight),
      madeNoShift: sum((r) => r.madeNoShift),
      madePlannedToday,
      dayAchievementPct: pct(madePlannedToday, plannedToday),
    },
  };
}

export type ReportColumnId =
  | "so" | "soi" | "mo" | "product" | "fg" | "orderQty" | "plannedToday" | "madeToday" | "madeDay" | "madeNight" | "madeNoShift" | "made"
  | "toFg" | "remaining" | "status" | "achievement" | "shortage" | "planDue" | "onHold";

/** The report's columns, in order: what the page's table and the Excel sheets
 *  both show, by one list. `num` marks a figure, `pct` one in per cent. */
export const REPORT_COLUMNS: readonly { id: ReportColumnId; head: string; cell: (r: ReportRow) => string | number; num?: boolean; pct?: boolean }[] = [
  { id: "so", head: "SO", cell: (r) => r.so ?? "—" },
  { id: "soi", head: "SOI", cell: (r) => r.soi ?? "—" },
  { id: "mo", head: "MO", cell: (r) => r.mo },
  { id: "product", head: "Product", cell: (r) => r.product },
  { id: "fg", head: "FG number", cell: (r) => r.fgCode ?? "—" },
  { id: "orderQty", head: "Order qty", cell: (r) => r.orderQty, num: true },
  { id: "plannedToday", head: "Planned today", cell: (r) => r.plannedToday ?? "—", num: true },
  { id: "madeToday", head: "Made today", cell: (r) => r.madeToday, num: true },
  { id: "madeDay", head: "Day shift", cell: (r) => r.madeDay, num: true },
  { id: "madeNight", head: "Night shift", cell: (r) => r.madeNight, num: true },
  // older records carry no shift: their units stand apart, never guessed onto a shift
  { id: "madeNoShift", head: "No shift", cell: (r) => r.madeNoShift || "—", num: true },
  { id: "made", head: "Made to date", cell: (r) => r.made, num: true },
  { id: "toFg", head: "Transferred to FG", cell: (r) => r.fg, num: true },
  { id: "remaining", head: "Remaining", cell: (r) => r.remaining, num: true },
  { id: "status", head: "Status", cell: (r) => r.status },
  { id: "achievement", head: "Achievement %", cell: (r) => r.achievementPct ?? "—", num: true, pct: true },
  { id: "shortage", head: "Shortage %", cell: (r) => r.shortagePct ?? "—", num: true, pct: true },
  { id: "planDue", head: "Plan due", cell: (r) => r.lastPlanDay ?? "—" },
  { id: "onHold", head: "On hold", cell: (r) => (r.onHold ? "Yes" : "") },
];

export const headOf = (id: ReportColumnId): string => REPORT_COLUMNS.find((c) => c.id === id)!.head;

/** The summary's figures, in order — the page's strip and the Excel Summary sheet. */
export function summaryFigures(s: ReportSummary): { id: "orders" | "completed" | "inProgress" | "delayed" | "madeToday" | "dayAchievement"; label: string; value: number | null; pct?: boolean; sub?: string }[] {
  return [
    { id: "orders", label: "Orders", value: s.orders },
    { id: "completed", label: "Completed", value: s.completed },
    { id: "inProgress", label: "In progress", value: s.inProgress },
    { id: "delayed", label: "Delayed", value: s.delayed },
    { id: "madeToday", label: "Made today", value: s.madeToday, sub: `Complete units of both lines · day shift ${s.madeDay} · night shift ${s.madeNight}${s.madeNoShift ? ` · no shift ${s.madeNoShift}` : ""}` },
    { id: "dayAchievement", label: "Day achievement %", value: s.dayAchievementPct, pct: true, sub: `${s.madePlannedToday} made of ${s.plannedToday} planned today (transformers)` },
  ];
}

export const PCT_HEADS = REPORT_COLUMNS.filter((c) => c.pct).map((c) => c.head);

export interface ReportSheet {
  name: string;
  rows: Record<string, string | number>[];
  kind: "summary" | "orders";
}

/** The report as the Excel download's sheets: the summary, then one sheet per
 *  line — the same columns and figures as the page. */
export function reportSheets(report: { rows: readonly ReportRow[]; summary: ReportSummary }, dayISO: string): ReportSheet[] {
  const line = (l: ProductLine) => report.rows.filter((r) => r.line === l).map((r) => Object.fromEntries(REPORT_COLUMNS.map((c) => [c.head, c.cell(r)])));
  return [
    {
      name: "Summary",
      kind: "summary",
      rows: [
        { Figure: "Day", Value: dayISO, Note: "" },
        ...summaryFigures(report.summary).map((f) => ({ Figure: f.label, Value: f.value ?? "—", Note: f.sub ?? "" })),
      ],
    },
    { name: "Transformers", kind: "orders", rows: line("TR") },
    { name: "LV", kind: "orders", rows: line("LV") },
  ];
}
