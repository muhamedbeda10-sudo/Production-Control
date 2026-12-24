// Handover's first step (#1257): the painted components of the transformer orders that the MTR has not taken to Area 2
// yet, read off the Plan Tracker's rows: painted (the core frame: blasted, it is not painted) less delivered, a component
// at a time. TR only: panels and meter boxes
// have no MTR. `notSupplied.ts` asks another question (whole orders finished in full and short on the MTR). Pure.
import { ITEMS, isPaintExempt, type Item } from "@/lib/domain/constants";
import type { How } from "@/lib/domain/how";
import type { MasterTrackerRow } from "./trackerRows";

export interface PaintedOrder { mo: string; bom: string; parts: { item: Item; qty: number }[]; pieces: number; daysLate: number | null }

/** The orders with painted pieces still in our area, the biggest first. `late`: an order's days past its due day. */
export function paintedNotOnMtr(rows: readonly Pick<MasterTrackerRow, "mo" | "bom" | "items">[], late: (mo: string) => number | null): PaintedOrder[] {
  const out: PaintedOrder[] = [];
  for (const r of rows) {
    const parts = ITEMS.flatMap((item) => {
      const c = r.items[item], qty = c?.eligible && !c.excluded ? (isPaintExempt(item) ? c.shp : c.paint) - c.delivered : 0;
      return qty > 0 ? [{ item, qty }] : [];
    }).sort((a, b) => b.qty - a.qty);
    if (parts.length) out.push({ mo: r.mo, bom: r.bom, parts, pieces: parts.reduce((n, p) => n + p.qty, 0), daysLate: late(r.mo) });
  }
  return out.sort((a, b) => b.pieces - a.pieces || (b.daysLate ?? 0) - (a.daysLate ?? 0) || a.mo.localeCompare(b.mo));
}

/** The latest order first, then the biggest: what to ask Area 2 for first. */
export const lateFirst = (rows: readonly PaintedOrder[]): PaintedOrder[] => [...rows].sort((a, b) => (b.daysLate ?? -1) - (a.daysLate ?? -1) || b.pieces - a.pieces || a.mo.localeCompare(b.mo));

export const PAINTED_HOW: How = {
  counts: "Pieces of transformer components painted and not on the MTR yet. A core frame is not painted: it counts once blasted.",
  rule: "Painted less delivered, one component of one order at a time. Panels and meter boxes have no MTR.", source: "Shift papers and the MTR sheet",
};
