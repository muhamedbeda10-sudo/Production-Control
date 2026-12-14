// A weekly plan imported on Orders as the engine's Weekly Plan rows, the one store of the TR weekly plan (ADR 0029,
// ADR 0084). Pure: the server writes them (lib/server/tracking.ts saveWeeklyPlan) and reads the plans back from them
// (lib/server/weeklyPlans.ts).
//
// The rows are the ones the planning sheet's Weekly Plan tab held (engine WEEKLY_COLS):
//   [week, MO, SOI, BoM, oven day (serial), CF | TC | TN | CB, qty, '']  one per day cell with a quantity;
//   [week, MO, SOI, BoM, '', 'BAL', required qty, remark]               one per order row with a remark, or with no
//                                                                        day cell at all (what it still owes: the
//                                                                        engine reads the balance from the remark).
// That is the sheet's own rule, checked on its last state (weeks 31-49: every dated row has no remark, every BAL row
// with no remark is an MO with no dated row).
// A row the app writes carries three more cells the engine does not read (WEEKLY_PLAN_COLS): the order row's
// description and required quantity, and the plan's first oven day, so the plan's orders and oven days (the Orders
// registry, the planner's feed, Trace) are given back from these rows alone.
import type { Cell, Grid } from "./engine";
import { WEEKLY_COLS } from "./engine/inputs/tables";
import { ordersOfLines, type ImportLine, type ImportOrderRow, type ImportScheduleRow } from "@/lib/domain/importPlan";
import { SHEET_ITEMS, type Item } from "@/lib/domain/constants";
import { serialToUtcMs } from "@/lib/domain/dates";
import { cellNum, cellText as text } from "./cells";

/** The engine's columns and the three the app adds. */
export const WEEKLY_PLAN_COLS = { ...WEEKLY_COLS, description: 8, required: 9, firstDay: 10 } as const;
const C = WEEKLY_PLAN_COLS;
const BAL = "BAL";

/** The Weekly Plan rows of one week's sheet. `firstDay` = the serial of the plan's first oven day (day cell 0). */
export function weeklyPlanRows(lines: readonly ImportLine[], week: number, firstDay: number): Cell[][] {
  const rows: Cell[][] = [];
  for (const l of lines) {
    const head: Cell[] = [week, l.mo, l.soi ?? "", l.bom], tail: Cell[] = [l.description ?? "", l.requiredQty, firstDay];
    for (const c of l.cells) rows.push([...head, firstDay + c.dayOffset, c.item, c.qty, "", ...tail]);
    if (l.remark || !l.cells.length) rows.push([...head, "", BAL, l.requiredQty || "", l.remark ?? "", ...tail]);
  }
  return rows;
}

/** One weekly plan as its rows give it back: its first oven day, its orders (one per MO x item) and oven days. */
export interface WeeklyPlan {
  planNo: number;
  startDate: Date;
  orders: ImportOrderRow[];
  schedules: (ImportScheduleRow & { ovenDate: Date })[];
}

/** Every week the app imported (its rows carry the plan's first oven day), oldest first: the rows read back as the sheet's
 *  order rows (consecutive rows of one MO, BoM, SOI, description and required quantity, a BAL row closing its row), then
 *  the orders and oven days made of them as the import made them (`ordersOfLines`). Voided rows are blank: none. */
export function weeklyPlansOf(weekly: Grid): WeeklyPlan[] {
  const byWeek = new Map<number, { firstDay: number; lines: ImportLine[]; open: boolean }>();
  for (const r of weekly) {
    const week = r[C.week], firstDay = r[C.firstDay];
    if (typeof week !== "number" || typeof firstDay !== "number") continue;
    const w = byWeek.get(week) ?? byWeek.set(week, { firstDay, lines: [], open: false }).get(week)!;
    const head = { bom: text(r[C.bom]), soi: text(r[C.soi]) || null, mo: text(r[C.mo]), description: text(r[C.description]) || null, requiredQty: cellNum(r[C.required]) };
    const last = w.lines[w.lines.length - 1];
    const same = w.open && last && last.mo === head.mo && last.bom === head.bom && last.soi === head.soi && last.description === head.description && last.requiredQty === head.requiredQty;
    const line = same ? last : (w.lines.push({ ...head, remark: null, cells: [] }), w.lines[w.lines.length - 1]);
    const item = text(r[C.component]);
    if (item === BAL) {
      line.remark = text(r[C.remark]) || null;
      w.open = false; // a BAL row ends its order row
    } else {
      const day = r[C.day], qty = cellNum(r[C.qty]);
      if (typeof day === "number" && qty > 0 && (SHEET_ITEMS as readonly string[]).includes(item)) line.cells.push({ item: item as Item, dayOffset: day - firstDay, qty });
      w.open = true;
    }
  }
  return [...byWeek.entries()].sort(([a], [b]) => a - b).map(([planNo, w]) => {
    const { orders, schedules } = ordersOfLines(w.lines);
    const day = (offset: number) => new Date(serialToUtcMs(w.firstDay + offset));
    return { planNo, startDate: day(0), orders, schedules: schedules.map((s) => ({ ...s, ovenDate: day(s.dayOffset) })) };
  });
}
