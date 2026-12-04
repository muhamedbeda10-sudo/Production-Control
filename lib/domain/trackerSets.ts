// A transformer order counts SETS: the least of the components it needs (the
// outsourced ones counting as covered), each held at the order's quantity. The
// Plan Tracker and the daily report count by these rules.

import { ITEMS, isPaintExempt, itemEligible, ospOf, parseExcludedItems, type Item } from "./constants";
import { shownStageTotal } from "./trackerEdit";

type SetOrder = Parameters<typeof itemEligible>[1] & Parameters<typeof ospOf>[0] & { excludedItems: string | null; planQty: number };

/** Sets of a transformer order from a count per component: the MIN over the
 *  components it needs and has not marked N/A of that count plus what is
 *  outsourced, each held at the plan qty; none when it needs no component. */
export function trSetsOf(o: SetOrder, count: (item: Item) => number): number {
  const excluded = parseExcludedItems(o.excludedItems);
  let sets = Infinity;
  for (const it of ITEMS) {
    if (!itemEligible(it, o) || excluded.has(it)) continue;
    sets = Math.min(sets, shownStageTotal(count(it) + ospOf(o, it), o.planQty));
  }
  return Number.isFinite(sets) ? sets : 0;
}

/** Complete sets: the components at their final stage (Shot blast for the
 *  paint-exempt core, Painting otherwise). */
export const trCompleteOf = (o: SetOrder, total: (dept: string, item: Item) => number): number =>
  trSetsOf(o, (it) => total(isPaintExempt(it) ? "ShotBlast" : "Painting", it));
