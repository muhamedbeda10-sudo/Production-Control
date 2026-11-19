// Close-out dashboard — pure aggregation of the close-out log by day and product.
// The server fetches the rows; this module turns them into what the charts
// and the table draw, so the numbers can be tested without a database.

import { PRODUCT_ORDER } from "@/lib/domain/productColors";
import { parseISODate, toISODate } from "./dates";
import { isDoneStatus, CLOSEOUT_PRODUCTS } from "./closeout";

/** A series is a product name. The sheet's six come first, in the fixed order
 *  the charts colour them; any other product logged is its own series after
 *  them, under the name it was typed — a new item closed on the ERP shows up by
 *  name, not as "Other". "Other" is only a row with no product at all. */
export type CloseoutSeries = string;
export const KNOWN_SERIES: readonly CloseoutSeries[] = CLOSEOUT_PRODUCTS;
export const OTHER_SERIES = "Other";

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

/** The order series are drawn in: the sheet's products first (fixed), then the
 *  rest by quantity, then name — so a new product's colour is stable within a
 *  period and the biggest newcomer sits nearest the known ones. */
export function orderSeries(totals: ReadonlyMap<CloseoutSeries, { qty: number }>): CloseoutSeries[] {
  // the colour map's products first, in ITS order (the order its colours are
  // checked for telling neighbours apart in), then the sheet's other known
  // names, then anything else by quantity, "Other" last
  const mapped = PRODUCT_ORDER.filter((s) => totals.has(s));
  const known = KNOWN_SERIES.filter((s) => totals.has(s) && !mapped.includes(s as (typeof PRODUCT_ORDER)[number]));
  const listed = new Set<string>([...mapped, ...known]);
  const rest = [...totals.keys()]
    .filter((s) => !listed.has(s) && s !== OTHER_SERIES)
    .sort((a, b) => totals.get(b)!.qty - totals.get(a)!.qty || a.localeCompare(b));
  return [...mapped, ...known, ...rest, ...(totals.has(OTHER_SERIES) ? [OTHER_SERIES] : [])];
}

export const CLOSEOUT_RANGES = ["today", "yesterday", "7d", "30d", "90d", "month", "all"] as const;
export type CloseoutRange = (typeof CLOSEOUT_RANGES)[number];
/** A preset, or a from/to typed by hand. */
export type CloseoutRangeKey = CloseoutRange | "custom";

/** Which day a row is counted on: the day it was logged, or the day its
 *  status went to Done. The charts, cards and table follow the basis; the
 *  other measure is kept beside it per day. */
export const CLOSEOUT_BASES = ["closed", "logged"] as const;
export type CloseoutBasis = (typeof CLOSEOUT_BASES)[number];
export const CLOSEOUT_BASIS_LABEL: Record<CloseoutBasis, string> = { closed: "Closed day", logged: "Logged day" };

/** Read the basis from the URL — closings by default: that is what the planner watches. */
export function resolveBasis(sp: { basis?: string }): CloseoutBasis {
  return sp.basis === "logged" ? "logged" : "closed";
}

/** The days a dashboard covers: [from, to] inclusive ISO dates; `null` from = unbounded. */
export interface CloseoutPeriod {
  range: CloseoutRangeKey;
  fromISO: string | null;
  toISO: string;
}

const isISO = (s: string | undefined): s is string => /^\d{4}-\d{2}-\d{2}$/.test(s ?? "");

function utcToday(today: Date): Date {
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
}

/** Read the period from the URL: a preset (`range=30d`, the default) or
 *  `range=custom&from=…&to=…`. A custom period with a bad or missing date
 *  falls back to the last 30 days; from/to the wrong way round are swapped. */
export function resolvePeriod(sp: { range?: string; from?: string; to?: string }, today: Date = new Date()): CloseoutPeriod {
  const t = utcToday(today);
  const toISO = toISODate(t);
  if (sp.range === "custom" && isISO(sp.from) && isISO(sp.to)) {
    const [a, b] = sp.from <= sp.to ? [sp.from, sp.to] : [sp.to, sp.from];
    return { range: "custom", fromISO: a, toISO: b };
  }
  const range: CloseoutRange = (CLOSEOUT_RANGES as readonly string[]).includes(sp.range ?? "") ? (sp.range as CloseoutRange) : "30d";
  if (range === "all") return { range, fromISO: null, toISO };
  if (range === "today") return { range, fromISO: toISO, toISO };
  if (range === "yesterday") {
    const y = toISODate(new Date(t.getTime() - 86_400_000));
    return { range, fromISO: y, toISO: y };
  }
  if (range === "month") return { range, fromISO: toISODate(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1))), toISO };
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  return { range, fromISO: toISODate(new Date(t.getTime() - (days - 1) * 86_400_000)), toISO };
}

