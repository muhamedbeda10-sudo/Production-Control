// Closing on the engine (owner 10-12): what waits to be closed on the ERP (Odoo) is what the Plan Tracker shows finished
// since the app became the system, less what is on the Closing log for it already. Pure: the Plan Tracker's rows (now
// and at the cutover) and the log's rows in, the orders that wait out.
//
//   • a transformer component closes when it is DELIVERED: the Plan Tracker's Delivered of the item (the MTR, in the app
//     up to 09-12; deliveries after it wait here once the daily MTR pull lands);
//   • an LV panel or meter box closes when it is finished: the Plan Tracker's Done (painted) units of the order;
//   • the cutover (CLOSING_FROM, Beda 09-12: the app is the system): what was finished before it closed through the old
//     log, so only what is finished since counts. That "before" is frozen once (ClosingCutover, #275): a paper or an MTR
//     line dated before the cutover but recorded after it is finished since, so it waits here like any other;
//   • an order's component is keyed by its plan month too (closingKey): the same MO planned in two months is two closings.
import { ITEM_PART, SHEET_ITEMS } from "@/lib/domain/constants";
import { LV_ITEM, boxLineOf } from "@/lib/domain/lv";
import { formatDayShort } from "@/lib/domain/format";
import type { How } from "@/lib/domain/how";
import type { ProductLine } from "@/lib/domain/lines";
import type { MasterTrackerRow, LvTrackerRow } from "@/lib/tracking/trackerRows";

/** The first day the app is the system: what the Plan Tracker shows finished before it is not asked again. */
export const CLOSING_FROM = "2026-12-09";

/** An order's component (a transformer item; an LV order's whole units, LV_ITEM) as the Plan Tracker has it finished. */
export interface Finished {
  line: ProductLine;
  mo: string;
  bom: string;
  soi: string | null;
  item: string;
  product: string;
  /** The ERP's finished-good code when the plan gives it (LV); "" for a transformer component. */
  fgCode: string;
  /** The plan month the order is in ("December 2026"); "" when the plan gives none. */
  month: string;
  qty: number;
}

/** What each order's components have finished on the Plan Tracker: a transformer component's Delivered (MTR), an LV
 *  order's Done units (painted). Only what has any. */
export function finishedOf(tr: readonly MasterTrackerRow[], lv: readonly LvTrackerRow[]): Finished[] {
  const out: Finished[] = [];
  for (const r of tr) {
    for (const it of SHEET_ITEMS) {
      const c = r.items[it];
      if (!c?.eligible || !(c.delivered > 0)) continue;
      out.push({ line: "TR", mo: r.mo, bom: r.bom, soi: r.soi, item: it, product: ITEM_PART[it].product, fgCode: "", month: r.months[0] ?? "", qty: c.delivered });
    }
  }
  for (const r of lv) {
    if (!(r.complete > 0)) continue;
    out.push({ line: boxLineOf(r.family), mo: r.mo, bom: r.bom, soi: r.soi, item: LV_ITEM, product: r.product ?? (r.family === "MB" ? "Meter Box" : "LV Panel"), fgCode: (r.fgCode ?? "").trim().toUpperCase(), month: r.months[0] ?? "", qty: r.complete });
  }
  return out;
}

/** What an order's component had finished at the cutover (`closingWaits`' `before`; stored as ClosingCutover). */
export type CutoverFigure = Pick<Finished, "mo" | "item" | "month" | "qty">;

/** An order's component waiting on the ERP. */
export interface ClosingWait extends Finished {
  /** Finished since the cutover. */
  since: number;
  /** On the Closing log for it since the cutover (every row but a cancelled one), and of those ticked Done. */
  onLog: number;
  closed: number;
  /** Finished, not on the log yet: what "Add to Closing" puts there. */
  waiting: number;
}

