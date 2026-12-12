// Counts (ADR 0055, #495): what was done of an MO x component x stage by the end of a day, counted on the floor. From
// the next day on, the figure is the count plus the papers after it; the papers up to that day stay in the Log (their
// day, their machine) but no longer add to it. A report day up to the count's own day reads as before.
import { col, isNum, lc, str, type Cell } from "./values";
import { PLAN } from "./layout";
import { moKey } from "./inputs/text";
import type { StockCount } from "./inputs/tables";
import type { Order, OrderStage } from "./types";

/** How a paper held by a count is named (the Log's check, its placement, Trace): these words, then the count's day. */
export const IN_COUNT = 'in the count of ';

export interface CountsOfDeps {
  counts: readonly StockCount[];
  RD: number;
  rdNum: boolean;
  /** The first day of the report month (null: no report day). */
  MS: number | null;
}

/** One count in force on a stage: its qty (plan units) and the day it counts to. */
export interface CountIn { qty: number; to: number }

const cellKey = (mo: unknown, stage: Cell, part: Cell) => [moKey(mo), lc(str(stage)), lc(str(part))].join('|');

export function countsOf(ctx: CountsOfDeps) {
  const { counts, RD, rdNum, MS } = ctx;
  // the latest count of each MO x stage x part that is over before the report day (no report day: every count)
  const latest = new Map<string, CountIn>();
  counts.forEach(function (c) {
    const to = c.asOf, q = c.qty; if (!isNum(to) || !isNum(q) || q < 0 || (rdNum && to >= RD)) return;
    const k = cellKey(c.mo, c.stage, c.part), was = latest.get(k);
    if (!was || to >= was.to) latest.set(k, { qty: q, to: Math.floor(to) });
  });
  /** The count in force on an order's stage (by the MO the plan writes), if any. */
  function countOf(o: Order, stage: Cell, part: Cell): CountIn | undefined {
    return latest.size ? latest.get(cellKey(col(o.row, PLAN[o.tab].mo), stage, part)) : undefined;
  }
  /** Put the counts on the stage rows: the opening becomes the count; a month that began on or before the count's day
   *  still starts from the opening typed before it, so the month's work holds what the count adds. Returns the day each group (FG | stage | part) is counted to when all of its MOs are: a paper that names
   *  no MO is spread over them, so it is in the count only then. */
  function applyCounts(calc: OrderStage[]): Record<string, number> {
    const groupTo: Record<string, number> = {}, partial: Record<string, true> = {};
    if (!latest.size) return groupTo;
    calc.forEach(function (c) {
      const g = lc(c.groupKey), k = countOf(c.order, c.stage, c.part);
      if (!k) { partial[g] = true; return; }
      if (MS !== null && MS <= k.to) c.openingAtMonth = c.openingTyped;
      c.countedTo = k.to;
      c.opening = c.openingTyped = k.qty; c.needed = Math.max(c.qty - k.qty, 0);
      groupTo[g] = g in groupTo ? Math.min(groupTo[g], k.to) : k.to;
    });
    Object.keys(partial).forEach(function (g) { delete groupTo[g]; });
    return groupTo;
  }
  return { countOf, applyCounts };
}
