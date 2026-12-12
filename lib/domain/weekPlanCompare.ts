// The week's cutting plan against the planning department's weekly sheet (#527, ideas list item 11): per MO and
// component, what the sheet asks for the week (its oven days and the balance it carries), what the engine adds to it
// (ADR 0049 backlog), what the plan on the machines cuts, and why they differ where the app knows. The sheet side is
// the planner's own feed (lib/domain/planningFeed.ts), the plan side the Machine plan's units per order
// (completeUnits): nothing is planned or counted again here. TR only: the planner cuts transformers alone. Pure.
import { orderKey } from "./cutPlan";
import { FEED_ITEMS, isFeedItem, moKeyOf, type FeedItem, type WeeklyPlanFeed } from "./planningFeed";

/** What the plan on the machines holds of an order's component (the Machine plan's orders: `mo` "" = planned by BoM). */
export interface PlanOrderUnits { model: string; mo: string; item: string; planned: number; lastDay: string }

/** One MO's component as the two plans have it. */
export interface WeekCompareRow {
  mo: string;
  model: string;
  item: FeedItem;
  /** The sheet's units for the week: its oven days and the balance it carries. */
  sheet: number;
  /** The backlog the engine adds to the week (ADR 0049), already in the planner's feed. */
  added: number;
  /** The units the plan on the machines cuts of it (an order planned by BoM takes its share of the BoM's units). */
  planned: number;
  /** The sheet's first oven day of it, and the last cutting day of its own plan rows (ISO; "" when none, or cut by BoM). */
  firstOven: string;
  lastCut: string;
  kind: "same" | "less" | "more" | "notPlanned" | "notOnSheet";
  /** Why, where the app knows (empty when it does not). */
  why: string[];
}

/** What the app knows about a BoM and an order, for the reasons. */
export interface WeekCompareFacts {
  /** The BoMs with cut parts in the Planning library, by bomKey (the planner cuts only these). */
  libraryBoms: ReadonlySet<string>;
  /** The BoMs with no Parts Map, by bomKey (their papers are not counted by part). */
  noPartsMap: ReadonlySet<string>;
  /** Units of an MO's component cut to date on the Plan Tracker; null when it is not a TR order there. */
  cut: (mo: string, item: FeedItem) => number | null;
}

export interface WeekCompare {
  week: number;
  rows: WeekCompareRow[];
  counts: Record<WeekCompareRow["kind"], number>;
}

