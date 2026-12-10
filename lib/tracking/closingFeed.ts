// Closing on the engine (owner 10-12): what waits to be closed on the ERP (Odoo) is what the Plan Tracker shows finished
// since the app became the system, less what is on the Closing log for it already. Pure: the Plan Tracker's rows (now
// and at the cutover) and the log's rows in, the orders that wait out.
//
//   • a transformer component closes when it is DELIVERED: the Plan Tracker's Delivered of the item (the MTR, in the app
//     up to 09-12; deliveries after it wait here once the daily MTR pull lands);
//   • an LV panel or meter box closes when it is finished: the Plan Tracker's Done (painted) units of the order;
//   • the cutover (CLOSING_FROM, Beda 09-12: the app is the system): what was finished before it closed through the old
//     log, so only what is finished since counts.
import { ITEM_PART, type Item } from "@/lib/domain/constants";
import { LV_ITEM } from "@/lib/domain/lv";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import type { LvTrackerRow } from "@/lib/server/lvTracker";

/** The first day the app is the system: what the Plan Tracker shows finished before it is not asked again. */
export const CLOSING_FROM = "2026-12-09";

/** The transformer components that close on the ERP (each its own MO there). */
const TR_ITEMS: readonly Item[] = ["CF", "TC", "TN", "CB"];

/** An order's component (a transformer item; an LV order's whole units, LV_ITEM) as the Plan Tracker has it finished. */
export interface Finished {
  line: "TR" | "LV";
  mo: string;
  bom: string;
  soi: string | null;
  item: string;
  product: string;
  /** The ERP's finished-good code when the plan gives it (LV); "" for a transformer component. */
  fgCode: string;
  qty: number;
}

/** What each order's components have finished on the Plan Tracker: a transformer component's Delivered (MTR), an LV
 *  order's Done units (painted). Only what has any. */
export function finishedOf(tr: readonly MasterTrackerRow[], lv: readonly LvTrackerRow[]): Finished[] {
  const out: Finished[] = [];
  for (const r of tr) {
    for (const it of TR_ITEMS) {
      const c = r.items[it];
      if (!c?.eligible || !(c.delivered > 0)) continue;
      out.push({ line: "TR", mo: r.mo, bom: r.bom, soi: r.soi, item: it, product: ITEM_PART[it].product, fgCode: "", qty: c.delivered });
    }
  }
  for (const r of lv) {
    if (!(r.complete > 0)) continue;
    out.push({ line: "LV", mo: r.mo, bom: r.bom, soi: r.soi, item: LV_ITEM, product: r.product ?? (r.family === "MB" ? "Meter Box" : "LV Panel"), fgCode: (r.fgCode ?? "").trim().toUpperCase(), qty: r.complete });
  }
  return out;
}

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

export const closingKey = (mo: string, item: string): string => `${mo.trim().toUpperCase()}|${item.trim().toUpperCase()}`;

/** The orders' components finished since the cutover, with what the Closing log holds for each (`logged`, by
 *  closingKey); those with anything finished since, the ones waiting first. */
export function closingWaits(now: readonly Finished[], before: readonly Finished[], logged: ReadonlyMap<string, { onLog: number; closed: number }>): ClosingWait[] {
  const was = new Map(before.map((f) => [closingKey(f.mo, f.item), f.qty]));
  const out: ClosingWait[] = [];
  for (const f of now) {
    const k = closingKey(f.mo, f.item);
    const since = Math.max(0, f.qty - (was.get(k) ?? 0));
    if (!(since > 0)) continue;
    const l = logged.get(k) ?? { onLog: 0, closed: 0 };
    out.push({ ...f, since, onLog: l.onLog, closed: l.closed, waiting: Math.max(0, since - l.onLog) });
  }
  return out.sort((a, b) => Number(b.waiting > 0) - Number(a.waiting > 0) || a.line.localeCompare(b.line) || a.mo.localeCompare(b.mo) || a.item.localeCompare(b.item));
}
