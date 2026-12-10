// The FILL ORDER: the order a BOM's MOs are filled in — on the floor and by a
// total typed on the BOM's merged row — and the
// order every list of orders reads in (the trackers, a BOM's MOs).
//   1. The weekly plan first: the MO the weekly plans promised EARLIEST (its
//      first delivery date in any weekly plan) comes first. An MO no weekly
//      plan promises comes after every promised one.
//   2. Then the monthly plan sheet: the oldest plan month first — an order
//      carried into a later plan keeps its place in the plan that first
//      brought it — then the sheet's rows, top to bottom.

import { monthLabelSortKey } from "./dates";

/** A plan month ("October 2026") as a number that sorts in time; Infinity
 *  for a label that names no month. */
export function planMonthRank(month: string): number {
  const k = monthLabelSortKey(month);
  return k < 0 ? Infinity : k;
}

/** The monthly plan an order belongs to: a carried MO is the same demand,
 *  owned by the plan that first introduced it. */
export function firstPlanMonth(order: { source?: string | null; months?: string | readonly string[] }): string | null {
  const months = typeof order.months === "string" ? order.months.split(",").map((m) => m.trim()).filter(Boolean) : [...(order.months ?? [])];
  const source = order.source?.trim();
  if (source && (!months.length || months.includes(source))) return source;
  return months.sort(comparePlanMonths)[0] ?? null;
}

// a month label's rank, worked out once per label — a plan holds a handful
const ranks = new Map<string, number>();
const rankOf = (label: string) => {
  let r = ranks.get(label);
  if (r === undefined) { r = planMonthRank(label); if (ranks.size < 500) ranks.set(label, r); }
  return r;
};
/** Plan month labels oldest first (a label that names no month last, then by name). */
function comparePlanMonths(a: string, b: string): number { return rankOf(a) - rankOf(b) || a.localeCompare(b); }

/** The rows grouped by BOM, the groups in the order the rows come (a head's
 *  sort), each group's MOs in `sheet`'s order — the server's, the fill
 *  order — since a total typed on the group fills them in that order.
 *  With `monthOf`, a BOM whose MOs sit in two plan months is two groups, one
 *  per month, side by side and the older month first (Beda 09-12 17:08: a
 *  group row never sums two months). Each group: [BOM, its MOs, a key unique
 *  among the groups, its plan month ("" without monthOf)]. */
export function groupByBomInFillOrder<T extends { bom: string; mo: string }>(rows: readonly T[], sheet: readonly T[], monthOf?: (r: T) => string): [bom: string, members: T[], key: string, month: string][] {
  const at = new Map(sheet.map((r, i) => [r.mo, i]));
  const byBom = new Map<string, Map<string, T[]>>(); // in the rows' order
  for (const r of rows) {
    const month = monthOf?.(r) ?? "";
    const months = byBom.get(r.bom) ?? byBom.set(r.bom, new Map()).get(r.bom)!;
    (months.get(month) ?? months.set(month, []).get(month)!).push(r);
  }
  return [...byBom].flatMap(([bom, months]) => [...months.keys()].sort(comparePlanMonths).map((month) => {
    const list = months.get(month)!.sort((a, b) => (at.get(a.mo) ?? 0) - (at.get(b.mo) ?? 0));
    return [bom, list, monthOf ? `${bom}|${month}` : bom, month] as [string, T[], string, string];
  }));
}