/** A BoM's key: trimmed, spaces collapsed, lower case (as the parts maps and the library are matched). */
export const bomKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Compares the weekly sheet (as the planner's feed) with the plan on the machines, per MO and component. */
export function compareWeekPlans(feed: WeeklyPlanFeed, plan: readonly PlanOrderUnits[], facts: WeekCompareFacts): WeekCompare {
  // the plan's units by MO + component, or by BoM + component for what it planned with no MO (orderKey, #258)
  type Planned = { mo: string; model: string; item: FeedItem; planned: number; lastDay: string };
  const byMo = new Map<string, Planned>(), byBom = new Map<string, Planned>();
  for (const p of plan) {
    const it = p.item.toUpperCase();
    if (!isFeedItem(it)) continue;
    const noMo = orderKey(p).startsWith("BOM:"), map = noMo ? byBom : byMo;
    const k = `${noMo ? bomKey(p.model) : moKeyOf(p.mo)}|${it}`;
    const was = map.get(k) ?? { mo: noMo ? "" : p.mo.trim(), model: p.model, item: it, planned: 0, lastDay: "" };
    map.set(k, { ...was, planned: was.planned + p.planned, lastDay: p.lastDay > was.lastDay ? p.lastDay : was.lastDay });
  }
  // the sheet's units by MO + component (one MO however the sheet spells it), in the sheet's order, with what the
  // plan's own rows for it cut
  type Ask = { mo: string; model: string; item: FeedItem; sheet: number; added: number; firstOven: string; planned: number; lastCut: string };
  const asks = new Map<string, Ask>();
  for (const r of feed.rows) {
    for (const it of FEED_ITEMS) {
      const k = `${moKeyOf(r.mo)}|${it}`, own = byMo.get(k);
      const a = asks.get(k) ?? { mo: r.mo.trim(), model: r.model, item: it, sheet: 0, added: 0, firstOven: "", planned: own?.planned ?? 0, lastCut: own?.lastDay ?? "" };
      for (const [d, q] of Object.entries(r.days)) if (q[it] > 0) { a.sheet += q[it]; if (!a.firstOven || d < a.firstOven) a.firstOven = d; }
      a.sheet += r.balance?.[it] ?? 0;
      a.added += (r.added ?? []).reduce((n, x) => n + x[it], 0);
      asks.set(k, a);
    }
  }
  // an order the plan cuts by its BoM (no MO) takes the BoM's units, the order needed first first (a balance before
  // any oven day); a pooled share has no cutting day of its own, so no oven-day check
  for (const a of [...asks.values()].sort((x, y) => x.firstOven.localeCompare(y.firstOven))) {
    const pool = byBom.get(`${bomKey(a.model)}|${a.item}`), short = a.sheet + a.added - a.planned;
    if (!pool || pool.planned <= 0 || short <= 0) continue;
    const take = Math.min(pool.planned, short);
    pool.planned -= take; a.planned += take;
  }
  const rows: WeekCompareRow[] = [];
  for (const a of asks.values()) {
    if (a.sheet + a.added > 0 || a.planned > 0) rows.push(rowOf(a, facts));
  }
  // what the plan cuts that the sheet does not ask this week
  for (const [k, p] of byMo) if (!asks.has(k)) rows.push(rowOf({ ...p, sheet: 0, added: 0, firstOven: "", lastCut: p.lastDay }, facts));
  for (const p of byBom.values()) if (p.planned > 0) rows.push(rowOf({ ...p, sheet: 0, added: 0, firstOven: "", lastCut: p.lastDay }, facts));
  const counts = { same: 0, less: 0, more: 0, notPlanned: 0, notOnSheet: 0 };
  for (const r of rows) counts[r.kind]++;
  return { week: feed.week, rows, counts };
}

function rowOf(a: Omit<WeekCompareRow, "kind" | "why">, facts: WeekCompareFacts): WeekCompareRow {
  const r: Omit<WeekCompareRow, "kind" | "why"> = { mo: a.mo, model: a.model, item: a.item, sheet: a.sheet, added: a.added, planned: a.planned, firstOven: a.firstOven, lastCut: a.lastCut };
  const asked = r.sheet + r.added;
  const kind: WeekCompareRow["kind"] = r.planned === asked ? "same" : r.planned === 0 ? "notPlanned" : asked === 0 ? "notOnSheet" : r.planned < asked ? "less" : "more";
  const why: string[] = [];
  const bom = bomKey(r.model);
  if (kind === "notPlanned" || kind === "less") {
    if (!facts.libraryBoms.has(bom)) why.push("its BoM has no cut parts in the Planning library, so the planner cannot cut it");
    const cut = r.mo ? facts.cut(r.mo, r.item) : null;
    if (cut) why.push(`${cut} already cut to date on the Plan Tracker (the planner plans only what is left)`);
  }
  if (kind === "notOnSheet") why.push("not on this week's sheet: backlog the planner carries, or cut ahead of a later week");
  if (r.added > 0) why.push(`${r.added} of what is asked is backlog the app adds from earlier weeks (ADR 0049)`);
  if (r.lastCut && r.firstOven && r.lastCut >= r.firstOven) why.push(`cut on ${r.lastCut}, not before its first oven day ${r.firstOven}`);
  if (r.mo && facts.noPartsMap.has(bom)) why.push("its BoM has no Parts Map, so its cutting papers by Parts # are not counted");
  return { ...r, kind, why };
}
