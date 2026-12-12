import { moKey, weekBacklogOf, weeksInForce, type WeekBacklogLine, type WeeklyPlanLine } from "./engine";
import type { MasterTrackerRow } from "@/lib/tracking/trackerRows";
import { SHEET_ITEMS, isPaintExempt, type Item } from "@/lib/domain/constants";
import type { WeeklyPlanCell, WeeklyPlanDay, WeeklyPlanMoRow, WeeklyPlanRow, WeeklyPlanTracker, WeeklyStage } from "@/lib/domain/weeklyPlanView";
import { formatDate } from "@/lib/domain/format";
import { isoOf } from "@/lib/domain/dates";
import { cellText } from "./cells";

// The Plan Tracker's Weekly view from the sheet's Weekly Plan tab (audit fix 2, 09-12): the old screen
// (components/WeeklyPlanTrackerTable.tsx) on the engine's inputs — the Weekly Plan lines (weeklyPlanLines(inp.weekly)):
//   week, MO, SOI, BoM, delivery day (serial) or '' for a balance, component (CF / TC / TN / CB, or BAL), qty, remark
// and the Plan Tracker's TX rows (each MO's progress per component, the engine's numbers).
//   • A week = one plan; it opens on the week in force today (the newest whose Saturday start is on or before today),
//     as the engine reads delay (lib/tracking/engine, D122).
//   • A balance row (no date) carried from an earlier week sits in a "Balance" block before the week's days, due first;
//     so does what earlier weeks dated and the sheet forgot to carry (the engine's weekBacklogOf, ADR 0049), marked added.
//   • A week's promises are the order's LAST pieces: what the order made beyond (required − the week's promises)
//     fills them, the balance first, then the days in order, each capped at what it asks.

type Stage = Exclude<WeeklyStage, "delivered">;
const BALANCE = -1; // the balance block's day

/** A balance row's components: the Comp column when it names one, else the remark's ('13 CF & 32 TN BLNCE FRM WEEK-47':
 *  a number holds for the components after it; none named = all four at the row's qty) — engine balParse. NOT the engine's rule yet (its weeklyBalance: a
 *  remark must say it is a balance, and it wins over the Comp column when it names components): one rule moves this
 *  screen, so it waits for a RULE PR after #206 (#276). */
function balanceOf(comp: string, remark: string, qty: number): Partial<Record<Item, number>> {
  if ((SHEET_ITEMS as readonly string[]).includes(comp)) return { [comp]: qty };
  const s = remark.toUpperCase().replace(/(WEEK|WK)\s*-?\s*[\d-]+/g, " ");
  const out: Partial<Record<Item, number>> = {};
  let n: number | null = null;
  for (const m of s.matchAll(/(\d+)|CF|TN|TC|CB|\bF\b/g)) {
    if (m[1]) n = +m[1];
    else out[(m[0] === "F" ? "CF" : m[0]) as Item] = n ?? qty;
  }
  return Object.keys(out).length ? out : { CF: qty, TC: qty, TN: qty, CB: qty };
}

/** Two cells' added balance as one (none: no key). */
function autoOf(a?: WeeklyPlanCell["auto"], b?: WeeklyPlanCell["auto"]): Pick<WeeklyPlanCell, "auto"> {
  if (!a && !b) return {};
  return { auto: { qty: (a?.qty ?? 0) + (b?.qty ?? 0), from: [...new Set([...(a?.from ?? []), ...(b?.from ?? [])])].sort((x, y) => x - y) } };
}

type ItemProgress = MasterTrackerRow["items"][Item];
/** What an order has made of a component at each stage (an outsourced one: every making stage covered). */
function progressOf(it: Item, c: ItemProgress | undefined): Record<WeeklyStage, number> {
  if (c && c.osp > 0) return { cut: Infinity, weld: Infinity, shb: Infinity, finish: Infinity, delivered: c.delivered };
  return { cut: c?.cut ?? 0, weld: c?.weld ?? 0, shb: c?.shp ?? 0, finish: isPaintExempt(it) ? c?.shp ?? 0 : c?.paint ?? 0, delivered: c?.delivered ?? 0 };
}

interface Owed { day: number; mo: string; soi: string; bom: string; item: Item; qty: number; from?: number }