/** An order's component in one plan month: the MO, the item and the month, as the Closing log and its waits key them. */
export const closingKey = (mo: string, item: string, month: string): string => `${mo.trim().toUpperCase()}|${item.trim().toUpperCase()}|${month.trim().toUpperCase()}`;
const orderItemKey = (mo: string, item: string) => closingKey(mo, item, "");

/** A Closing log row added for an order's component (since the cutover, not cancelled): its plan month, null on a row
 *  added before rows kept it. */
export interface LoggedClosing { mo: string; item: string; month: string | null; qty: number; done: boolean }

/** The closingKey a figure counts on among `now`'s: its own month's when `now` has the order's component in it, else
 *  (the order moved to another plan month since, or a log row kept no month) the first month `now` lists it in. */
function nowKeyOf(now: readonly Finished[]): (mo: string, item: string, month: string | null) => string {
  const keys = new Set(now.map((f) => closingKey(f.mo, f.item, f.month)));
  const first = new Map<string, string>();
  for (const f of now) if (!first.has(orderItemKey(f.mo, f.item))) first.set(orderItemKey(f.mo, f.item), closingKey(f.mo, f.item, f.month));
  return (mo, item, month) => {
    const k = closingKey(mo, item, month ?? "");
    return month !== null && keys.has(k) ? k : first.get(orderItemKey(mo, item)) ?? k;
  };
}

/** What the log holds for each order's component (closingKey, on `now`'s months: nowKeyOf). */
export function loggedByKey(rows: readonly LoggedClosing[], now: readonly Finished[]): Map<string, { onLog: number; closed: number }> {
  const keyOf = nowKeyOf(now);
  const out = new Map<string, { onLog: number; closed: number }>();
  for (const r of rows) {
    if (!(r.qty > 0)) continue;
    const k = keyOf(r.mo, r.item, r.month);
    const a = out.get(k) ?? { onLog: 0, closed: 0 };
    a.onLog += r.qty;
    if (r.done) a.closed += r.qty;
    out.set(k, a);
  }
  return out;
}

/** The orders' components finished since the cutover (`before`: what was finished at it), with what the Closing log
 *  holds for each (`logged`, by closingKey); those with anything finished since, the ones waiting first. */
export function closingWaits(now: readonly Finished[], before: readonly CutoverFigure[], logged: ReadonlyMap<string, { onLog: number; closed: number }>): ClosingWait[] {
  const keyOf = nowKeyOf(now), was = new Map<string, number>();
  for (const f of before) { const k = keyOf(f.mo, f.item, f.month); was.set(k, (was.get(k) ?? 0) + f.qty); }
  const out: ClosingWait[] = [];
  for (const f of now) {
    const k = closingKey(f.mo, f.item, f.month);
    const since = Math.max(0, f.qty - (was.get(k) ?? 0));
    if (!(since > 0)) continue;
    const l = logged.get(k) ?? { onLog: 0, closed: 0 };
    out.push({ ...f, since, onLog: l.onLog, closed: l.closed, waiting: Math.max(0, since - l.onLog) });
  }
  return out.sort((a, b) => Number(b.waiting > 0) - Number(a.waiting > 0) || a.line.localeCompare(b.line) || a.mo.localeCompare(b.mo) || a.item.localeCompare(b.item));
}

export const TO_LOG_HOW: How = {
  counts: `Finished since ${formatDayShort(CLOSING_FROM)} and not on the closing log yet: a transformer component once the MTR has it, a panel or a meter box once painted.`,
  rule: "Finished since then, less what the closing log holds. A cancelled row holds nothing.", source: "Shift papers, the MTR sheet and the closing log",
};
export const LOGGED_HOW: How = { counts: "The quantity of every row on the closing log that is not marked Done, all days. Cancelled rows are left out.", source: "Closing log" };
export const CLOSED_HOW: How = { counts: "The quantity of the rows marked Done, each on the day it was marked.", source: "Closing log" };
/** The same wait counted in rows: a row is an order's component in one plan month. */
export const TO_LOG_ROWS_HOW: How = { ...TO_LOG_HOW, rule: "A row is one component of one order in one plan month." };
