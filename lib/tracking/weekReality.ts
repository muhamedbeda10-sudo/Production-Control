// The weekly sheet beside what the plant really does (ADR 0144, ADR 0148, R028 to R030, docs/system.md): each line's order with its
// one expected finish, what of the line is finished by the end of the week, and how late things leave after the sheet's
// day. Learned from the plant's own past, nothing typed. Shown beside the sheet; it changes no date, no order and no
// figure of the engine. Pure.
import { SHEET_ITEMS, type Item } from "@/lib/domain/constants";
import { isoOf } from "@/lib/domain/dates";
import { lastEnd, type OrderEnd } from "@/lib/domain/orderEnd";
import { PACE_STEPS, realityKey, type CellReality, type Delay, type PaceStep, type RowReality, type WhyNone, type WeekReality } from "@/lib/domain/weekReality";
import { weeklyWaits, type WeeklyPlanCell, type WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import { cellText } from "./cells";
import { workdayAfter, type ComponentFinish } from "./componentFlow";
import { WEEK_COMPONENT_NAME, weeksInForce, type MtrOut, type WeeklyPlanLine } from "./engine";

// ---------- the delay the plant really has ----------

/** The days before the day asked whose departures the delay is learned from. */
export const DELAY_DAYS = 28;
/** Fewer units than this are no experience: the delay is not known. */
export const DELAY_UNITS = 20;

const lc = (s: string) => s.trim().toLowerCase();
const nameOf = (code: unknown) => WEEK_COMPONENT_NAME[cellText(code).toUpperCase() as keyof typeof WEEK_COMPONENT_NAME] as string | undefined;

/** Each project's models as the weekly sheets write them (lower case): what an MTR line's MSN is read against. */
export function sheetModels(weekly: readonly WeeklyPlanLine[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of weekly) {
    const soi = lc(cellText(r.soi)), bom = lc(cellText(r.bom));
    if (soi && bom && !(out[soi] ??= []).includes(bom)) out[soi].push(bom);
  }
  return out;
}

/** The delay as known on `day` (serial): what the sheets dated of a project x model x component is filled by what left of it,
 *  the oldest first on both sides, and each unit's delay is the day it left less its oven day. */
export function delayOf(weekly: readonly WeeklyPlanLine[], out: readonly MtrOut[], day: number): Delay {
  const { first } = weeksInForce(weekly, null), start = Math.min(...Object.values(first));
  const dated = new Map<string, { day: number; qty: number }[]>(), left = new Map<string, { day: number; qty: number }[]>();
  const put = (m: typeof dated, k: string, day: number, qty: number) => { const l = m.get(k); if (l) l.push({ day, qty }); else m.set(k, [{ day, qty }]); };
  for (const r of weekly) {
    const component = nameOf(r.component), week = typeof r.week === "number" ? first[r.week] : undefined;
    // a sheet not in yet on the day asked is not known there
    if (!component || typeof r.day !== "number" || typeof r.qty !== "number" || r.qty <= 0 || week === undefined || week > day + 6) continue;
    put(dated, `${lc(cellText(r.soi))}|${lc(cellText(r.bom))}|${lc(component)}`, r.day, r.qty);
  }
  for (const o of out) {
    if (o.day > day || o.day < start) continue;
    // one MTR line for several projects ("S1 & S2") goes to the first of them the sheets name
    const keys = [o.soi, ...o.soi.split(/\s*[&,/]\s*/)].map((soi) => `${soi}|${o.bom}|${lc(o.component)}`), k = keys.find((x) => dated.has(x));
    if (k) put(left, k, o.day, o.qty);
  }
  const lags: { days: number; qty: number }[] = [];
  for (const [k, outs] of left) {
    const lines = dated.get(k)!.sort((a, b) => a.day - b.day), gone = outs.sort((a, b) => a.day - b.day);
    let i = 0, room = lines[0].qty;
    for (const g of gone) {
      let q = g.qty;
      while (q > 0 && i < lines.length) {
        const u = Math.min(q, room);
        if (g.day > day - DELAY_DAYS) lags.push({ days: g.day - lines[i].day, qty: u });
        q -= u; room -= u;
        if (room <= 0 && ++i < lines.length) room = lines[i].qty;
      }
    }
  }
  const units = lags.reduce((s, l) => s + l.qty, 0);
  if (units < DELAY_UNITS) return { days: null, units };
  let seen = 0;
  for (const l of lags.sort((a, b) => a.days - b.days)) { seen += l.qty; if (seen * 2 >= units) return { days: Math.max(0, l.days), units }; }
  return { days: null, units };
}

// ---------- what is finished by the week's end ----------

/** A component's finish off the one calculation (R035, componentFlow.ts). */
export type CellEnd = Pick<ComponentFinish, "done" | "holdStage" | "finish" | "made">;
export interface RealityAsk {
  /** The last day that is spent, and the last day with papers (serials). */ spent: number; papersTo: number;
  isOff: (day: number) => boolean; delay: Delay;
  /** A component of an order; undefined = the calculation holds nothing of it open. */ endOf: (mo: string, component: string) => CellEnd | undefined;
  /** What the month plans hold of a component that is not open: its order has it finished, has no such component, or is on no plan. */ held: (mo: string, component: string) => Exclude<WhyNone, "papers">;
  /** An order's one expected finish. */ orderEnd: (mo: string) => OrderEnd | undefined;
}

/** The last working day of the week (Saturday to Friday) that holds the first working day after `spent`. */
function weekEnd(spent: number, isOff: RealityAsk["isOff"]): number {
  const from = workdayAfter(spent, 1, isOff);
  let end = from;
  for (let d = from; d % 7 !== 0 || d === from; d++) if (!isOff(d)) end = d; // serial 0 = a Saturday
  return end;
}
const stepOf = (stage: string | null): PaceStep => PACE_STEPS.find((s) => s === stage) ?? "Painting";

/** The week's lines beside the one expected finish of each order: what the calculation finishes of a component by the
 *  week's last working day goes to the order's lines on the sheet, the oldest first. */
export function weekReality(plan: WeeklyPlanTracker, ask: RealityAsk): WeekReality {
  const { isOff, delay, spent } = ask, until = weekEnd(spent, isOff);
  let workDays = 0;
  for (let d = spent + 1; d <= until; d++) if (!isOff(d)) workDays++;

  const rows: WeekReality["rows"] = {}, over = new Map<string, WeekReality["over"][number]>(), room = new Map<string, number>();
  let left = 0, fits = 0;
  const none: Record<WhyNone, number> = { papers: 0, made: 0, noPart: 0, noPlan: 0 };
  // the plan's days come in their own order: what earlier weeks left first, then by oven day
  for (const day of plan.days) for (const r of day.rows) for (const o of r.orders ?? [{ mo: "", items: r.items }]) for (const item of SHEET_ITEMS) {
    const c: WeeklyPlanCell | undefined = o.items[item], owed = c ? weeklyWaits(item, c, "finish").reduce((n, w) => n + w.left, 0) : 0;
    if (owed <= 0) continue;
    const mo = o.mo || r.mos[0] || "", component = WEEK_COMPONENT_NAME[item as keyof typeof WEEK_COMPONENT_NAME], end = ask.endOf(mo, component), key = `${mo.toUpperCase()}|${item}`;
    let fit: number | null = null;
    if (end?.made) {
      // units reached in a part of a day count at that day's end: the float's own dust never costs a unit
      const can = room.get(key) ?? Math.max(0, Math.floor(end.made[Math.min(workDays, end.made.length) - 1] + 1e-6) - end.done);
      fit = Math.min(owed, can);
      room.set(key, can - fit);
    }
    const cell: CellReality = { left: owed, fits: fit, why: fit !== null ? null : end ? "papers" : ask.held(mo, component), step: stepOf(end?.holdStage ?? null), finish: end?.finish != null ? isoOf(end.finish) : null };
    left += owed;
    if (fit === null) none[cell.why!] += owed;
    else {
      fits += fit;
      if (fit < owed) { const k = `${item}|${cell.step}`, x = over.get(k) ?? { item, step: cell.step, units: 0 }; x.units += owed - fit; over.set(k, x); }
    }
    const whole = ask.orderEnd(mo) ?? null;
    for (const k of [realityKey(day.iso, r.bom), ...(o.mo ? [realityKey(day.iso, r.bom, o.mo)] : [])]) rows[k] = joinRow(rows[k], item, cell, whole);
  }
  return { until: isoOf(until), workDays, papersTo: isoOf(ask.papersTo), delay, left, fits, unknown: none.papers, made: none.made, noPart: none.noPart, offPlan: none.noPlan, over: [...over.values()].sort((a, b) => b.units - a.units), rows };
}

const later = (a: string | null, b: string | null) => (a === null || b === null ? null : a > b ? a : b);
const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
const WHY: readonly WhyNone[] = ["papers", "noPlan", "noPart", "made"];
const whyOf = (a: WhyNone | null, b: WhyNone | null) => WHY.find((w) => w === a || w === b) ?? null;
/** A row with one more component on it; a component nothing is said of leaves what fits of the row unsaid, with its reason. */
function joinRow(r: RowReality | undefined, item: Item, c: CellReality, end: OrderEnd | null): RowReality {
  if (!r) return { left: c.left, fits: c.fits, why: c.why, end, items: { [item]: c } };
  const was = r.items[item], slow = !was || (c.finish ?? "9") > (was.finish ?? "9") ? c : was;
  return {
    left: r.left + c.left, fits: sum(r.fits, c.fits), why: whyOf(r.why, c.why), end: end && r.end && end !== r.end ? lastEnd([r.end, end]) : r.end ?? end,
    items: { ...r.items, [item]: was ? { left: was.left + c.left, fits: sum(was.fits, c.fits), why: whyOf(was.why, c.why), finish: later(was.finish, c.finish), step: slow.step } : c },
  };
}
