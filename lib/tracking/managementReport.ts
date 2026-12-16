// The Management report (spec #511, from #130): the report day as management asks for it, one row per MO of the three
// lines, from the engine's own figures (out.result.orders and the Dashboard's line figures) by name. Sums and filters
// only: the status, the achievement, the shortage, the expected completion and the notes are the engine's.
import type { OrderFigures, TrackOutput } from "./engine";
import { dashView, type DashLine, type DashLineView } from "./dashboard";
import { LINE_LABEL, PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { isoOf } from "@/lib/domain/dates";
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

function rowOf(o: OrderFigures, line: ProductLine, all = false): MgmtRow | null {
  if ((!all && !o.showOpen) || !isStatus(o.status)) return null;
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

/** An order of the plans (every line) on the run's day, open or not (a request's numbers, #998): its report row and the
 *  engine's projected finish (open and Delayed orders; null otherwise). A cancelled order (no status) is left out. */
export type OrderState = MgmtRow & { projected: string | null; atRisk: boolean };
export function orderStates(out: TrackOutput): OrderState[] {
  return out.result.orders.slice().sort((a, b) => a.rank - b.rank).flatMap((o) => {
    const line = screenLineOf(o.lineLabel);
    const r = line && rowOf(o, line, true);
    return r ? [{ ...r, projected: dayOrNull(o.projectedFinish), atRisk: o.atRisk === true }] : [];
  });
}

/** Calendar days an MO is past its due day on the report day (negative: still before it); null with no due day. */
export const daysLateOf = (r: Pick<MgmtRow, "due">, day: string): number | null => (r.due ? Math.round((Date.parse(day) - Date.parse(r.due)) / 86_400_000) : null);

// ---------- the Dashboard's one orders table (#782) ----------

/** Every line's rows in one list: delayed first, then in progress, then completed; within a status the lines' order
 *  (TR, LV, MB), each in its plan's order. */
export const reportRows = (rep: MgmtReport): MgmtRow[] => rep.lines.flatMap((l) => l.rows).sort((a, b) => RANK[a.status] - RANK[b.status]);

/** The bar a delayed MO with no reason typed is counted in. */
export const NO_REASON = "No reason recorded";
/** A delayed row's reason as the chart and the filter group it: the reason list's spelling, else as typed; none = NO_REASON. */
export const reasonOf = (r: Pick<MgmtRow, "reason">): string => (r.reason.trim() ? delayReasonOf(r.reason) ?? r.reason.trim() : NO_REASON);
