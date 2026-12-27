// The weekly sheet beside what the plant really does (ADR 0144, R028 to R030, docs/system.md): the day each line is likely to
// leave, and whether its stations reach it by the end of the week. Learned from the plant's own past, nothing typed: the
// delay from the sheets' oven days and the MTR, the pace from the papers (ADR 0125). Shown beside the sheet; it changes no
// date, no order and no figure of the engine. Pure.
import { SHEET_ITEMS, type Item } from "@/lib/domain/constants";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { PACE_STEPS, realityKey, type CellReality, type Delay, type PaceStep, type RowReality, type WeekReality } from "@/lib/domain/weekReality";
import { weeklyWaits, type WeeklyPlanCell, type WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import { cellText } from "./cells";
import { workdayAfter } from "./componentFlow";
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

// ---------- what the stations reach ----------

/** The step each of the week's stations is paced as. */
const STEP = { cut: 0, weld: 1, shb: 2, finish: 2, delivered: 2 } as const;

export interface RealityAsk {
  /** The page's day and the last day with papers up to it (serials): a day with papers is spent. */ day: number; papersTo: number;
  isOff: (day: number) => boolean; delay: Delay; /** Units a working day, null = no pace. */ pace: (component: string, step: PaceStep) => number | null;
}

/** The last working day of the week (Saturday to Friday) that holds the first working day after `spent`. */
function weekEnd(spent: number, isOff: RealityAsk["isOff"]): number {
  const from = workdayAfter(spent, 1, isOff);
  let end = from;
  for (let d = from; d % 7 !== 0 || d === from; d++) if (!isOff(d)) end = d; // serial 0 = a Saturday
  return end;
}

interface Entry { row: string[]; item: Item; date: number | null; waits: number[]; left: number }

/** The week's lines against the pace: at each station the units standing ready before it go first, then the ones still on
 *  their way, each by the sheet's own order (cutting: the sheet's order alone, nothing stands before it). A unit fits when
 *  every station it still needs reaches it by the week's last working day. */
export function weekReality(plan: WeeklyPlanTracker, ask: RealityAsk): WeekReality {
  const { isOff, delay } = ask, spent = Math.max(ask.papersTo, ask.day - 1), until = weekEnd(spent, isOff);
  let workDays = 0;
  for (let d = spent + 1; d <= until; d++) if (!isOff(d)) workDays++;

  const entries: Entry[] = [];
  for (const day of plan.days) {
    const date = day.iso.endsWith("-balance") ? null : serialOf(day.iso);
    for (const r of day.rows) for (const o of r.orders ?? [{ mo: "", items: r.items }]) for (const item of SHEET_ITEMS) {
      const c: WeeklyPlanCell | undefined = o.items[item];
      if (!c) continue;
      const waits = [0, 0, 0];
      for (const w of weeklyWaits(item, c, "finish")) waits[STEP[w.stage]] += w.left;
      const left = waits[0] + waits[1] + waits[2];
      if (left > 0) entries.push({ row: [realityKey(day.iso, r.bom), ...(o.mo ? [realityKey(day.iso, r.bom, o.mo)] : [])], item, date, waits, left });
    }
  }

  const rows: WeekReality["rows"] = {}, over = new Map<string, WeekReality["over"][number]>();
  let left = 0, fits = 0, unknown = 0;
  for (const item of SHEET_ITEMS) {
    // the sheet's own order: what earlier weeks left first, then by oven day (the plan's days come so)
    const mine = entries.filter((e) => e.item === item), component = WEEK_COMPONENT_NAME[item as keyof typeof WEEK_COMPONENT_NAME];
    const at = mine.map((e) => ({ e, missed: 0 as number | null, end: 0, step: PACE_STEPS[2] as PaceStep }));
    PACE_STEPS.forEach((step, s) => {
      const need = at.filter(({ e }) => e.waits.slice(0, s + 1).some((w) => w > 0));
      if (!need.length) return;
      const pace = ask.pace(component, step);
      if (!pace || pace <= 0) { for (const a of need) { a.missed = null; a.step = step; } return; }
      // units reached in a part of a day count at that day's end: the float's own dust never costs a unit
      const reach = Math.floor(pace * workDays + 1e-9), missed = new Map<Entry, number>(), end = new Map<Entry, number>();
      let n = 0;
      const pass = (e: Entry, q: number) => { if (q <= 0) return; missed.set(e, (missed.get(e) ?? 0) + Math.max(0, Math.min(q, n + q - reach))); n += q; end.set(e, n); };
      for (const { e } of need) pass(e, e.waits[s]);
      if (s > 0) for (const { e } of need) pass(e, e.waits.slice(0, s).reduce((a, b) => a + b, 0));
      for (const a of need) {
        if (a.missed === null) continue;
        const days = Math.ceil(end.get(a.e)! / pace - 1e-9);
        if (days >= a.end) { a.end = days; a.step = step; }
        a.missed = Math.max(a.missed, missed.get(a.e)!);
      }
    });
    for (const { e, missed, end, step } of at) {
      const fit = missed === null ? null : e.left - missed, reached = missed === null ? null : workdayAfter(spent, end, isOff);
      const due = e.date === null || delay.days === null ? null : workdayAfter(e.date + delay.days - 1, 1, isOff);
      const cell: CellReality = { left: e.left, fits: fit, step, leaves: reached === null ? null : isoOf(Math.max(reached, due ?? reached)) };
      left += e.left;
      if (fit === null) unknown += e.left;
      else {
        fits += fit;
        if (fit < e.left) { const k = `${item}|${step}`, o = over.get(k) ?? { item, step, units: 0 }; o.units += e.left - fit; over.set(k, o); }
      }
      for (const k of e.row) rows[k] = joinRow(rows[k], item, cell);
    }
  }
  return { until: isoOf(until), workDays, papersTo: isoOf(ask.papersTo), delay, left, fits, unknown, over: [...over.values()].sort((a, b) => b.units - a.units), rows };
}

const later = (a: string | null, b: string | null) => (a === null || b === null ? null : a > b ? a : b);
const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
/** A row with one more component on it: it leaves when its last one does; a component with no pace leaves the row unsaid. */
function joinRow(r: RowReality | undefined, item: Item, c: CellReality): RowReality {
  if (!r) return { left: c.left, fits: c.fits, leaves: c.leaves, items: { [item]: c } };
  const was = r.items[item], slow = !was || (c.leaves ?? "9") > (was.leaves ?? "9") ? c : was;
  return {
    left: r.left + c.left, fits: sum(r.fits, c.fits), leaves: later(r.leaves, c.leaves),
    items: { ...r.items, [item]: was ? { left: was.left + c.left, fits: sum(was.fits, c.fits), leaves: later(was.leaves, c.leaves), step: slow.step } : c },
  };
}
