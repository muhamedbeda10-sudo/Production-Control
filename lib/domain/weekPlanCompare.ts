// The week's cutting plan against the planning department's weekly sheet (#527, ideas list item 11): per MO and
// component, what the sheet asks for the week (its oven days and the balance it carries), what the engine adds to it
// (ADR 0049 backlog), what the plan on the machines cuts, and why they differ where the app knows. The sheet side is
// the planner's own feed (lib/domain/planningFeed.ts), the plan side the Machine plan's units per order
// (completeUnits): nothing is planned or counted again here. TR only: the planner cuts transformers alone. Pure.
import { FEED_ITEMS, type FeedItem, type WeeklyPlanFeed } from "./planningFeed";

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
  /** The sheet's first oven day of it, and the plan's last cutting day (ISO; "" when none). */
  firstOven: string;
  lastCut: string;
  kind: "same" | "less" | "more" | "notPlanned" | "notOnSheet";
  /** Why, where the app knows (empty when it does not). */
  why: string[];
}

/** What the app knows about a BoM and an order, for the reasons. */
export interface WeekCompareFacts {
  /** The BoMs with cut parts in the Planning library, lower case (the planner cuts only these). */
  libraryBoms: ReadonlySet<string>;
  /** The BoMs with no Parts Map, lower case (their papers are not counted by part). */
  noPartsMap: ReadonlySet<string>;
  /** Units of an MO's component cut to date on the Plan Tracker; null when it is not a TR order there. */
  cut: (mo: string, item: FeedItem) => number | null;
}

export interface WeekCompare {
  week: number;
  rows: WeekCompareRow[];
  counts: Record<WeekCompareRow["kind"], number>;
}

const key = (s: string) => s.trim().toUpperCase();
const lc = (s: string) => s.trim().toLowerCase();
const isFeedItem = (s: string): s is FeedItem => (FEED_ITEMS as readonly string[]).includes(s.toUpperCase());

/** Compares the weekly sheet (as the planner's feed) with the plan on the machines, per MO and component. */
export function compareWeekPlans(feed: WeeklyPlanFeed, plan: readonly PlanOrderUnits[], facts: WeekCompareFacts): WeekCompare {
  // the plan's units by MO + component, and by BoM + component for what it planned with no MO
  const byMo = new Map<string, { planned: number; lastDay: string; model: string }>(), byBom = new Map<string, { left: number; lastDay: string }>();
  for (const p of plan) {
    if (!isFeedItem(p.item)) continue;
    const it = p.item.toUpperCase(), mo = p.mo.trim();
    const map = mo && mo !== "-" ? byMo : null;
    const k = map ? `${key(mo)}|${it}` : `${lc(p.model)}|${it}`;
    if (map) {
      const was = map.get(k);
      map.set(k, { planned: (was?.planned ?? 0) + p.planned, lastDay: [was?.lastDay ?? "", p.lastDay].sort().at(-1)!, model: p.model });
    } else {
      const was = byBom.get(k);
      byBom.set(k, { left: (was?.left ?? 0) + p.planned, lastDay: [was?.lastDay ?? "", p.lastDay].sort().at(-1)! });
    }
  }
  const rows: WeekCompareRow[] = [];
  const seen = new Set<string>();
  for (const r of feed.rows) {
    for (const it of FEED_ITEMS) {
      const days = Object.entries(r.days).filter(([, q]) => q[it] > 0).map(([d]) => d).sort();
      const sheet = days.reduce((n, d) => n + r.days[d][it], 0) + (r.balance?.[it] ?? 0);
      const added = (r.added ?? []).reduce((n, a) => n + a[it], 0);
      const k = `${key(r.mo)}|${it}`;
      const own = byMo.get(k);
      let planned = own?.planned ?? 0, lastCut = own?.lastDay ?? "";
      // an order the plan cuts by its BoM (no MO) takes the BoM's units in the sheet's order
      const pool = byBom.get(`${lc(r.model)}|${it}`);
      if (pool && pool.left > 0 && planned < sheet + added) {
        const take = Math.min(pool.left, sheet + added - planned);
        pool.left -= take; planned += take; lastCut = [lastCut, pool.lastDay].sort().at(-1)!;
      }
      if (sheet + added === 0 && planned === 0) continue;
      seen.add(k);
      rows.push(rowOf({ mo: r.mo, model: r.model, item: it, sheet, added, planned, firstOven: days[0] ?? "", lastCut }, facts));
    }
  }
  // what the plan cuts that the sheet does not ask this week
  for (const [k, p] of byMo) {
    if (seen.has(k)) continue;
    const [mo, it] = k.split("|") as [string, FeedItem];
    rows.push(rowOf({ mo, model: p.model, item: it, sheet: 0, added: 0, planned: p.planned, firstOven: "", lastCut: p.lastDay }, facts));
  }
  for (const [k, p] of byBom) {
    if (p.left <= 0) continue;
    const [model, it] = k.split("|") as [string, FeedItem];
    rows.push(rowOf({ mo: "", model, item: it, sheet: 0, added: 0, planned: p.left, firstOven: "", lastCut: p.lastDay }, facts));
  }
  const counts = { same: 0, less: 0, more: 0, notPlanned: 0, notOnSheet: 0 };
  for (const r of rows) counts[r.kind]++;
  return { week: feed.week, rows, counts };
}

function rowOf(r: Omit<WeekCompareRow, "kind" | "why">, facts: WeekCompareFacts): WeekCompareRow {
  const asked = r.sheet + r.added;
  const kind: WeekCompareRow["kind"] = r.planned === asked ? "same" : r.planned === 0 ? "notPlanned" : asked === 0 ? "notOnSheet" : r.planned < asked ? "less" : "more";
  const why: string[] = [];
  const bom = lc(r.model);
  if (kind === "notPlanned" || kind === "less") {
    if (!facts.libraryBoms.has(bom)) why.push("its BoM has no cut parts in the Planning library, so the planner cannot cut it");
    const cut = r.mo ? facts.cut(r.mo, r.item) : null;
    if (cut) why.push(`${cut} already cut to date on the Plan Tracker (the planner plans only what is left)`);
  }
  if ((kind === "more" || kind === "notOnSheet") && r.added > 0) why.push(`${r.added} is backlog earlier weekly sheets dated and the app adds (ADR 0049)`);
  if (kind === "notOnSheet") why.push("not on this week's sheet: backlog the planner carries, or cut ahead of a later week");
  if (r.added > 0 && kind !== "more" && kind !== "notOnSheet") why.push(`${r.added} of it is backlog the app adds from earlier weeks (ADR 0049)`);
  if (r.lastCut && r.firstOven && r.lastCut >= r.firstOven) why.push(`cut on ${r.lastCut}, not before its first oven day ${r.firstOven}`);
  if (r.mo && facts.noPartsMap.has(bom)) why.push("its BoM has no Parts Map, so its cutting papers by Parts # are not counted");
  return { ...r, kind, why };
}