/** The weekly plan's weeks, newest first, and the week in force today: the engine's (weeksInForce). */
export function weeklyWeeks(weekly: readonly WeeklyPlanLine[], todaySerial: number): { weeks: number[]; current: number | null } {
  const w = weeksInForce(weekly, todaySerial);
  return { weeks: [...w.weeks].sort((a, b) => b - a), current: w.cur };
}

/** What earlier weeks dated, the order has not made and week `week`'s sheet does not carry (ADR 0049), made as it is
 *  today: `finished` = as the engine reads it for Delayed (painted, the core shot blasted, or delivered), the Weekly
 *  view's balance; `cut` = cut, what the planner still has to cut (ADR 0052). */
export function weekAddedBacklog(weekly: readonly WeeklyPlanLine[], tr: readonly MasterTrackerRow[], week: number, made: "finished" | "cut", rowOf = new Map(tr.map((r) => [moKey(r.mo), r]))): WeekBacklogLine[] {
  const madeAt = (mo: string, c: Item) => { const m = progressOf(c, rowOf.get(mo)?.items[c]); return made === "cut" ? m.cut : Math.max(m.finish, m.delivered); };
  const requiredOf = (mo: string, c: Item) => { const r = rowOf.get(mo); return r?.items[c]?.eligible ? r.required : null; };
  return weekBacklogOf(weekly, week, madeAt, requiredOf);
}

