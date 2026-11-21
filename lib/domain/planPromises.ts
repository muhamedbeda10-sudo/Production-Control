// A weekly plan is a list of dated promises, and planners repeat a line they
// are still waiting for: the same 2 core boxes get scheduled on Monday and
// again on Wednesday. Read literally that is a promise to make 4, so a finished
// order sits on the sheet reading half done forever.
//
// The ORDER's own quantity settles it. Walk an order's promises in date order
// and hand each one as much of that quantity as is left: the first promise is
// real work, whatever comes after it is the same pieces asked for again.

import { isItem, ospOf, parseExcludedItems } from "./constants";

/** How much an order can still be asked for of one component across a single
 *  plan — the order's own quantity. A plan's promise is met by every piece the
 *  order gets, the bought-out (OSP) ones included, so the weekly tracker counts
 *  OSP as made against this ceiling. `Infinity` = no ceiling to apply: the
 *  order is not in the registry, carries no quantity, or already marks the
 *  component N/A (in which case it is excluded from the work owed on its own,
 *  and capping it as well would subtract the same promise twice). */
export function promiseCeiling(
  order: { planQty?: number | null; excludedItems?: string | null } | null | undefined,
  item: string,
): number {
  if (!order || !(order.planQty && order.planQty > 0)) return Infinity;
  if (parseExcludedItems(order.excludedItems).has(item.toUpperCase())) return Infinity;
  return order.planQty;
}

/** The share of that ceiling the plant itself makes: the order's quantity
 *  less the pieces bought out (OSP), which no department here ever works on —
 *  the hours a plan really asks of the floor (capacity card, simulator), the
 *  same in-house share the cockpit's manpower, the ETA and the tracker's Dlvd
 *  target read. */
export function inHouseCeiling(
  order: { planQty?: number | null; excludedItems?: string | null; ospCF?: number | null; ospTC?: number | null; ospTN?: number | null; ospCB?: number | null } | null | undefined,
  item: string,
): number {
  const ceiling = promiseCeiling(order, item);
  if (!Number.isFinite(ceiling)) return ceiling;
  const it = item.toUpperCase();
  return Math.max(0, ceiling - (isItem(it) ? ospOf(order!, it) : 0));
}

/** Split one order+component's day quantities — IN DATE ORDER — into the pcs
 *  each day really owes. The earliest promise fills first; once the order's
 *  quantity is spent, the rest is a repeat and owes nothing. */
export function owedAcrossDays(qtys: readonly number[], ceiling: number): number[] {
  let need = ceiling;
  return qtys.map((q) => {
    const owed = Math.max(0, Math.min(need, q));
    need -= owed;
    return owed;
  });
}

/** Where a plan's pieces begin in an order's own run of pieces, when earlier
 *  weekly plans promised some of the same order+component: an order's pieces
 *  are promised ONE AFTER ANOTHER across the plans, the oldest plan first, so
 *  this plan's come after the `earlierOwed` the earlier plans asked for — and
 *  whatever any stage has made fills those earlier promises first. Unless the
 *  order's quantity says the plan asks AGAIN for pieces an earlier plan
 *  already asked for (earlier + this plan's ask run past the `ceiling`): then
 *  its `ask` is the LAST pieces of the order, and it reads those same pieces.
 *  A stage's figure for the plan is what it made past this start.
 *  `ask` is what the plan owes of the order (owedAcrossDays, its sum); with
 *  no ceiling nothing can be told to be asked again. */
export function promiseStart(earlierOwed: number, ask: number, ceiling: number): number {
  const earlier = Math.max(0, earlierOwed);
  if (!Number.isFinite(ceiling)) return earlier;
  return Math.max(0, Math.min(earlier, ceiling - ask));
}
