// Delivery KPIs (brief phase 5, part 14): the Executive overview's four readings per line, read off the engine's orders,
// never worked out here: a TR due line is a weekly sheet's oven day of an MO's component (its first sheet: the original
// commitment), what met it is the component painted or delivered (the MTR fill: any MTR line, Ready or Done, counts),
// whichever is more, as the engine's weekly delay rule reads it, on a run as of the due day; Delayed, at risk and due days are the engine's (ADR 0062, 0088). LV and MB have no receipt source, so their on-time delivery is "Not available", never their
// manufacturing progress. Pure: lib/server/deliveryKpis.ts reads; the KPI dictionary is docs/kpi-dictionary.md.
import { isoOf } from "@/lib/domain/dates";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { cellText as text } from "./cells";
import { WEEK_COMPONENT_NAME, moKey, weeksInForce, type OrderFigures as Order, type WeeklyPlanLine } from "./engine";

/** One commitment due in the period: its quantity due and what was received by its due day (null = no receipt source). */
export interface DueLine { mo: string; due: string; qtyDue: number; receivedByDue: number | null }

/** On-time internal delivery by quantity: Σ min(due, received by due) ÷ Σ due, each line capped on its own (a surplus
 *  never covers another order's shortage). `pct` null = Not applicable (nothing due) or Not available (no receipts). */
export interface OnTime { qtyDue: number; onTime: number; pct: number | null; lines: number; covered: number; unassessed: number }

export function onTimeByQty(lines: readonly DueLine[]): OnTime {
  let qtyDue = 0, onTime = 0, covered = 0, unassessed = 0, n = 0;
  for (const l of lines) {
    if (l.qtyDue <= 0) continue;
    if (l.receivedByDue === null) { unassessed += l.qtyDue; continue; }
    const got = Math.min(l.qtyDue, Math.max(l.receivedByDue, 0));
    qtyDue += l.qtyDue; onTime += got; n++;
    if (got >= l.qtyDue) covered++;
  }
  return { qtyDue, onTime, pct: qtyDue > 0 ? onTime / qtyDue : null, lines: n, covered, unassessed };
}

/** Overdue: the open balance of the engine's Delayed orders (past their due day at the cutoff). */
export interface Overdue { qty: number; mos: number; oldestDue: string | null }
/** At risk: the open balance of the engine's at-risk orders; `unassessed` = open orders it cannot judge (no due day or
 *  no projection, e.g. no target a day). */
export interface AtRisk { qty: number; mos: number; unassessed: number; unassessedMos: number }
/** Kit readiness for the orders due in the next working days: Σ min(balance due, kits made and not transferred) ÷ Σ
 *  balance due, each order capped on its own and each kit counted once. */
export interface KitReadiness { need: number; ready: number; pct: number | null; orders: number }

export interface LineDelivery {
  line: ProductLine;
  /** null = the line has no receipt source (LV, MB): Not available. */
  onTime: OnTime | null;
  overdue: Overdue;
  atRisk: AtRisk;
  kits: KitReadiness;
}

const open = (o: Order) => o.remaining > 0 && o.planStatus !== "Finished" && (o.status === "In Progress" || o.status === "Delayed");
const moOf = (o: Order) => text(o.mo) || text(o.key);
const lineOf = (o: Order): ProductLine | null => screenLineOf(o.tab);

/** The engine's orders once per line + MO (an MO on two plan rows is judged on its first, as the engine does). */
function ordersByLine(orders: readonly Order[]): Record<ProductLine, Order[]> {
  const seen = new Set<string>();
  const by = Object.fromEntries(PRODUCT_LINES.map((l) => [l, [] as Order[]])) as Record<ProductLine, Order[]>;
  for (const o of [...orders].sort((a, b) => a.rank - b.rank)) {
    const line = lineOf(o), k = `${line}|${moOf(o)}`;
    if (!line || (o.mo && seen.has(k))) continue;
    seen.add(k);
    by[line].push(o);
  }
  return by;
}

export function overdueOf(orders: readonly Order[]): Overdue {
  const late = orders.filter((o) => o.status === "Delayed" && o.remaining > 0);
  const dues = late.map((o) => o.dueDay).filter((d): d is number => typeof d === "number");
  return { qty: late.reduce((s, o) => s + o.remaining, 0), mos: late.length, oldestDue: dues.length ? isoOf(Math.min(...dues)) : null };
}

export function atRiskOf(orders: readonly Order[]): AtRisk {
  const risk = orders.filter((o) => o.atRisk);
  const blind = orders.filter((o) => open(o) && o.status !== "Delayed" && (o.dueDay === null || typeof o.projectedFinish !== "number"));
  return { qty: risk.reduce((s, o) => s + o.remaining, 0), mos: risk.length, unassessed: blind.reduce((s, o) => s + o.remaining, 0), unassessedMos: blind.length };
}

