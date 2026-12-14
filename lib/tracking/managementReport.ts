// The Management report (spec #511, from #130): the report day as management asks for it, one row per MO of the three
// lines, from the engine's own figures (out.result.orders and the Dashboard's line figures) by name. Sums and filters
// only: the status, the achievement, the shortage, the expected completion and the notes are the engine's.
import type { OrderFigures, TrackOutput } from "./engine";
import { dashView, type DashLine, type DashLineView } from "./dashboard";
import { LINE_LABEL, PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { isoOf } from "@/lib/domain/dates";
import type { SheetStyleInput } from "@/lib/domain/sheetStyle";
import type { SheetDress } from "@/lib/domain/sheetBands";
import { noteText } from "./delayNotes";
import { monthLabel, monthValue } from "./engine/dates";
import { cellNumber, cellText } from "./cells";

import { isStatus, type MgmtReport, type MgmtRow, type MgmtStatus, type MgmtSummary } from "./managementRows";
export * from "./managementRows";

const DASH_OF: Record<ProductLine, DashLine> = { TR: "TX", LV: "LV", MB: "MB" };
const RANK: Record<MgmtStatus, number> = { Delayed: 0, "In Progress": 1, Completed: 2 };
const dayOrNull = (v: unknown): string | null => { const n = cellNumber(v); return n === null ? null : isoOf(n); };
/** The plan's MO cell: "-" (no MO yet) reads as none. */
const moOf = (v: unknown): string => { const t = cellText(v); return t === "-" ? "" : t; };

function rowOf(o: OrderFigures, line: ProductLine): MgmtRow | null {
  if (!o.showOpen || !isStatus(o.status)) return null;
  const delayed = o.status === "Delayed", typed = cellNumber(o.expectedTyped) !== null;
  return {
    line, sub: cellText(o.lineLabel), key: `${line}|${o.key}`, moKey: o.moKey,
    so: cellText(o.project), soi: cellText(o.soi), mo: moOf(o.mo), product: cellText(o.product), fg: cellText(o.fgCode),
    status: o.status, planned: o.plannedQty,
    dayShift: o.finishedDayShift, nightShift: o.finishedNightShift, madeOnDay: o.finishedOnDay, done: o.done,
    // the engine's "—" where the line has no delivery stage (LV, MB)
    suppliedOnDay: cellNumber(o.deliveredOnDay), suppliedToDate: cellNumber(o.deliveredToDate),
    remaining: o.remaining,
    achievement: cellNumber(o.achievement), shortage: cellNumber(o.achievementGap),
    due: dayOrNull(o.dueDate), expected: dayOrNull(o.expectedDelivery), expectedTyped: typed && delayed,
    // a note is about a delay: an MO no longer delayed does not carry its old one
    reason: delayed ? noteText(o.delayReason) : "", action: delayed ? noteText(o.recoveryAction) : "",
  };
}

function summaryOf(line: ProductLine, l: DashLineView, supplied: number): MgmtSummary {
  return {
    line, name: LINE_LABEL[line], none: l.none,
    mos: l.mos, completed: l.finished, inProgress: l.inProgress, delayed: l.delayed,
    planned: l.planned, done: l.done, remaining: l.remaining, achievement: l.achievement,
    madeOnDay: l.madeToday, madeDay: l.madeDay, madeNight: l.madeNight,
    suppliedOnDay: line === "TR" ? supplied : null,
  };
}

/** The report of a run (the report day's whole-day run): per line its headline and its MOs open or worked on the day,
 *  delayed first, then in progress, then completed, each in the plan's order. */
export function managementReport(out: TrackOutput, month: string | null = null): MgmtReport {
  const v = dashView(out, month);
  // Same eligibility and month spelling as the engine's month scopes (including Excel serial dates).
  const inMonth = (o: OrderFigures) => {
    if (!month) return true;
    const serial = typeof o.planMonth === "number" ? o.planMonth : monthValue(o.planMonth);
    return o.plannedQty > 0 && serial !== null && monthLabel(serial) === month;
  };
  const rows = new Map<ProductLine, MgmtRow[]>(PRODUCT_LINES.map((l) => [l, []]));
  for (const o of out.result.orders.filter((x) => x.showOpen && inMonth(x)).sort((a, b) => a.rank - b.rank)) {
    const line = screenLineOf(o.lineLabel);
    const r = line && rowOf(o, line);
    if (r) rows.get(r.line)!.push(r);
  }
  return {
    lines: PRODUCT_LINES.map((line) => ({
      summary: summaryOf(line, v.lines.find((l) => l.key === DASH_OF[line])!, v.day.supplied),
      rows: rows.get(line)!.sort((a, b) => RANK[a.status] - RANK[b.status]), // stable: the plan's order within a status
    })),
  };
}

// ---------- the Excel file (the same rows; exports keep ISO days, lib/domain/format.ts) ----------

/** A sheet of the file as lib/excel/workbook.ts writes it (plain data: this layer writes no file). */
export interface MgmtSheet extends SheetDress {
  name: string;
  rows: Record<string, string | number | null>[];
  style: SheetStyleInput;
}

const NONE = "—";
const PCT = ["Achievement", "Shortage"];

/** A line sheet's columns, in their order. */
const LINE_COLS = ["Status", "SO", "SOI", "MO", "Line", "Product", "FG", "Planned", "Day shift", "Night shift", "Made on the day", "Done to date",
  "Supplied on the day", "Supplied to date", "Remaining", "Achievement", "Shortage", "Due", "Expected completion", "Delay reason", "Recovery plan"] as const;
type LineCol = (typeof LINE_COLS)[number];

function rowCells(r: MgmtRow): Record<LineCol, string | number | null> {
  const box = r.suppliedOnDay === null;
  return {
    Status: r.status, SO: r.so, SOI: r.soi, MO: r.mo, Line: r.sub, Product: r.product, FG: r.fg,
    Planned: r.planned, "Day shift": r.dayShift, "Night shift": r.nightShift, "Made on the day": r.madeOnDay, "Done to date": r.done,
    "Supplied on the day": box ? NONE : r.suppliedOnDay, "Supplied to date": box ? NONE : r.suppliedToDate,
    Remaining: r.remaining, Achievement: r.achievement, Shortage: r.shortage,
    Due: r.due, "Expected completion": r.expected ? `${r.expected}${r.expectedTyped ? "" : " (computed)"}` : null,
    "Delay reason": r.reason || null, "Recovery plan": r.action || null,
  };
}
/** A line with no MO on the report: its columns kept, one row saying so. */
const noRows = (): Record<LineCol, string | number | null> => ({ ...(Object.fromEntries(LINE_COLS.map((c) => [c, null])) as Record<LineCol, null>), Status: "No open MO on this day" });

/** The workbook's sheets: Summary (a row per line) and one sheet per line with its MOs (the server puts the KPIs sheet,
 *  lib/tracking/kpis.ts, after Summary). */
export function managementSheets(rep: MgmtReport, day: string, made: string): MgmtSheet[] {
  const sub = `Report day ${day} · whole day (day + night shift) · made ${made} · units`;
  const ints = (cols: string[]) => cols.map((column) => ({ column, format: "integer" as const }));
  const summary: MgmtSheet = {
    name: "Summary",
    rows: rep.lines.map(({ summary: s, rows }) => ({
      Line: s.name, "Plan MOs": s.mos, Completed: s.completed, "In progress": s.inProgress, Delayed: s.delayed,
      Planned: s.planned, "Done to date": s.done, Remaining: s.remaining, Achievement: s.achievement,
      "Made on the day": s.madeOnDay, "Day shift": s.madeDay, "Night shift": s.madeNight,
      "Supplied on the day": s.suppliedOnDay ?? NONE, "MOs on this report": rows.length,
    })),
    style: {
      title: "Management report — Steel Fabrication", subtitle: sub,
      formats: [...ints(["Plan MOs", "Completed", "In progress", "Delayed", "Planned", "Done to date", "Remaining", "Made on the day", "Day shift", "Night shift", "MOs on this report"]), { column: "Achievement", format: "percent" }],
      highlight: [], freezeColumns: 1,
    },
    centered: true,
  };
  const lineSheets = rep.lines.map(({ summary: s, rows }): MgmtSheet => ({
    name: s.name,
    rows: rows.length ? rows.map(rowCells) : [noRows()],
    style: {
      title: `Management report — ${s.name}`, subtitle: sub,
      formats: [...ints(["Planned", "Day shift", "Night shift", "Made on the day", "Done to date", "Supplied on the day", "Supplied to date", "Remaining"]), ...PCT.map((column) => ({ column, format: "percent" as const }))],
      highlight: [{ column: "Status", when: "eq", text: "Delayed", color: "red" }, { column: "Status", when: "eq", text: "Completed", color: "green" }],
      freezeColumns: 4,
    },
    centered: true,
  }));
  return [summary, ...lineSheets];
}
