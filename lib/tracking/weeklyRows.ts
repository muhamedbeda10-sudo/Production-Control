// A weekly plan imported on Orders as the engine's Weekly Plan rows (ADR 0029: one weekly-plan store). Pure: the
// server writes them (lib/server/tracking.ts saveWeeklyPlan) in the same transaction as the plan's orders.
//
// The rows are the ones the planning sheet's Weekly Plan tab held (engine WEEKLY_COLS):
//   [week, MO, SOI, BoM, oven day (serial), CF | TC | TN | CB, qty, '']  one per day cell with a quantity;
//   [week, MO, SOI, BoM, '', 'BAL', required qty, remark]               one per order row with a remark, or with no
//                                                                        day cell at all (what it still owes: the
//                                                                        engine reads the balance from the remark).
// That is the sheet's own rule, checked on its last state (weeks 31-49: every dated row has no remark, every BAL row
// with no remark is an MO with no dated row).
import type { Cell } from "./engine";
import type { ImportLine } from "@/lib/domain/importPlan";

/** The component column of a balance row. */
export const BALANCE = "BAL";

/** The Weekly Plan rows of one week's sheet. `firstDay` = the serial of the plan's first oven day (day cell 0). */
export function weeklyPlanRows(lines: readonly ImportLine[], week: number, firstDay: number): Cell[][] {
  const rows: Cell[][] = [];
  for (const l of lines) {
    const head: Cell[] = [week, l.mo, l.soi ?? "", l.bom];
    for (const c of l.cells) rows.push([...head, firstDay + c.dayOffset, c.item, c.qty, ""]);
    if (l.remark || !l.cells.length) rows.push([...head, "", BALANCE, l.requiredQty || "", l.remark ?? ""]);
  }
  return rows;
}