/** What the period is compared with. */
export const CLOSEOUT_COMPARES = ["prev", "lastMonth", "lastWeek", "lastYear", "none"] as const;
export type CloseoutCompare = (typeof CLOSEOUT_COMPARES)[number];
export const CLOSEOUT_COMPARE_LABEL: Record<CloseoutCompare, string> = {
  prev: "The days just before",
  lastMonth: "Same days last month",
  lastWeek: "Same days last week",
  lastYear: "Same days last year",
  none: "No comparison",
};

export function resolveCompare(sp: { compare?: string }): CloseoutCompare {
  return (CLOSEOUT_COMPARES as readonly string[]).includes(sp.compare ?? "") ? (sp.compare as CloseoutCompare) : "prev";
}

/** A day moved back by whole months, kept inside the month it lands in
 *  (31 Mar a month back is 28/29 Feb). */
function monthsBack(iso: string, months: number): string {
  const d = parseISODate(iso)!;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() - months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return toISODate(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last))));
}

/** The window the period is compared with: the days just before it (as many),
 *  the same days a week / a month / a year earlier, or none. None for an
 *  unbounded period. */
export function comparePeriod(p: CloseoutPeriod, mode: CloseoutCompare = "prev"): { fromISO: string; toISO: string } | null {
  if (!p.fromISO || mode === "none") return null;
  if (mode === "prev") return previousPeriod(p);
  if (mode === "lastWeek") {
    const back = (iso: string) => toISODate(new Date(parseISODate(iso)!.getTime() - 7 * 86_400_000));
    return { fromISO: back(p.fromISO), toISO: back(p.toISO) };
  }
  const n = mode === "lastMonth" ? 1 : 12;
  return { fromISO: monthsBack(p.fromISO, n), toISO: monthsBack(p.toISO, n) };
}

/** The same number of days immediately before the period — what "vs previous
 *  period" compares against. None for an unbounded period. */
export function previousPeriod(p: CloseoutPeriod): { fromISO: string; toISO: string } | null {
  if (!p.fromISO) return null;
  const from = parseISODate(p.fromISO)!;
  const to = parseISODate(p.toISO)!;
  const span = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  return {
    fromISO: toISODate(new Date(from.getTime() - span * 86_400_000)),
    toISO: toISODate(new Date(from.getTime() - 86_400_000)),
  };
}

/** How a period reads in a title: "9 Aug – 7 Sep 2026", or "up to 7 Sep 2026". */
export function periodLabel(p: CloseoutPeriod): string {
  const to = parseISODate(p.toISO)!;
  const year = to.getUTCFullYear();
  if (!p.fromISO) return `up to ${shortDayLabel(p.toISO)} ${year}`;
  const from = parseISODate(p.fromISO)!;
  const fy = from.getUTCFullYear();
  return fy === year ? `${shortDayLabel(p.fromISO)} – ${shortDayLabel(p.toISO)} ${year}` : `${shortDayLabel(p.fromISO)} ${fy} – ${shortDayLabel(p.toISO)} ${year}`;
}

export interface CloseoutStatRow {
  /** The day the row was logged. */
  dateISO: string;
  product: string;
  qty: number;
  status: string;
  /** The row's BOM, the way the log shows it (see closeoutRowBom): from the
   *  closing, else the SOI's order, else the FG code's suffix — "" when none
   *  is known. Absent on rows built before the dashboard could filter by it. */
  bom?: string;
  /** The day its status was moved to Done — the day the close counts on.
   *  Null (or absent) while it is not done. */
  doneISO?: string | null;
}

/** One BOM the dashboard can be narrowed to, and what it holds. */
export interface CloseoutBomOption {
  bom: string;
  rows: number;
  qty: number;
}

/** Does this row belong to the BOM the dashboard is narrowed to? `null` is
 *  every BOM; `""` is the rows with no known BOM. */
export function matchesBom(r: CloseoutStatRow, bom: string | null): boolean {
  return bom === null || (r.bom ?? "").trim().toUpperCase() === bom;
}

