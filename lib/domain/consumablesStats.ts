// The consumables helpers the dashboard (lib/domain/consumablesDecisions.ts)
// and the Material dashboard share, and the by-item summary the AI's
// consumables_summary sheet reads (lib/server/consumables.ts,
// getConsumablesDashboard). Pure, tested.
//
// Items are free text, so the same thing typed twice in different case or
// spacing is one item here, named the way it was typed most often. Quantities
// are only ever added up within one item — the store hands out kilos of wire
// and pairs of gloves, and a grand total across items would mean nothing.

import { round3 } from "./consumableLimits";
import { cleanText } from "./consumables";

export interface StatsRow {
  item: string;
  qty: number;
  department: string;
}

/** `workers`: the departments it went to — a hand-out is its department's,
 *  so a group of a department counts once, not once per man. */
export interface ItemStat { item: string; issues: number; qty: number; workers: number }

const fold = (s: string) => cleanText(s).toLowerCase();

/** The commonest way a name was written — the first, alphabetically, on a tie. */
export function commonestSpelling(names: Iterable<string>): string {
  const n = new Map<string, number>();
  for (const x of names) n.set(x.trim(), (n.get(x.trim()) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
}

/** The period's hand-outs item by item, the most handed out first. */
export function consumablesStats(rows: readonly StatsRow[]): ItemStat[] {
  // grouped by the folded name, shown in the commonest spelling
  const agg = new Map<string, { names: string[]; issues: number; qty: number; departments: Set<string> }>();
  for (const r of rows) {
    const k = fold(r.item);
    const a = agg.get(k) ?? { names: [], issues: 0, qty: 0, departments: new Set<string>() };
    a.names.push(r.item);
    a.issues += 1;
    a.qty += r.qty;
    a.departments.add(r.department);
    agg.set(k, a);
  }
  return [...agg.values()]
    .map((a) => ({ item: commonestSpelling(a.names), issues: a.issues, qty: round3(a.qty), workers: a.departments.size }))
    .sort((a, b) => b.issues - a.issues || b.qty - a.qty || a.item.localeCompare(b.item));
}
