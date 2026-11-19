// The 3D Floor AS IT STOOD (/floor?day=…): the open orders' figures as their
// dated records in the ledger had them at the end of an earlier day — each
// stage's total summed up to that day and capped as the Plan Tracker caps it,
// so the pieces stand where they stood then. Of the orders open NOW: one
// closed since is on no tracker's open rows and is not shown, and an order's
// hold, urgency and the components it takes are today's. A record carries
// the day it was made on, not the hour, so the floor is a day's end, never a
// moment within it. Pure — lib/server/floor3d.ts reads the records.

import { DELIVERED_STAGE, ITEMS } from "./constants";
import { addDaysISO } from "./dateSlicer";
import { parseISODate } from "./dates";
import type { FloorLvOrder, FloorRecord, FloorTrOrder } from "./floor3d";
import { lvUnitFromSums } from "./meterBox";
import { shownStageTotal } from "./trackerEdit";

/** How far back the floor can be looked at, in days. */
export const FLOOR_REPLAY_DAYS = 30;

/** The day asked for in the page's address, where it is one the floor can show: an earlier day, no further back
 *  than FLOOR_REPLAY_DAYS — null for today, a later day, or anything else (the floor is then shown as it is now). */
export function replayDay(asked: string | null | undefined, todayISO: string): string | null {
  // a day of the calendar: "2026-11-31" is none
  if (!asked || !/^\d{4}-\d{2}-\d{2}$/.test(asked) || !parseISODate(asked)) return null;
  return asked < todayISO && asked >= addDaysISO(todayISO, -FLOOR_REPLAY_DAYS) ? asked : null;
}

/** The records up to the end of a day (dayNumber). */
export const recordsUpTo = <R extends { d: number }>(records: readonly R[], day: number): R[] => records.filter((r) => r.d <= day);

/** The orders' totals by item and department, off the records given — what both lines' figures are read from. */
export function totalsOf(records: readonly FloorRecord[]): (mo: string, item: string, dept: string) => number {
  const sums = new Map<string, number>();
  for (const r of records) {
    const key = `${r.mo}|${r.item}|${r.dept}`;
    sums.set(key, (sums.get(key) ?? 0) + r.qty);
  }
  return (mo, item, dept) => sums.get(`${mo}|${item}|${dept}`) ?? 0;
}

/** Transformer orders — the floor's, or the tracker's own rows — with each component's stage totals read off
 *  `total`, capped at the order's quantity as the Plan Tracker caps them: what an order takes, what is bought in
 *  and everything else of it stay as they are. */
export function trOrdersFrom<O extends Pick<FloorTrOrder, "mo" | "required" | "items">>(orders: readonly O[], total: (mo: string, item: string, dept: string) => number): O[] {
  return orders.map((o) => {
    const at = (item: string, dept: string) => shownStageTotal(total(o.mo, item, dept), o.required);
    const items = { ...o.items };
    for (const it of ITEMS) items[it] = { ...o.items[it], cut: at(it, "Cut"), weld: at(it, "Welding"), shp: at(it, "ShotBlast"), paint: at(it, "Painting"), delivered: at(it, DELIVERED_STAGE) };
    return { ...o, items };
  });
}

/** The panel orders with their state — and each part's, on a box made part by part — read off `total`, as the
 *  panels' tracker reads them (lvUnitFromSums). */
export function lvOrdersFrom(orders: readonly FloorLvOrder[], total: (mo: string, item: string, dept: string) => number): FloorLvOrder[] {
  return orders.map((o) => ({ ...o, ...lvUnitFromSums(o.state.required, (item, dept) => total(o.mo, item, dept), o.mbKind, shownStageTotal) }));
}
