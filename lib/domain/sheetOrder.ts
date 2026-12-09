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

export interface SheetPlaced {
  mo: string;
  id: number;
  source?: string | null;
  months?: string;
  family?: string | null;
  sheetMonth: string | null;
  sheetRow: number | null;
}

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
  return months.sort((a, b) => planMonthRank(a) - planMonthRank(b) || a.localeCompare(b))[0] ?? null;
}

const cmp = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);
/** Every monthly plan (month label) the order appeared in. */
export const monthsOf = (o: Pick<SheetPlaced, "source" | "months">) => (o.months || o.source || "").split(",").map((m) => m.trim()).filter(Boolean);

/** The order's place in a sheet, or none when it was read from a month the
 *  order no longer carries (the month was taken off it): the next sheet that
 *  lists it places it again, and putting the month back brings it back. */
function placementOf(o: Pick<SheetPlaced, "source" | "months" | "sheetMonth" | "sheetRow">, months = monthsOf(o)): { month: string; row: number | null } | null {
  return o.sheetMonth != null && months.includes(o.sheetMonth) ? { month: o.sheetMonth, row: o.sheetRow ?? null } : null;
}

// a month label's rank, worked out once per label — a plan holds a handful
const ranks = new Map<string, number>();
const rankOf = (label: string) => {
  let r = ranks.get(label);
  if (r === undefined) { r = planMonthRank(label); if (ranks.size < 500) ranks.set(label, r); }
  return r;
};

/** Each MO's FIRST promised delivery in the weekly plans (ms since epoch),
 *  from the plans' dated rows. */
export type FirstDue = ReadonlyMap<string, number>;

export function firstDueByMo(schedules: readonly { mo: string; ovenDate: Date | null }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of schedules) {
    const t = s.ovenDate?.getTime();
    if (t === undefined || !Number.isFinite(t)) continue;
    const cur = out.get(s.mo);
    if (cur === undefined || t < cur) out.set(s.mo, t);
  }
  return out;
}

type SheetKey = [due: number, plan: number, family: string, sheet: number, row: number, id: number];

function sheetKey(o: SheetPlaced, due?: FirstDue): SheetKey {
  const months = monthsOf(o); // parsed once for both
  const at = placementOf(o, months);
  return [due?.get(o.mo) ?? Infinity, rankOf(firstPlanMonth({ source: o.source, months }) ?? ""), o.family ?? "", rankOf(at?.month ?? ""), at?.row ?? Infinity, o.id];
}

const compareKeys = (a: SheetKey, b: SheetKey) =>
  cmp(a[0], b[0]) || cmp(a[1], b[1]) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || cmp(a[3], b[3]) || cmp(a[4], b[4]) || a[5] - b[5];

/** The list in the fill order (compareFillOrder), each key worked out once. */
export function sortInFillOrder<T extends SheetPlaced>(list: readonly T[], due?: FirstDue): T[] {
  return list.map((o) => ({ o, k: sheetKey(o, due) })).sort((a, b) => compareKeys(a.k, b.k)).map((x) => x.o);
}

/** The place a plan import gives an order it reads on `rowNum` of the
 *  `month` sheet, or null when the order keeps the one it has: a sheet of a
 *  LATER month than the one that placed it never moves it, the same month's
 *  sheet (a revision) or an older one does. */
export function sheetPlacement(
  cur: Pick<SheetPlaced, "source" | "months" | "sheetMonth" | "sheetRow">,
  month: string,
  rowNum: number,
): { sheetMonth: string; sheetRow: number } | null {
  const at = placementOf(cur);
  if (at?.month === month && at.row === rowNum) return null;
  if (at && at.month !== month && !(rankOf(month) < rankOf(at.month))) return null;
  return { sheetMonth: month, sheetRow: rowNum };
}

/** The columns compareFillOrder reads, for a query that loads only them. */
export const SHEET_ORDER_SELECT = { mo: true, id: true, source: true, months: true, family: true, sheetMonth: true, sheetRow: true } as const;

/** A BOM group's MOs in the order a quantity typed on the group fills them
 *  (compareFillOrder), whatever order they were given in. An MO the
 *  registry does not hold keeps its given place after the rest. */
export function inFillOrder(mos: readonly string[], orders: readonly SheetPlaced[], due?: FirstDue): string[] {
  const byMo = new Map(orders.map((o) => [o.mo, o]));
  const known = sortInFillOrder(mos.filter((mo) => byMo.has(mo)).map((mo) => byMo.get(mo)!), due).map((o) => o.mo);
  return [...known, ...mos.filter((mo) => !byMo.has(mo))];
}

/** The rows grouped by BOM, the groups in the order the rows come (a head's
 *  sort), each group's MOs in `sheet`'s order — the server's, the fill
 *  order — since a total typed on the group fills them in that order.
 *  With `monthOf`, a BOM whose MOs sit in two plan months is two groups, one
 *  per month, side by side and the older month first (Beda 09-12 17:08: a
 *  group row never sums two months). Each group: [BOM, its MOs, a key unique
 *  among the groups, its plan month ("" without monthOf)]. */
export function groupByBomInFillOrder<T extends { bom: string; mo: string }>(rows: readonly T[], sheet: readonly T[], monthOf?: (r: T) => string): [bom: string, members: T[], key: string, month: string][] {
  const at = new Map(sheet.map((r, i) => [r.mo, i]));
  const groups = new Map<string, { bom: string; month: string; list: T[] }>();
  const bomOrder = new Set<string>();
  for (const r of rows) {
    const month = monthOf?.(r) ?? "";
    const key = monthOf ? `${r.bom}|${month}` : r.bom;
    const g = groups.get(key);
    if (g) g.list.push(r);
    else {
      bomOrder.add(r.bom);
      groups.set(key, { bom: r.bom, month, list: [r] });
    }
  }
  for (const g of groups.values()) g.list.sort((a, b) => (at.get(a.mo) ?? 0) - (at.get(b.mo) ?? 0));
  const byBom = new Map<string, [string, { bom: string; month: string; list: T[] }][]>();
  for (const e of groups.entries()) (byBom.get(e[1].bom) ?? byBom.set(e[1].bom, []).get(e[1].bom)!).push(e);
  return [...bomOrder].flatMap((bom) => byBom.get(bom)!
    .sort(([, a], [, b]) => planMonthRank(a.month) - planMonthRank(b.month) || a.month.localeCompare(b.month))
    .map(([key, g]) => [bom, g.list, key, g.month] as [string, T[], string, string]));
}
