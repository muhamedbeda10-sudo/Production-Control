// CONSUMABLES — the tab's items view: one row per item, what went out of it
// in the period, and where its limits stand — the window that holds the
// period's last day, as the dashboard counts. Pure and tested; the page
// (app/consumables/page.tsx) feeds it the period's hand-outs, the catalogue
// and the limits' standings.

import { ALL_DEPARTMENTS, PERIOD_LABEL, round3, type LimitBasis, type LimitPeriod } from "./consumableLimits";
import { NEAR_RATIO } from "./consumableMonthly";

export interface ItemsEntry {
  id: number;
  itemId: number | null;
  item: string;
  qty: number;
  uom: string | null;
  department: string;
}

export interface ItemsCatalogueItem {
  id: number;
  name: string;
  code: string | null;
  uom: string;
  active: boolean;
  limits: { id: number; qty: number; period: LimitPeriod; basis: LimitBasis; departments: typeof ALL_DEPARTMENTS | readonly string[]; departmentsLabel: string }[];
}

export interface ItemsStanding {
  windowLabel: string;
  used: number;
  limit: number;
  /** The fullest department (or the pool): used / limit. */
  worstRatio: number;
  /** Departments (or the pool) past their number. */
  over: number;
  /** An each-department or per-worker limit: every department's own, fullest first. */
  departments?: readonly { department?: string; label: string; used: number; limit: number }[];
}

/** over: past a limit · near: NEAR_RATIO of one or more · ok: within ·
 *  idle: limited, nothing drawn in the window · none: no limit counts it. */
export type ItemStatus = "over" | "near" | "ok" | "idle" | "none";
export const ITEM_STATUSES: readonly ItemStatus[] = ["over", "near", "ok", "idle", "none"];
export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = { over: "Over", near: "Close", ok: "Within", idle: "Not used", none: "No limit" };

export interface ItemRow {
  /** The catalogue item's id, or "n:<name>" for an item not in the catalogue. */
  key: string;
  itemId: number | null;
  name: string;
  code: string | null;
  uom: string | null;
  /** In the period. */
  handOuts: number;
  qty: number;
  departments: number;
  /** The period's hand-outs of it, for its popup. */
  entryIds: number[];
  /** The limits that count it (an active catalogue item's). */
  limits: number;
  /** The limit that reads fullest, where it stands in its window — for a
   *  limit every department has its own of, the fullest department's figures
   *  (`scope` names it), so the bar and the figures say the same. */
  worst: {
    used: number; limit: number; ratio: number; windowLabel: string; over: number;
    /** "1 PC every 3 months", "8 PC per worker a month". */
    text: string;
    /** Whom it covers: "All departments", "Welding TX", "8 departments". */
    covers: string;
    /** The departments in full, when `covers` counts them. */
    coversTitle: string | null;
    /** The fullest department of a split limit; null for a shared one. */
    scope: string | null;
  } | null;
  status: ItemStatus;
}

export const itemKey = (itemId: number | null, name: string) => (itemId !== null ? String(itemId) : `n:${name.trim().toLowerCase()}`);

export function statusOf(worst: ItemRow["worst"] | null, limited: boolean): ItemStatus {
  if (!limited || !worst) return "none";
  if (worst.over > 0 || worst.ratio > 1 + 1e-9) return "over";
  if (worst.ratio >= NEAR_RATIO) return "near";
  return worst.used > 0 ? "ok" : "idle";
}

const RANK: Record<ItemStatus, number> = { over: 0, near: 1, ok: 2, none: 3, idle: 4 };

/**
 * A row per item: every item handed out in the period, and every active
 * catalogue item with a limit (so a limit can be read and set though nothing
 * went out of it) — the fullest first.
 */
export function buildItemRows(
  entries: readonly ItemsEntry[],
  catalogue: readonly ItemsCatalogueItem[],
  standings: Readonly<Record<number, ItemsStanding>>,
): ItemRow[] {
  const byKey = new Map<string, { itemId: number | null; name: string; uom: string | null; ids: number[]; qty: number; depts: Set<string> }>();
  for (const e of entries) {
    const k = itemKey(e.itemId, e.item);
    const cur = byKey.get(k) ?? { itemId: e.itemId, name: e.item, uom: e.uom, ids: [], qty: 0, depts: new Set<string>() };
    cur.ids.push(e.id);
    cur.qty = round3(cur.qty + e.qty);
    cur.depts.add(e.department);
    byKey.set(k, cur);
  }
  const catOf = new Map(catalogue.map((c) => [c.id, c]));
  for (const c of catalogue) {
    if (c.active && c.limits.length > 0 && !byKey.has(String(c.id))) byKey.set(String(c.id), { itemId: c.id, name: c.name, uom: c.uom, ids: [], qty: 0, depts: new Set() });
  }

  const rows: ItemRow[] = [];
  for (const [key, g] of byKey) {
    const c = g.itemId !== null ? catOf.get(g.itemId) : undefined;
    const limits = c && c.active ? c.limits : [];
    let worst: ItemRow["worst"] = null;
    for (const l of limits) {
      const s = standings[l.id];
      const ratio = s ? s.worstRatio : 0;
      if (worst && ratio <= worst.ratio) continue;
      const fullest = s?.departments?.[0];
      const many = l.departments !== ALL_DEPARTMENTS && l.departments.length > 2;
      worst = {
        used: fullest?.used ?? s?.used ?? 0, limit: fullest?.limit ?? s?.limit ?? l.qty, ratio, windowLabel: s?.windowLabel ?? "", over: s?.over ?? 0,
        text: `${l.qty} ${c!.uom}${l.basis === "person" ? " per worker" : ""} ${PERIOD_LABEL[l.period]}`,
        covers: l.departments === ALL_DEPARTMENTS ? `All departments${l.basis === "each" ? ", each" : ""}`
          : many ? `${l.departments.length} departments${l.basis === "pool" ? ", shared" : ""}` : `${l.departmentsLabel}${l.basis === "pool" && l.departments.length > 1 ? ", shared" : ""}`,
        coversTitle: many ? l.departmentsLabel : null,
        scope: fullest ? fullest.label : null,
      };
    }
    rows.push({
      key, itemId: g.itemId, name: c?.name ?? g.name, code: c?.code ?? null, uom: c?.uom ?? g.uom,
      handOuts: g.ids.length, qty: g.qty, departments: g.depts.size, entryIds: g.ids,
      limits: limits.length, worst, status: statusOf(worst, limits.length > 0),
    });
  }
  return rows.sort((a, b) => RANK[a.status] - RANK[b.status] || (b.worst?.ratio ?? 0) - (a.worst?.ratio ?? 0) || b.handOuts - a.handOuts || a.name.localeCompare(b.name));
}

