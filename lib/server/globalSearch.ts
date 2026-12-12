import "server-only";
import { engineOrders } from "./tracking";
import { SEARCH_MIN, type SearchCode, type SearchOrder } from "@/lib/domain/globalSearch";

// The orders' side of the search that opens from anywhere
// (components/GlobalSearch.tsx, through app/api/search): the plan orders of
// every line (the Plan Tracker's own rows, the engine's) that hold the text in
// their MO, SOI, BOM — and customer, for whoever may read it — and how many
// orders carry each code that holds it. Read-only. The old app's order
// registry (MasterOrder, emptied 09-12) is not read since #417.

/** The longest text the search reads — a code or an MO is far shorter. */
const MAX_TEXT = 60;

/** `customers`: the account may read the customer of an order (it sees the
 *  Plan Tracker or the Orders Registry) — else the text is not matched on it
 *  and it is not sent. */
export async function searchRegistry(
  text: string,
  { customers }: { customers: boolean },
): Promise<{ orders: SearchOrder[]; codes: SearchCode[] }> {
  const q = text.trim().slice(0, MAX_TEXT).toLowerCase();
  if (q.length < SEARCH_MIN) return { orders: [], codes: [] };
  const has = (v: string | null) => !!v && v.toLowerCase().includes(q);
  const engine = await engineOrders().catch(() => []);
  const seen = new Set<string>();
  const orders: SearchOrder[] = engine
    .filter((o) => has(o.mo) || has(o.soi) || has(o.bom) || (customers && has(o.customer)))
    // an MO planned in two months is one order
    .filter((o) => !seen.has(o.mo) && !!seen.add(o.mo))
    .map((o) => ({ mo: o.mo, bom: o.bom, soi: o.soi, customer: customers ? o.customer : null, status: o.status, line: o.line }));
  const codes = new Map<string, SearchCode>();
  for (const o of engine) {
    if (!has(o.bom)) continue;
    const k = `${o.bom}|${o.line}|${o.status}`;
    const c = codes.get(k) ?? codes.set(k, { bom: o.bom, line: o.line, status: o.status, count: 0 }).get(k)!;
    c.count++;
  }
  return { orders, codes: [...codes.values()] };
}
