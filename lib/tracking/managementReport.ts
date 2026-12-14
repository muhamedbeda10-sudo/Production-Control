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
import { delayReasonOf } from "@/lib/domain/delayNotes";
import { cellNumber, cellText } from "./cells";

export const MGMT_STATUSES = ["Delayed", "In Progress", "Completed"] as const;
export type MgmtStatus = (typeof MGMT_STATUSES)[number];

/** One MO on the report day. */
export interface MgmtRow {
  line: ProductLine;
  /** The plan's own line word: TX, USS, PSS, MB. */
  sub: string;
  /** The plan row's own key (unique on the report). */
  key: string;
  /** The engine's MO key ("MO | SOI"): what a delay note is kept by; "" for a row with no FG (it takes no note). */
  moKey: string;
  so: string; soi: string; mo: string; product: string; fg: string;
  status: MgmtStatus;
  planned: number;
  /** Whole units finished on the report day, by shift and in all. */
  dayShift: number; nightShift: number; madeOnDay: number;
  /** Whole units done to date. */
  done: number;
  /** Units supplied to Area 2 (the MTR) on the day and to date; null where the line has no supply stage (LV, MB). */
  suppliedOnDay: number | null; suppliedToDate: number | null;
  remaining: number;
  /** Shares (0.85 = 85 %); null when the MO has no plan quantity. */
  achievement: number | null; shortage: number | null;
  /** Days, YYYY-MM-DD. `expected` only for a delayed MO; `expectedTyped` = typed on a note, else computed. */
  due: string | null; expected: string | null; expectedTyped: boolean;
  reason: string; action: string;
}

/** A line's headline: the Dashboard's figures of the line (every plan MO), the report day's output and supply. */
export interface MgmtSummary {
  line: ProductLine; name: string; none: boolean;
  mos: number; completed: number; inProgress: number; delayed: number;
  planned: number; done: number; remaining: number; achievement: number | null;
  madeOnDay: number; madeDay: number; madeNight: number;
  /** Units supplied to Area 2 on the day (TR); null for LV / MB. */
  suppliedOnDay: number | null;
}

export interface MgmtLine { summary: MgmtSummary; rows: MgmtRow[] }
export interface MgmtReport { lines: MgmtLine[] }

const DASH_OF: Record<ProductLine, DashLine> = { TR: "TX", LV: "LV", MB: "MB" };
const RANK: Record<MgmtStatus, number> = { Delayed: 0, "In Progress": 1, Completed: 2 };
export const isStatus = (s: string): s is MgmtStatus => (MGMT_STATUSES as readonly string[]).includes(s);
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
export function managementReport(out: TrackOutput): MgmtReport {
  const v = dashView(out, null);
  const rows = new Map<ProductLine, MgmtRow[]>(PRODUCT_LINES.map((l) => [l, []]));
  for (const o of out.result.orders.filter((x) => x.showOpen).sort((a, b) => a.rank - b.rank)) {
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

/** Calendar days an MO is past its due day on the report day (negative: still before it); null with no due day. */
export const daysLateOf = (r: Pick<MgmtRow, "due">, day: string): number | null => (r.due ? Math.round((Date.parse(day) - Date.parse(r.due)) / 86_400_000) : null);

/** The most consequential exceptions (brief phase 5, part 13): the Delayed MOs of the rows given (the active filters),
 *  longest past due first, then the larger share still to make; `daysLate` = calendar days past due on the report day. */
export interface MgmtException { row: MgmtRow; daysLate: number | null }
export function topExceptions(rows: readonly MgmtRow[], day: string, n = 5): MgmtException[] {
  const share = (r: MgmtRow) => (r.planned > 0 ? r.remaining / r.planned : 0);
  return rows.filter((r) => r.status === "Delayed").map((row) => ({ row, daysLate: daysLateOf(row, day) }))
    .sort((a, b) => (b.daysLate ?? -1) - (a.daysLate ?? -1) || share(b.row) - share(a.row) || a.row.key.localeCompare(b.row.key))
    .slice(0, n);
}

// ---------- the Dashboard's one orders table (#782) ----------

/** Every line's rows in one list: delayed first, then in progress, then completed; within a status the lines' order
 *  (TR, LV, MB), each in its plan's order. */
export const reportRows = (rep: MgmtReport): MgmtRow[] => rep.lines.flatMap((l) => l.rows).sort((a, b) => RANK[a.status] - RANK[b.status]);

/** The bar a delayed MO with no reason typed is counted in. */
export const NO_REASON = "No reason recorded";
/** A delayed row's reason as the chart and the filter group it: the reason list's spelling, else as typed; none = NO_REASON. */
export const reasonOf = (r: Pick<MgmtRow, "reason">): string => (r.reason.trim() ? delayReasonOf(r.reason) ?? r.reason.trim() : NO_REASON);

/** The delayed MOs by reason, most first; "No reason recorded" is its own bar, last among equals. */
export function delayReasonCounts(rows: readonly MgmtRow[]): { reason: string; count: number }[] {
  const n = new Map<string, number>();
  for (const r of rows) if (r.status === "Delayed") n.set(reasonOf(r), (n.get(reasonOf(r)) ?? 0) + 1);
  const last = (x: string) => (x === NO_REASON ? 1 : 0);
  return [...n].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || last(a.reason) - last(b.reason) || a.reason.localeCompare(b.reason));
}

/** The orders table's filters (the address's): a line, a status, a delay reason (a delayed MO of it), and a search of
 *  the MO, SOI, SO, product (model) and FG. */
export interface MgmtFilter { line?: ProductLine | ""; status?: MgmtStatus | ""; reason?: string; q?: string }
export function filterReportRows(rows: readonly MgmtRow[], f: MgmtFilter): MgmtRow[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return rows.filter((r) => (!f.line || r.line === f.line) && (!f.status || r.status === f.status)
    && (!f.reason || (r.status === "Delayed" && reasonOf(r) === f.reason))
    && (!q || [r.mo, r.soi, r.so, r.product, r.fg].some((v) => v.toLowerCase().includes(q))));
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
