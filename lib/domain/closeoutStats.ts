// The close-out log's products: a typed product folded onto its series. Pure.

import { CLOSEOUT_PRODUCTS } from "./closeout";
import { addDaysISO, daysBetweenISO } from "./dateSlicer";

/** A series is a product name. The sheet's six come first, in the fixed order
 *  the charts colour them; any other product logged is its own series after
 *  them, under the name it was typed — a new item closed on the ERP shows up by
 *  name, not as "Other". "Other" is only a row with no product at all. */
export type CloseoutSeries = string;
export const OTHER_SERIES = "Other";

/** The products a plan carries, in the one order they are listed in: the transformers' six, then the LV panels'. */
const PRODUCT_ORDER: readonly string[] = ["Tank", "Top Cover", "Core Frame", "Cable Box", "Mono Box", "Arrester Bracket", "USS", "Skid Base", "LSS"];

/** Fold a typed product onto its series — the sheet's names however cased or
 *  abbreviated, anything else tidied to Title Case so "radiator", "Radiator "
 *  and "RADIATOR" are one series. */
export function productSeries(product: string | null | undefined): CloseoutSeries {
  const clean = (product ?? "").replace(/\s+/g, " ").trim();
  const key = clean.toLowerCase();
  if (!key) return OTHER_SERIES;
  for (const p of CLOSEOUT_PRODUCTS) if (p.toLowerCase() === key) return p;
  if (key === "enclosure" || key === "enclouser") return "Encloser";
  if (key === "cb" || key === "cable-box") return "Cable Box";
  if (key === "tc" || key === "top-cover") return "Top Cover";
  if (key === "cf" || key === "core-frame") return "Core Frame";
  if (key === "tn") return "Tank";
  // the arrester bracket is one product however the row names it: the
  // painting closing writes "Arrester", the office sheet "Arrester Bracket"
  if (key === "ar" || /^arrest[eo]r(\s*-?\s*bracket)?$/.test(key)) return "Arrester Bracket";
  return clean.split(" ").map((w) => (w.length > 3 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
}

// ---- the Closed dashboard: what was closed (marked Done), day by day ----


/** The period the dashboard reads, from its address (the date slicer's
 *  `closeoutDash` encoding): ?range=today|yesterday|7d|30d|90d|month|all, or
 *  custom with ?from=&to=. The last 30 days when the address says nothing. */
export const CLOSED_RANGES = ["today", "yesterday", "7d", "30d", "90d", "month", "all", "custom"] as const;
export type ClosedRange = (typeof CLOSED_RANGES)[number];
export interface ClosedPeriod {
  range: ClosedRange;
  /** null for "all": every closed day up to `toISO`. */
  fromISO: string | null;
  toISO: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function resolveClosedPeriod(sp: { range?: string; from?: string; to?: string }, todayISO: string): ClosedPeriod {
  if (sp.range === "custom" && ISO_DAY.test(sp.from ?? "") && ISO_DAY.test(sp.to ?? "")) {
    const [a, b] = sp.from! <= sp.to! ? [sp.from!, sp.to!] : [sp.to!, sp.from!];
    return { range: "custom", fromISO: a, toISO: b };
  }
  const range = (CLOSED_RANGES as readonly string[]).includes(sp.range ?? "") && sp.range !== "custom" ? (sp.range as ClosedRange) : "30d";
  switch (range) {
    case "all": return { range, fromISO: null, toISO: todayISO };
    case "today": return { range, fromISO: todayISO, toISO: todayISO };
    case "yesterday": { const y = addDaysISO(todayISO, -1); return { range, fromISO: y, toISO: y }; }
    case "month": return { range, fromISO: `${todayISO.slice(0, 7)}-01`, toISO: todayISO };
    default: {
      const days = range === "7d" ? 7 : range === "90d" ? 90 : 30;
      return { range, fromISO: addDaysISO(todayISO, -(days - 1)), toISO: todayISO };
    }
  }
}

/** Which day a closed row counts on: the day it was marked Done (closed),
 *  or the day it was logged on the Closed log. Closed unless the address
 *  says ?basis=logged. */
export const CLOSED_BASES = ["closed", "logged"] as const;
export type ClosedBasis = (typeof CLOSED_BASES)[number];
export const CLOSED_BASIS_LABEL: Record<ClosedBasis, string> = { closed: "Closed day", logged: "Logged day" };

export function resolveClosedBasis(sp: { basis?: string }): ClosedBasis {
  return sp.basis === "logged" ? "logged" : "closed";
}

/** The days just before the period, as many as it holds — what it is
 *  compared with. None for "All". */
export function previousPeriod(p: { fromISO: string | null; toISO: string }): { fromISO: string; toISO: string } | null {
  if (!p.fromISO) return null;
  const len = daysBetweenISO(p.fromISO, p.toISO) + 1;
  return { fromISO: addDaysISO(p.fromISO, -len), toISO: addDaysISO(p.fromISO, -1) };
}

/** A closed row as the dashboard reads it: the day it was marked Done (the
 *  factory's day), else — an old row Done before the moment was kept — the
 *  day it was logged. */
export interface ClosedRow {
  line: string;
  product: string;
  qty: number;
  /** The factory day the row counts on (see closedDayOf). */
  dayISO: string;
}

export function closedDayOf(doneDayISO: string | null | undefined, loggedISO: string, basis: ClosedBasis = "closed"): string {
  return basis === "logged" ? loggedISO : doneDayISO || loggedISO;
}

export interface ClosedProductTotal {
  series: CloseoutSeries;
  qty: number;
  rows: number;
  /** The same in the compared period; null when there is none ("All"). */
  prevQty: number | null;
  prevRows: number | null;
}

export interface ClosedDashboardData {
  period: ClosedPeriod;
  basis: ClosedBasis;
  prev: { fromISO: string; toISO: string } | null;
  /** The products closed in either period, in the colour map's order, then by name. */
  series: CloseoutSeries[];
  /** Every day of the period, oldest first, the empty ones too. */
  days: { dayISO: string; total: number; rows: number; byProduct: Record<CloseoutSeries, number> }[];
  products: ClosedProductTotal[];
  totals: { qty: number; rows: number; prevQty: number | null; prevRows: number | null; byLine: Record<string, number> };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Fold the closed rows onto the period's days and products, and the
 *  compared period's onto its products. Rows outside both are ignored. */
export function buildClosedDashboard(rows: readonly ClosedRow[], period: ClosedPeriod, basis: ClosedBasis = "closed"): ClosedDashboardData {
  const prev = previousPeriod(period);
  const inCur = (d: string) => d <= period.toISO && (!period.fromISO || d >= period.fromISO);
  const inPrev = (d: string) => !!prev && d >= prev.fromISO && d <= prev.toISO;
  const cur = rows.filter((r) => inCur(r.dayISO));
  const before = rows.filter((r) => inPrev(r.dayISO));

  // the days: the period's own, or for "All" from the first closed day
  const first = period.fromISO ?? cur.reduce<string | null>((m, r) => (m === null || r.dayISO < m ? r.dayISO : m), null);
  const dayList: string[] = [];
  if (first) for (let d = first; d <= period.toISO; d = addDaysISO(d, 1)) dayList.push(d);
  const days = new Map(dayList.map((d) => [d, { dayISO: d, total: 0, rows: 0, byProduct: {} as Record<string, number> }]));

  const prod = new Map<string, ClosedProductTotal>();
  const slot = (s: string) => {
    let p = prod.get(s);
    if (!p) prod.set(s, (p = { series: s, qty: 0, rows: 0, prevQty: prev ? 0 : null, prevRows: prev ? 0 : null }));
    return p;
  };
  const byLine: Record<string, number> = {};
  for (const r of cur) {
    const s = productSeries(r.product);
    const p = slot(s);
    p.qty += r.qty; p.rows += 1;
    const d = days.get(r.dayISO);
    if (d) { d.total += r.qty; d.rows += 1; d.byProduct[s] = (d.byProduct[s] ?? 0) + r.qty; }
    byLine[r.line] = (byLine[r.line] ?? 0) + r.qty;
  }
  for (const r of before) {
    const p = slot(productSeries(r.product));
    p.prevQty = (p.prevQty ?? 0) + r.qty; p.prevRows = (p.prevRows ?? 0) + 1;
  }

  const rank = (s: string) => { const i = PRODUCT_ORDER.indexOf(s); return i < 0 ? PRODUCT_ORDER.length : i; };
  const products = [...prod.values()]
    .map((p) => ({ ...p, qty: round(p.qty), prevQty: p.prevQty === null ? null : round(p.prevQty) }))
    .sort((a, b) => rank(a.series) - rank(b.series) || (a.series === OTHER_SERIES ? 1 : 0) - (b.series === OTHER_SERIES ? 1 : 0) || a.series.localeCompare(b.series));

  return {
    period,
    basis,
    prev,
    series: products.map((p) => p.series),
    days: [...days.values()].map((d) => ({ ...d, total: round(d.total) })),
    products,
    totals: {
      qty: round(cur.reduce((n, r) => n + r.qty, 0)),
      rows: cur.length,
      prevQty: prev ? round(before.reduce((n, r) => n + r.qty, 0)) : null,
      prevRows: prev ? before.length : null,
      byLine,
    },
  };
}