/** The cards over the table — the counts, and the items named on them. */
export function itemsSummary(rows: readonly ItemRow[]): {
  handedOut: number; handOuts: number; over: number; near: number; within: number; noLimit: number;
  overNames: string[]; nearNames: string[];
} {
  const out = rows.filter((r) => r.handOuts > 0);
  const named = (st: ItemStatus) => rows.filter((r) => r.status === st).map((r) => r.name);
  return {
    handedOut: out.length,
    handOuts: out.reduce((n, r) => n + r.handOuts, 0),
    over: rows.filter((r) => r.status === "over").length,
    near: rows.filter((r) => r.status === "near").length,
    within: rows.filter((r) => r.status === "ok").length,
    noLimit: out.filter((r) => r.status === "none").length,
    overNames: named("over"),
    nearNames: named("near"),
  };
}

// ---------------------------------------------------------------- trend

/**
 * What went out of each item month by month — the months given, oldest
 * first — keyed as the rows are (itemKey): the sparkline beside a row.
 */
export function itemTrend(uses: readonly { itemId: number | null; item: string; qty: number; month: string }[], months: readonly string[]): Record<string, number[]> {
  const at = new Map(months.map((m, i) => [m, i]));
  const out: Record<string, number[]> = {};
  for (const u of uses) {
    const i = at.get(u.month);
    if (i === undefined) continue;
    const k = itemKey(u.itemId, u.item);
    const row = (out[k] ??= months.map(() => 0));
    row[i] = round3(row[i] + u.qty);
  }
  return out;
}

/** The last month against the average of the ones before it: +0.4 is 40% more; null when there is nothing before.
 *  `lastShare`: how much of the last month has run (a month still running is
 *  set against the months before at its pace, not as if it were over). */
export function trendChange(values: readonly number[], lastShare = 1): number | null {
  if (values.length < 2) return null;
  const before = values.slice(0, -1);
  const avg = before.reduce((n, v) => n + v, 0) / before.length;
  const share = Math.min(1, Math.max(lastShare, 1 / 31));
  return avg > 0 ? values.at(-1)! / share / avg - 1 : null;
}

// ---------------------------------------------------------------- departments

export interface DepartmentRow {
  department: string;
  label: string;
  handOuts: number;
  items: number;
  entryIds: number[];
  /** The limits each department has its own of (each department, per worker)
   *  that cover it: how many, and the fullest one — a shared limit is the
   *  departments' together and is read on the items. */
  limits: number;
  over: number;
  worst: { item: string; used: number; limit: number; ratio: number } | null;
  status: ItemStatus;
}

/** A row per department the month's hand-outs went to, the fullest first. */
export function buildDepartmentRows(
  entries: readonly (ItemsEntry & { departmentLabel: string })[],
  catalogue: readonly ItemsCatalogueItem[],
  standings: Readonly<Record<number, ItemsStanding>>,
): DepartmentRow[] {
  const by = new Map<string, { label: string; ids: number[]; items: Set<string> }>();
  for (const e of entries) {
    const cur = by.get(e.department) ?? { label: e.departmentLabel, ids: [], items: new Set<string>() };
    cur.ids.push(e.id);
    cur.items.add(itemKey(e.itemId, e.item));
    by.set(e.department, cur);
  }
  const rows: DepartmentRow[] = [];
  for (const [department, g] of by) {
    let limits = 0;
    let over = 0;
    let worst: DepartmentRow["worst"] = null;
    for (const c of catalogue) {
      if (!c.active) continue;
      for (const l of c.limits) {
        const st = standings[l.id];
        // its own: an each-department / per-worker limit's share of it, or a limit set on it alone
        const d = st?.departments?.find((x) => x.department === department)
          ?? (st && l.departments !== ALL_DEPARTMENTS && l.departments.length === 1 && l.departments[0] === department ? { used: st.used, limit: st.limit } : undefined);
        if (!d) continue;
        limits += 1;
        const ratio = d.limit > 0 ? d.used / d.limit : 0;
        if (d.used > d.limit + 1e-9) over += 1;
        if (!worst || ratio > worst.ratio) worst = { item: c.name, used: d.used, limit: d.limit, ratio };
      }
    }
    const status: ItemStatus = !worst ? "none" : over > 0 ? "over" : worst.ratio >= NEAR_RATIO ? "near" : worst.used > 0 ? "ok" : "idle";
    rows.push({ department, label: g.label, handOuts: g.ids.length, items: g.items.size, entryIds: g.ids, limits, over, worst, status });
  }
  return rows.sort((a, b) => RANK[a.status] - RANK[b.status] || b.over - a.over || (b.worst?.ratio ?? 0) - (a.worst?.ratio ?? 0) || b.handOuts - a.handOuts || a.label.localeCompare(b.label));
}