export function engineWeeklyTracker(weekly: readonly WeeklyPlanLine[], tr: readonly MasterTrackerRow[], week: number | null, todaySerial: number): WeeklyPlanTracker {
  const { weeks, current } = weeklyWeeks(weekly, todaySerial);
  const planNo = week !== null && weeks.includes(week) ? week : current ?? weeks[0] ?? null;
  const empty: WeeklyPlanTracker = { planNo, planNos: weeks, currentPlanNo: current, days: [], req: 0, covered: 0 };
  if (planNo === null) return empty;

  const promises: Owed[] = [];
  for (const r of weekly) {
    if (r.week !== planNo || !moKey(r.mo)) continue;
    const qty = typeof r.qty === "number" ? r.qty : 0, comp = cellText(r.component).toUpperCase();
    const base = { mo: cellText(r.mo), soi: cellText(r.soi), bom: cellText(r.bom) };
    if (typeof r.day === "number") {
      if ((SHEET_ITEMS as readonly string[]).includes(comp) && qty > 0) promises.push({ ...base, day: r.day, item: comp as Item, qty });
    } else {
      for (const [it, q] of Object.entries(balanceOf(comp, cellText(r.remark), qty))) if (q! > 0) promises.push({ ...base, day: BALANCE, item: it as Item, qty: q! });
    }
  }
  const rowOf = new Map(tr.map((r) => [moKey(r.mo), r]));
  for (const b of weekAddedBacklog(weekly, tr, planNo, "finished", rowOf)) {
    promises.push({ mo: b.mo, soi: b.soi, bom: b.bom, day: BALANCE, item: b.component, qty: b.qty, from: b.from });
  }
  if (!promises.length) return empty;

  // each MO + component: the week's promises in order, filled from what the order made past its earlier pieces
  const byMoItem = new Map<string, Owed[]>();
  for (const p of promises) { const k = `${moKey(p.mo)}|${p.item}`; (byMoItem.get(k) ?? byMoItem.set(k, []).get(k)!).push(p); }
  const fill = new Map<Owed, WeeklyPlanCell>();
  for (const [k, ps] of byMoItem) {
    ps.sort((a, b) => a.day - b.day);
    const row = rowOf.get(k.slice(0, k.lastIndexOf("|"))), item = ps[0].item;
    const c = row?.items[item];
    const owed = ps.reduce((s, p) => s + p.qty, 0);
    const osp = !!c && c.osp > 0;
    const made = progressOf(item, c);
    // made past the order's earlier pieces: the week's promises are its last ones
    let left = Object.fromEntries(Object.entries(made).map(([s, v]) => [s, Math.max(0, v - Math.max(0, (row?.required ?? owed) - owed))])) as Record<WeeklyStage, number>;
    for (const p of ps) {
      const take = (s: WeeklyStage) => Math.min(p.qty, left[s]);
      const cell: WeeklyPlanCell = { req: p.qty, na: 0, osp: osp ? p.qty : 0, over: 0, cut: take("cut"), weld: take("weld"), shb: take("shb"), finish: take("finish"), delivered: take("delivered"), mos: [p.mo], ...(p.from !== undefined ? { auto: { qty: p.qty, from: [p.from] } } : {}) };
      left = Object.fromEntries(Object.entries(left).map(([s, v]) => [s, v - cell[s as Stage | "delivered"]])) as Record<WeeklyStage, number>;
      fill.set(p, cell);
    }
  }

  const add = (into: Partial<Record<Item, WeeklyPlanCell>>, it: Item, c: WeeklyPlanCell) => {
    const o = into[it];
    into[it] = o
      ? { ...o, req: o.req + c.req, osp: o.osp + c.osp, cut: o.cut + c.cut, weld: o.weld + c.weld, shb: o.shb + c.shb, finish: o.finish + c.finish, delivered: o.delivered + c.delivered, mos: [...new Set([...o.mos, ...c.mos])].sort(), ...autoOf(o.auto, c.auto) }
      : { ...c, mos: [...c.mos] };
  };
  const byDay = new Map<number, Owed[]>();
  for (const p of promises) (byDay.get(p.day) ?? byDay.set(p.day, []).get(p.day)!).push(p);
  const days: WeeklyPlanDay[] = [...byDay.keys()].sort((a, b) => a - b).map((d) => {
    const ps = byDay.get(d)!;
    const rows = new Map<string, WeeklyPlanRow & { byMo: Map<string, WeeklyPlanMoRow> }>();
    for (const p of ps) {
      const c = fill.get(p)!, row = rowOf.get(moKey(p.mo));
      const r = rows.get(p.bom) ?? rows.set(p.bom, { bom: p.bom, soi: p.soi || row?.soi || null, description: null, urgent: false, mos: [], req: 0, items: {}, byMo: new Map() }).get(p.bom)!;
      r.urgent ||= !!row?.urgent;
      r.req += c.req;
      add(r.items, p.item, c);
      const m = r.byMo.get(p.mo) ?? r.byMo.set(p.mo, { mo: p.mo, urgent: !!row?.urgent, req: 0, items: {} }).get(p.mo)!;
      m.req += c.req;
      add(m.items, p.item, c);
    }
    // the monthly plan of the day's components: each order's whole quantity and what is left of it at each stage
    const monthOf = (mos: Iterable<string>, items: Iterable<Item>) => {
      const m: NonNullable<WeeklyPlanRow["month"]> = {};
      for (const it of items) for (const mo of mos) {
        const r = rowOf.get(moKey(mo)), c = r?.items[it];
        if (!r || !c?.eligible) continue;
        const made = progressOf(it, c), x = (m[it] ??= { req: 0, left: { cut: 0, weld: 0, shb: 0, finish: 0, delivered: 0 } });
        x.req += r.required;
        for (const s of Object.keys(x.left) as WeeklyStage[]) x.left[s] += Math.max(0, r.required - made[s]);
      }
      return m;
    };
    const out: WeeklyPlanRow[] = [...rows.values()].sort((a, b) => a.bom.localeCompare(b.bom)).map(({ byMo, ...r }) => ({
      ...r,
      mos: [...byMo.keys()].sort(),
      month: monthOf(byMo.keys(), Object.keys(r.items) as Item[]),
      ...(byMo.size > 1 ? { orders: [...byMo.values()].sort((a, b) => a.mo.localeCompare(b.mo)).map((o) => ({ ...o, month: monthOf([o.mo], Object.keys(o.items) as Item[]) })) } : {}),
    }));
    const req = ps.reduce((s, p) => s + p.qty, 0), covered = ps.reduce((s, p) => s + fill.get(p)!.finish, 0);
    const iso = d === BALANCE ? `W${planNo}-balance` : isoOf(d);
    return {
      iso, label: d === BALANCE ? "Balance (earlier weeks)" : formatDate(iso),
      isToday: d === todaySerial, isPast: d === BALANCE || d < todaySerial,
      req, covered, items: SHEET_ITEMS.filter((it) => ps.some((p) => p.item === it)), rows: out,
    };
  });
  return { ...empty, days, req: days.reduce((s, d) => s + d.req, 0), covered: days.reduce((s, d) => s + d.covered, 0) };
}