/** Kits made and not yet transferred against the balance due from `from` to `to` (serials, the due window); an order
 *  made in full and not yet transferred counts as ready. */
export function kitReadinessOf(orders: readonly Order[], line: ProductLine, from: number, to: number): KitReadiness {
  let need = 0, ready = 0, n = 0;
  for (const o of orders) {
    if (o.planStatus === "Finished" || o.dueDay === null || o.dueDay < from || o.dueDay > to) continue;
    const planned = Number(o.plannedQty) || 0, made = Number(o.done) || 0;
    const sent = line === "TR" ? Number(o.deliveredToDate) || 0 : 0;
    const due = Math.max(planned - sent, 0);
    if (!due) continue;
    need += due; ready += Math.min(due, Math.max(made - sent, 0)); n++;
  }
  return { need, ready, pct: need > 0 ? ready / need : null, orders: n };
}

/** A weekly sheet's dated line: `qty` units of an MO's component due at the oven on `day` (serial). */
export interface WeekDue { mo: string; component: string; day: number; qty: number }

/** Every dated component line of the weekly sheets, each (MO, component, day) once: the first sheet that dated it (a
 *  later sheet re-dating it does not move the original commitment). Components by the plan's names. */
export function weekDueLines(weekly: readonly WeeklyPlanLine[]): WeekDue[] {
  const first = weeksInForce(weekly, null).first, out = new Map<string, WeekDue & { from: number }>();
  for (const r of weekly) {
    const mo = moKey(r.mo), comp = WEEK_COMPONENT_NAME[String(r.component ?? "").trim().toUpperCase() as keyof typeof WEEK_COMPONENT_NAME];
    const w = typeof r.week === "number" ? first[r.week] : undefined, qty = typeof r.qty === "number" ? r.qty : Number(r.qty) || 0;
    if (!mo || !comp || typeof r.day !== "number" || w === undefined || qty <= 0) continue;
    const k = `${mo}|${comp}|${r.day}`, was = out.get(k);
    if (!was || w < was.from) out.set(k, { mo, component: comp, day: r.day, qty, from: w });
    else if (w === was.from) was.qty += qty;
  }
  return [...out.values()].map((l) => ({ mo: l.mo, component: l.component, day: l.day, qty: l.qty }));
}

/** What a run as of day `d` had received of an MO's component: the key of the received map. */
export const receivedKey = (d: number, mo: string, component: string) => `${d}|${moKey(mo)}|${component.toLowerCase()}`;

/** The due lines from `from` up to (not including) `to`, each met with the receipts allocated to it: as of a line's day
 *  an MO's component receipts fill its lines oldest day first (earlier lines, before the period too, take theirs first),
 *  so a line gets min(qty, receipts through its day less the quantity of the lines before it), each receipt once. A line
 *  whose component has no Painting or Delivery stage on the run (the Core) is unassessed. */
export function allocatedDue(lines: readonly WeekDue[], received: ReadonlyMap<string, number>, from: number, to: number): DueLine[] {
  const by = new Map<string, WeekDue[]>();
  for (const l of lines) { if (l.day >= to) continue; const k = `${l.mo}|${l.component}`; (by.get(k) ?? by.set(k, []).get(k)!).push(l); }
  const out: DueLine[] = [];
  for (const group of by.values()) {
    let before = 0;
    for (const l of group.sort((a, b) => a.day - b.day)) {
      if (l.day >= from) {
        const r = received.get(receivedKey(l.day, l.mo, l.component));
        out.push({ mo: l.mo, due: isoOf(l.day), qtyDue: l.qty, receivedByDue: r === undefined ? null : Math.min(l.qty, Math.max(r - before, 0)) });
      }
      before += l.qty;
    }
  }
  return out;
}

/** The days a run must give receipts for: the due lines' days from `from` up to (not including) `to`. */
export const dueDays = (lines: readonly WeekDue[], from: number, to: number): number[] =>
  [...new Set(lines.filter((l) => l.day >= from && l.day < to).map((l) => l.day))].sort((a, b) => a - b);

/** The four readings per line. `due` = TR's weekly due lines, `received` = `receivedKey(day, MO, component)` -> the
 *  component's receipts through that day. */
export function lineDeliveryOf(orders: readonly Order[], a: { periodFrom: number; today: number; riskTo: number; due: readonly WeekDue[]; received: ReadonlyMap<string, number> }): LineDelivery[] {
  const by = ordersByLine(orders);
  return PRODUCT_LINES.map((line) => ({
    line,
    onTime: line === "TR" ? onTimeByQty(allocatedDue(a.due, a.received, a.periodFrom, a.today)) : null,
    overdue: overdueOf(by[line]),
    atRisk: atRiskOf(by[line]),
    kits: kitReadinessOf(by[line], line, a.today, a.riskTo),
  }));
}