/** Read the BOM from the URL: absent or "all" is every BOM, "none" the rows
 *  with no known BOM, anything else that BOM. */
export function resolveBom(sp: { bom?: string }): string | null {
  const raw = (sp.bom ?? "").trim();
  if (!raw || raw.toLowerCase() === "all") return null;
  if (raw.toLowerCase() === "none") return "";
  return raw.toUpperCase();
}

/** Does this row belong to the product the dashboard is narrowed to?
 *  `null` is every product. Rows are matched on their series, so "cb" and
 *  "Cable Box" are one product here as they are on the cards. */
export function matchesProduct(r: CloseoutStatRow, product: CloseoutSeries | null): boolean {
  return product === null || productSeries(r.product) === product;
}

/** Read the product from the URL: absent (or blank) is every product,
 *  anything else the series that name folds onto (`product=cb` is the Cable
 *  Box). No "all" word: a product may be called anything, and the cards
 *  clear the narrowing by dropping the parameter. */
export function resolveProduct(sp: { product?: string }): CloseoutSeries | null {
  const raw = (sp.product ?? "").trim();
  return raw ? productSeries(raw) : null;
}

/** The BOM picker's options: every BOM counted in the period on the basis,
 *  by name, with the rows with no known BOM last. Built from the whole
 *  period so narrowing to one BOM never empties the list it was chosen from. */
export function bomOptions(rows: readonly CloseoutStatRow[], window: { fromISO: string | null; toISO: string }, basis: CloseoutBasis): CloseoutBomOption[] {
  const acc = new Map<string, CloseoutBomOption>();
  for (const r of rows) {
    const day = basisDay(r, basis);
    if (!day || !inWindow(day, window)) continue;
    const bom = (r.bom ?? "").trim().toUpperCase();
    let o = acc.get(bom);
    if (!o) acc.set(bom, (o = { bom, rows: 0, qty: 0 }));
    o.rows += 1;
    o.qty += r.qty;
  }
  return [...acc.values()].sort((a, b) => (a.bom === "" ? 1 : 0) - (b.bom === "" ? 1 : 0) || a.bom.localeCompare(b.bom));
}

export interface CloseoutDayPoint {
  dateISO: string;
  /** Short axis label, e.g. "6 Sep". */
  label: string;
  /** On the basis: logged that day, or closed that day. */
  qty: number;
  rows: number;
  bySeries: Record<CloseoutSeries, number>;
  /** Logged that day. */
  loggedQty: number;
  loggedRows: number;
  /** Closed that day (status moved to Done), whatever day the rows were logged. */
  doneQty: number;
  doneRows: number;
}

export interface CloseoutSeriesTotal {
  series: CloseoutSeries;
  qty: number;
  rows: number;
  /** Share of the period's quantity, 0–100. */
  share: number;
  /** The same product's quantity in the previous period; null when there is none to compare. */
  prevQty: number | null;
}

/** A product's card: its figures over the whole period (on the BOM alone,
 *  whatever product is chosen) and its quantity on each of `days`, so the
 *  card holds still while the charts below narrow. */
export interface CloseoutProductCard extends CloseoutSeriesTotal {
  /** The product's quantity on the basis, one number per entry of `days`. */
  daily: number[];
}

export interface CloseoutDashboardData {
  period: CloseoutPeriod;
  basis: CloseoutBasis;
  /** The BOM everything below is narrowed to — null when it is all of them. */
  bom: string | null;
  /** Every BOM the period holds, whatever the narrowing — the picker. */
  boms: CloseoutBomOption[];
  /** The product everything below is narrowed to — null when it is all of them. */
  product: CloseoutSeries | null;
  /** Every product the period holds (on the BOM narrowing alone), in drawing
   *  order — the cards. Narrowing to one product never hides the others, so
   *  the cards stay the way back; the same figures as `totals` when none is
   *  chosen. */
  products: CloseoutProductCard[];
  /** The comparison window, when the period is bounded. */
  previous: { fromISO: string; toISO: string } | null;
  /** What the period is compared with. */
  compare: CloseoutCompare;
  /** Every product counted in the period on the basis, in drawing order —
   *  every day point carries a number for each of these. */
  series: CloseoutSeries[];
  days: CloseoutDayPoint[];
  totals: CloseoutSeriesTotal[];
  kpi: {
    /** On the basis, in the period. */
    qty: number;
    rows: number;
    /** Logged in the period. */
    loggedQty: number;
    loggedRows: number;
    /** Closed in the period — rows whose Done day falls in it, logged whenever. */
    doneQty: number;
    doneRows: number;
    /** Of the rows logged in the period, how many are Done by now. */
    doneNowRows: number;
    /** Days with at least one row on the basis. */
    activeDays: number;
    /** Mean qty per active day. */
    qtyPerActiveDay: number;
    /** The previous period's quantity and rows on the basis; null when there is none. */
    prevQty: number | null;
    prevRows: number | null;
  };
}

