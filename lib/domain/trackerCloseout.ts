import { isItem, type Item } from "./constants";
import { isDoneStatus } from "./closeout";
import { firstPlanMonth, planMonthRank } from "./sheetOrder";
import { monthLabelFromInput } from "./dates";

// The Plan Tracker's Close-out column: what of each order the office has closed in
// Close-out — the Done rows of the Close-out log (typed by hand: the ERP's MO and Done),
// each counted on the order of the daily-log closing it was born from.

interface Order { mo: string; source?: string | null; months?: string | readonly string[]; eligibleItems?: readonly Item[] }
interface Entry { ledgerId: number | null; status: string; qty: number; line: string }
interface Ledger { id: number; mo: string | null; bom: string; item: string }
const norm = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();
/** How closeoutClosedByLedger keys an MO or item code. */
export const closeoutKey = norm;

/** The first monthly plan whose orders count the ERP's closings exactly: every
 *  Done row is credited to the one MO it was recorded against, never spread
 *  by BOM. Older plans show no Close-out figure (—). */
export const CLOSEOUT_EXACT_FROM = "2026-10";
/** CLOSEOUT_EXACT_FROM as the plans name their month ("October 2026"). */
export const CLOSEOUT_EXACT_FROM_LABEL = monthLabelFromInput(CLOSEOUT_EXACT_FROM)!;

/** An order planned in or after `from` (a plan month label; by the plan that first brought it). */
export function isCloseoutExactOrder(order: Pick<Order, "source" | "months">, from = CLOSEOUT_EXACT_FROM_LABEL): boolean {
  const month = firstPlanMonth(order);
  return !!month && Number.isFinite(planMonthRank(month)) && planMonthRank(month) >= planMonthRank(from);
}

/** A closing the Close-out log counts: a Done / Closed row with a quantity. */
const isClosedQty = (entry: Pick<Entry, "status" | "qty">) => isDoneStatus(entry.status) && Number.isFinite(entry.qty) && entry.qty > 0;

/**
 * The Done / Closed rows of the Close-out log born from a daily-log closing, summed
 * by that closing's MO and item code (both upper case) — on any line: a
 * panel's painting is born into the log the same way a tank's is. Not capped
 * at the plan qty: a closing over the plan shows as one. The ledger's MO is
 * the record — its BOM is not checked against the order's.
 */
export function closeoutClosedByLedger(
  entries: readonly Pick<Entry, "ledgerId" | "status" | "qty">[],
  ledgers: readonly Pick<Ledger, "id" | "mo" | "item">[],
): Map<string, Map<string, number>> {
  const linked = new Map(ledgers.map((l) => [l.id, l]));
  const out = new Map<string, Map<string, number>>();
  for (const entry of entries) {
    if (entry.ledgerId === null || !isClosedQty(entry)) continue;
    const ledger = linked.get(entry.ledgerId);
    if (!ledger?.mo) continue;
    const mo = norm(ledger.mo), item = norm(ledger.item);
    const row = out.get(mo) ?? new Map<string, number>();
    row.set(item, (row.get(item) ?? 0) + entry.qty);
    out.set(mo, row);
  }
  return out;
}

/**
 * A Done row kept after its daily-log closing was deleted (the ERP had closed
 * its MO) names the order and item that closing was on (orderMo, orderItem):
 * it is counted as if the closing were still there — given a stand-in
 * closing with a negative id, which no real one carries. `bomOf`: the
 * order's BOM, when the caller knows it.
 */
export function withKeptClosings<E extends { id: number; ledgerId: number | null; orderMo?: string | null; orderItem?: string | null }>(
  entries: readonly E[], bomOf: (mo: string) => string | undefined = () => undefined,
): { entries: E[]; ledgers: Ledger[] } {
  const ledgers: Ledger[] = [];
  const out = entries.map((e) => {
    const mo = (e.orderMo ?? "").trim(), item = (e.orderItem ?? "").trim();
    if (e.ledgerId !== null || !mo || !item) return e;
    ledgers.push({ id: -e.id, mo, bom: bomOf(mo) ?? "", item });
    return { ...e, ledgerId: -e.id };
  });
  return { entries: out, ledgers };
}

/** The exact closings of the given transformer orders, by MO and component
 *  (closeoutClosedByLedger), leaving the components an order does not need. */
export function exactCloseoutClosings(
  orders: readonly Pick<Order, "mo" | "eligibleItems">[],
  entries: readonly Entry[],
  ledgers: readonly Pick<Ledger, "id" | "mo" | "item">[],
): Map<string, Partial<Record<Item, number>>> {
  const closed = closeoutClosedByLedger(entries.filter((e) => e.line === "TR"), ledgers);
  const counts = new Map<string, Partial<Record<Item, number>>>();
  for (const order of orders) {
    const row: Partial<Record<Item, number>> = {};
    for (const [it, qty] of closed.get(norm(order.mo)) ?? []) {
      if (isItem(it) && (!order.eligibleItems || order.eligibleItems.includes(it))) row[it] = qty;
    }
    if (Object.keys(row).length) counts.set(order.mo, row);
  }
  return counts;
}
