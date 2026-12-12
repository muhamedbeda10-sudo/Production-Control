// Counts (ADR 0055, #495): what was done of an MO x component x stage by the end of a day, counted on the floor. From
// the next day on, the figure is the count plus the papers after it; the papers up to that day stay in the Log (their
// day, their machine) but no longer add to it. A report day up to the count's own day reads as before.
import { col, isNum, lc, str, type Cell } from "./values";
import { PLAN } from "./layout";
import { moKey } from "./inputs/text";
import type { StockCount } from "./inputs/tables";
import { groupKeyOf } from "./orderStages";
import { fmtDM } from "./dates";
import type { Order, OrderStage } from "./types";

/** How a paper held by a count is named (the Log's check, its placement, Trace): these words, then the count's day. */
export const IN_COUNT = 'in the count of ';
export const inCountLabel = (to: number): string => IN_COUNT + fmtDM(to);

export interface CountsOfDeps {
  counts: readonly StockCount[];
  RD: number;
  rdNum: boolean;
  /** The first day of the report month (null: no report day). */
  MS: number | null;
}

/** One count in force on a stage: its qty (plan units) and the day it counts to. */
export interface CountIn { qty: number; to: number }

const countKey = (mo: unknown, stage: Cell, part: Cell) => [moKey(mo), lc(str(stage)), lc(str(part))].join('|');

export function countsOf(ctx: CountsOfDeps) {
  const { counts, RD, rdNum, MS } = ctx;
  // the latest count of each MO x stage x part that is over before the report day (no report day: every count)
  const latest = new Map<string, CountIn>();
  counts.forEach(function (c) {
    const to = c.asOf, q = c.qty; if (!isNum(to) || !isNum(q) || q < 0 || (rdNum && to >= RD)) return;
    const k = countKey(c.mo, c.stage, c.part), was = latest.get(k);
    if (!was || to >= was.to) latest.set(k, { qty: q, to: Math.floor(to) });
  });
  /** The count in force on an order's stage (by the MO the plan writes), if any. A transformer is not counted yet: its
   *  Cutting and Bending are one figure (the twins), which a count of one of them would split (ADR 0055). */
  function countOf(o: Order, stage: Cell, part: Cell): CountIn | undefined {
    return latest.size && o.tab !== 'TX' ? latest.get(countKey(col(o.row, PLAN[o.tab].mo), stage, part)) : undefined;
  }
  /** Put the counts on the stage rows: the opening becomes the count; a month that began on or before the count's day
   *  still starts from the opening typed before it, so the month's work holds what the count adds. Returns, per group
   *  group (FG | stage | part) with a counted MO keeps the latest day its MOs are counted to: a paper of the group that
   *  names no MO, dated on or before it, was on the floor when it was counted, so it is in the count (ADR 0055; an MO of
   *  the group left out of the count does not take it either: count an FG's MOs together). */
  const groupTo: Record<string, number> = {};
  function applyCounts(calc: OrderStage[]): void {
    if (!latest.size) return;
    calc.forEach(function (c) {
      const k = countOf(c.order, c.stage, c.part); if (!k) return;
      if (MS !== null && MS <= k.to) c.openingAtMonth = c.openingTyped;
      c.countedTo = k.to;
      c.opening = k.qty; c.needed = Math.max(c.qty - k.qty, 0);
      const g = lc(c.groupKey); groupTo[g] = Math.max(groupTo[g] ?? k.to, k.to);
    });
  }
  /** The day a paper's stage is counted to, the paper in the count when it is dated on or before it: its MO's count when
   *  it names one, else its group's (FG | stage | part). */
  function heldTo(o: Order | null | undefined, fg: Cell, stage: Cell, part: Cell): number | undefined {
    if (!latest.size) return undefined;
    return o ? countOf(o, stage, part)?.to : groupTo[lc(groupKeyOf(fg, stage, part))];
  }
  return { countOf, applyCounts, heldTo };
}