/** Signed change from `prev` to `cur` as a percentage, or null when there is nothing to compare. */
export function pctChange(cur: number, prev: number | null): number | null {
  if (prev === null) return null;
  if (prev === 0) return cur === 0 ? 0 : null;
  return Math.round(((cur - prev) / prev) * 100);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDayLabel(dateISO: string): string {
  const d = parseISODate(dateISO);
  if (!d) return dateISO;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

function emptySeries(series: readonly CloseoutSeries[]): Record<CloseoutSeries, number> {
  return Object.fromEntries(series.map((s) => [s, 0]));
}

/** Gaps are filled with zero days so a quiet day shows as quiet, not missing —
 *  up to this many days; past it (long "all time" spans) only logged days show. */
const FILL_GAPS_UP_TO = 120;

const inWindow = (iso: string, w: { fromISO: string | null; toISO: string }) => (w.fromISO === null || iso >= w.fromISO) && iso <= w.toISO;

/** A void line: a row cancelled — its daily-log record deleted or corrected
 *  to nothing, or called off by hand, however the status spells it. It was
 *  never logged work: counted as logged it kept the logged figure ahead of
 *  the closed one even when every real row was closed. The dashboard's
 *  figures and its insights (closeoutInsights) leave it out alike. */
export const isVoidRow = (r: { status: string }) => /cancel/i.test(r.status);

/** The day a row counts on for a basis; null when it does not count at all:
 *  not Done, on the closed basis — and void (isVoidRow), on either. */
function basisDay(r: CloseoutStatRow, basis: CloseoutBasis): string | null {
  if (basis === "logged") return isVoidRow(r) ? null : r.dateISO;
  return r.doneISO && isDoneStatus(r.status) ? r.doneISO : null;
}

interface Tally {
  byDay: Map<string, { qty: number; rows: number; bySeries: Record<CloseoutSeries, number> }>;
  totals: Map<CloseoutSeries, { qty: number; rows: number }>;
  qty: number;
  rows: number;
}

/** Sum the rows that fall in the window on the basis, per day and per product. */
function tally(rows: readonly CloseoutStatRow[], window: { fromISO: string | null; toISO: string }, basis: CloseoutBasis): Tally {
  const t: Tally = { byDay: new Map(), totals: new Map(), qty: 0, rows: 0 };
  for (const r of rows) {
    const day = basisDay(r, basis);
    if (!day || !inWindow(day, window)) continue;
    const s = productSeries(r.product);
    let d = t.byDay.get(day);
    if (!d) t.byDay.set(day, (d = { qty: 0, rows: 0, bySeries: {} }));
    d.qty += r.qty;
    d.rows += 1;
    d.bySeries[s] = (d.bySeries[s] ?? 0) + r.qty;
    let tot = t.totals.get(s);
    if (!tot) t.totals.set(s, (tot = { qty: 0, rows: 0 }));
    tot.qty += r.qty;
    tot.rows += 1;
    t.qty += r.qty;
    t.rows += 1;
  }
  return t;
}

/**
 * Aggregate rows into per-day points, per-product totals and the headline
 * numbers, on a basis: by the day a row was LOGGED, or by the day its status
 * went to Done (CLOSED). Rows may come from a little outside the period —
 * a row logged in August and closed in September is one of September's
 * closings. Both measures are kept per day whatever the basis, so logged
 * and closed can sit side by side. `prevRows` are the previous period's
 * rows, for the comparisons; pass null when there is no previous period.
 */
export function buildCloseoutDashboard(
  rows: CloseoutStatRow[], period: CloseoutPeriod, prevRows: CloseoutStatRow[] | null = null, basis: CloseoutBasis = "logged",
  bom: string | null = null, compare: CloseoutCompare = "prev", product: CloseoutSeries | null = null
): CloseoutDashboardData {
  // the picker lists what the PERIOD holds, not what survives the narrowing —
  // otherwise choosing a BOM would leave the list with one entry and no way
  // back to the others. The BOM is the OUTER narrowing: its list ignores the
  // product, while the product cards respect the BOM.
  const boms = bomOptions(rows, period, basis);
  const onBom = rows.filter((r) => matchesBom(r, bom));
  const onBomPrev = prevRows === null ? null : prevRows.filter((r) => matchesBom(r, bom));
  // the cards are the same: every product on the BOM, so one click narrows
  // and the next click (on another card, or the same one) moves on or clears
  const kept = onBom.filter((r) => matchesProduct(r, product));
  const keptPrev = onBomPrev === null ? null : onBomPrev.filter((r) => matchesProduct(r, product));

  const main = tally(kept, period, basis);
  // the cards' own tally: every product on the BOM — `main` itself when no
  // product is chosen
  const cards = product === null ? main : tally(onBom, period, basis);
  const logged = basis === "logged" ? main : tally(kept, period, "logged");
  const closed = basis === "closed" ? main : tally(kept, period, "closed");
  const doneNowRows = kept.filter((r) => inWindow(r.dateISO, period) && isDoneStatus(r.status)).length;

  const series = orderSeries(main.totals);

  // the previous period, per product, for the comparisons — on the same basis
  const prevWindow = comparePeriod(period, compare);
  const prev = keptPrev && prevWindow ? tally(keptPrev, prevWindow, basis) : null;

  const seriesTotals = (t: Tally, p: Tally | null): CloseoutSeriesTotal[] =>
    orderSeries(t.totals).map((s) => {
      const tot = t.totals.get(s)!;
      return {
        series: s, qty: tot.qty, rows: tot.rows,
        share: t.qty > 0 ? Math.round((tot.qty / t.qty) * 1000) / 10 : 0,
        prevQty: p ? (p.totals.get(s)?.qty ?? 0) : null,
      };
    });
  const totals = seriesTotals(main, prev);
  // the cards: every product the period holds on the BOM, with ITS share of
  // the whole and its own comparison — the same numbers as `totals` when no
  // product is chosen
  const cardTotals = product === null ? totals : seriesTotals(cards, onBomPrev && prevWindow ? tally(onBomPrev, prevWindow, basis) : null);

  const point = (iso: string): CloseoutDayPoint => {
    const m = main.byDay.get(iso);
    const l = logged.byDay.get(iso);
    const c = closed.byDay.get(iso);
    return {
      dateISO: iso, label: shortDayLabel(iso),
      qty: m?.qty ?? 0, rows: m?.rows ?? 0, bySeries: { ...emptySeries(series), ...(m?.bySeries ?? {}) },
      loggedQty: l?.qty ?? 0, loggedRows: l?.rows ?? 0,
      doneQty: c?.qty ?? 0, doneRows: c?.rows ?? 0,
    };
  };

  // the x-axis: every day of the period when it is short enough, else the
  // days that have anything — on any product, so the cards' days are all there
  const touched = [...new Set([...main.byDay.keys(), ...logged.byDay.keys(), ...closed.byDay.keys(), ...cards.byDay.keys()])].sort();
  const firstISO = period.fromISO ?? touched[0] ?? period.toISO;
  const first = parseISODate(firstISO)!;
  const last = parseISODate(period.toISO)!;
  const span = Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1;
  let days: CloseoutDayPoint[];
  if (span > 0 && span <= FILL_GAPS_UP_TO) {
    days = [];
    for (let i = 0; i < span; i++) days.push(point(toISODate(new Date(first.getTime() + i * 86_400_000))));
  } else {
    days = touched.map(point);
  }

  const activeDays = main.byDay.size;
  const products: CloseoutProductCard[] = cardTotals.map((t) => ({ ...t, daily: days.map((p) => cards.byDay.get(p.dateISO)?.bySeries[t.series] ?? 0) }));
  return {
    period,
    basis,
    bom,
    boms,
    product,
    products,
    previous: prevRows ? prevWindow : null,
    compare,
    series,
    days,
    totals,
    kpi: {
      qty: main.qty, rows: main.rows,
      loggedQty: logged.qty, loggedRows: logged.rows,
      doneQty: closed.qty, doneRows: closed.rows,
      doneNowRows, activeDays,
      qtyPerActiveDay: activeDays > 0 ? Math.round((main.qty / activeDays) * 10) / 10 : 0,
      prevQty: prev ? prev.qty : null,
      prevRows: prev ? prev.rows : null,
    },
  };
}
