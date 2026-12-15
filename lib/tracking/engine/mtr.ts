// MTR supply: which BoM of a project an MTR line's MSN stands for (RULE 3, Beda's card 07-12 13:52).
import { N, lc, sumIf, trimS, type Cell, blank, col, eq, isNum, str, addTo } from "./values";
import type { MtrField, OrderStage, Sums, Order, MtrReview, ReportDay } from "./types";
import { serialOfYmd } from "../../domain/rules/calendar";
import { ymd } from "./dates";
import { PLAN, TRACK_START } from "./layout";
import type { InputRecords, MtrLine } from "./inputs/tables";

// ---------- MTR items (Planning library › Factory settings › MTR items, ADR 0108) ----------
/** An MTR item as the map reads it: the component it supplies, its pair part ('' = the whole component), or an accessory. */
export interface MtrItem { part: Cell; set: string; accessory: boolean }
/** The component word that marks an MTR item as no plan component: an accessory, kept apart from the names not mapped. */
export const MTR_ACCESSORY = "accessory";
/** An MTR item's key: the sheet is typed by hand, so case, dashes, underscores and runs of spaces do not matter
 *  ('HV-Cable Box', 'HV- Cable Box' and 'hv cable box' are one item). */
export const mtrItemKey = (item: unknown): string => lc(str(item)).replace(/[\s_-]+/g, " ").trim();
/** The map read from the library's rows: an item (the first row of an item counts), and a component's pair parts. */
export interface MtrItems { of(item: unknown): MtrItem | undefined; pairParts(part: Cell): string[] }
export function mtrItemsOf(rows: readonly { item: string; part: Cell; set?: string }[]): MtrItems {
  const map: Record<string, MtrItem> = {}, pairs: Record<string, string[]> = {};
  rows.forEach(function (m) {
    const k = mtrItemKey(m.item); if (!k || k in map) return;
    const it = map[k] = { part: m.part, set: lc(trimS(m.set ?? "")), accessory: eq(trimS(m.part), MTR_ACCESSORY) };
    if (it.set && !it.accessory && !blank(it.part)) { const a = (pairs[lc(str(it.part))] = pairs[lc(str(it.part))] || []); if (a.indexOf(it.set) < 0) a.push(it.set); }
  });
  return { of: function (item) { return map[mtrItemKey(item)]; }, pairParts: function (part) { return pairs[lc(str(part))] || []; } };
}

/** One MTR line as the engine counts it: `part` = the component (undefined: not mapped or an accessory), `m.qty` in its
 *  units. A pair's own lines are not in the list: each day of a pair is one line of its own, see mtrCounted. */
export interface MtrCounted { m: MtrLine; part: Cell | undefined; accessory: boolean; pair: boolean }

/** The MTR lines in component units, the one reading of the MTR sheet every count uses (ADR 0108; Beda's card 15-12:
 *  an HV and an LV cable box are one Cable Box). A line of a whole component or an accessory, or one not mapped, is as
 *  written. The lines of a pair (items of one component with a pair part) are summed per project (SOI) + model (the BoM
 *  its MSN stands for, as RULE 3 reads it) + component: a day counts the growth of the smallest part's running total, so a pair counts once both parts went out,
 *  on the day the second one did. That day's line takes the first line of the pair on that day (its MTR #, status…).
 *  `paired` = the pairs' pieces less the units they make (the second box of each pair, and a box waiting for its other). */
export function mtrCounted(lines: readonly MtrLine[], items: MtrItems, soiBoms: Record<string, string[]>): { lines: MtrCounted[]; paired: MtrLine[] } {
  const groups: Record<string, { part: Cell; days: Record<number, Record<string, number>>; first: Record<number, MtrLine> }> = {};
  const gk = (m: MtrLine, part: Cell) => { // the project + the BoM its MSN stands for (RULE 3: a typo or a blank MSN reads as the plan's BoM), else the MSN as written
    const soi = lc(trimS(m.soi)), b = msnBom(m.msn, soiBoms[soi]).bom;
    return soi + '|' + (b || lc(trimS(m.msn))) + '|' + lc(str(part));
  };
  lines.forEach(function (m) {
    const it = items.of(m.item); if (!it || !it.set || it.accessory || blank(it.part) || !isNum(m.date)) return;
    const g = (groups[gk(m, it.part)] = groups[gk(m, it.part)] || { part: it.part, days: {}, first: {} });
    const d = (g.days[m.date] = g.days[m.date] || {}); d[it.set] = (d[it.set] || 0) + (isNum(m.qty) ? m.qty : 0);
    if (!g.first[m.date]) g.first[m.date] = m;
  });
  const units: Record<string, number> = {}; // group|day -> the pairs completed that day
  Object.keys(groups).forEach(function (k) {
    const g = groups[k], members = items.pairParts(g.part), run: Record<string, number> = {}; let prev = 0;
    Object.keys(g.days).map(Number).sort(function (a, b) { return a - b; }).forEach(function (d) {
      Object.keys(g.days[d]).forEach(function (p) { run[p] = (run[p] || 0) + g.days[d][p]; });
      const now = Math.min.apply(null, members.map(function (p) { return run[p] || 0; }));
      units[k + '|' + d] = now - prev; prev = now;
    });
  });
  const out: MtrCounted[] = [], paired: MtrLine[] = [];
  lines.forEach(function (m) {
    const it = items.of(m.item);
    if (!it || !it.set || it.accessory || blank(it.part) || !isNum(m.date)) { out.push({ m: m, part: it && !it.accessory && !blank(it.part) ? it.part : undefined, accessory: !!it && it.accessory, pair: false }); return; }
    const k = gk(m, it.part) + '|' + m.date, u = units[k] || 0;
    paired.push(m);
    if (groups[gk(m, it.part)].first[m.date] === m && u) out.push({ m: { ...m, item: it.part, qty: u }, part: it.part, accessory: false, pair: true });
  });
  return { lines: out, paired: paired };
}

export function near1(a: string, b: string) { // the same text with one character changed, added or missing
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a.charAt(i) === b.charAt(i)) i++;
  return a.length === b.length ? a.slice(i + 1) === b.slice(i + 1) : (a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1));
}
export function msnBom(msn: Cell, boms: string[] | undefined): { bom: string; flag: string } { // the BoM (lower case) an MSN stands for among boms; '' = none (SOI order); flag '' | 'typo' | 'other'
  const m = lc(trimS(msn)); boms = boms || [];
  if (boms.indexOf(m) >= 0) return { bom: m, flag: '' };
  if (boms.length === 1) return { bom: boms[0], flag: m ? 'other' : '' }; // no MSN on the line of a one-BoM project: nothing to review
  const nr = boms.filter(function (b) { return near1(m, b); });
  return nr.length === 1 ? { bom: nr[0], flag: 'typo' } : { bom: '', flag: 'other' };
}
// The MTR supply of each project x component spread over its MOs (RULE 3): first each BoM's own lines to the MOs of that
// BoM in plan order, then the project's pool (lines with no BoM) to what each MO still needs. f = the field filled;
// over (optional) gets what no MO of the plan needs, per SOI | component | BoM.
export function mtrFill(byAA: Record<string, OrderStage[]>, map: Sums, f: MtrField, over?: Sums) {
  Object.keys(byAA).forEach(function (k) {
    const rows = byAA[k].slice().sort(function (a, b) { return a.seq - b.seq; }), left: Sums = {}; let pool = sumIf(map, rows[0].mtrKey + '|');
    rows.forEach(function (c) { // an MO with no BoM in the plan has no bucket of its own: it takes from the project pool only
      const kb = lc(c.order.bom); if (!kb) { c[f] = 0; return; }
      if (!(kb in left)) left[kb] = sumIf(map, c.mtrKey + '|' + kb);
      const t = Math.min(left[kb], c.qty); left[kb] -= t; c[f] = t;
    });
    rows.forEach(function (c) { const t = Math.min(pool, c.qty - N(c[f])); c[f] = N(c[f]) + t; pool -= t; });
    if (over) { // what no MO of the plan needs, per SOI | component | BoM
      Object.keys(left).forEach(function (kb) { if (left[kb] > 0) over[rows[0].mtrKey + '|' + kb] = left[kb]; });
      if (pool > 0) over[rows[0].mtrKey + '|'] = pool;
    }
  });
}

/** Each project (SOI, lower case) -> the BoMs of its TX MOs (lower case), and each BoM as the plan writes it. */
export function soiBomsOf(orders: readonly Order[]): { soiBoms: Record<string, string[]>; bomName: Record<string, string> } {
  const soiBoms: Record<string, string[]> = {}, bomName: Record<string, string> = {};
  orders.forEach(function (o) {
    if (o.tab !== 'TX' || blank(o.bom)) return;
    const k = lc(trimS(col(o.row, PLAN.TX.soi))), a = (soiBoms[k] = soiBoms[k] || []); if (a.indexOf(lc(o.bom)) < 0) a.push(lc(o.bom));
    bomName[lc(o.bom)] = o.bom;
  });
  return { soiBoms, bomName };
}

export interface MtrSupplyOfDeps extends ReportDay {
  I: InputRecords;
  MS: number | null;
  /** The MTR lines in component units (mtrCounted). */
  mtr: { lines: MtrCounted[]; paired: MtrLine[] };
  orders: Order[];
}

export function mtrSupplyOf(ctx: MtrSupplyOfDeps) {
  const { I, MS, RD, mtr, orders, rdNum } = ctx;
  // ---------- MTR keys ----------
  // RULE 3 (Beda's card 07-12 13:52): an MTR supply line counts first on the MOs of its SOI whose BoM = the model written
  // on the line (MSN#, col D), oldest first, and never on an MO of another BoM of that SOI. An MSN one character away
  // from exactly one BoM of the SOI is read as that BoM. A line whose MSN matches no BoM of its SOI goes to the SOI's
  // only BoM, or, when the SOI holds several, to its MOs in order as before. Those lines, and supply over what the MOs of
  // a BoM need, are listed for review on the MTR tab (mtrRev). Sums are keyed SOI | component | BoM ('' = SOI order).
  const { soiBoms, bomName } = soiBomsOf(orders); // SOI -> the BoMs of its TX MOs (lower case); bomName: as written in the plan
  const mtrUnmapped: Sums = {}; // the MTR item names no library MTR item maps to a component, through the report day: counted nowhere
  const mtrAccessory: Sums = {}; // the MTR items the library marks Accessory (no plan component), through the report day
  let mtrPaired = 0; // the pairs' pieces through the report day less the units they make (ADR 0108)
  const mtrTo: Sums = {}, mtrBefore: Sums = {}, mtrPre: Sums = {}, mtrPreM: Sums = {}; let mtrMax: number | null = null; const mtrRev: MtrReview[] = []; // mtrPre: supplied before tracking started (part of the opening); mtrPreM: before the report month
  let REV_FROM: number|null = null; // the review block looks back to the first day of the month before the report month
  if (rdNum) { const pm = ymd(MS! - 1); REV_FROM = serialOfYmd(pm[0], pm[1], 1); }
  I.mtr.forEach(function (m) { if (isNum(m.date)) mtrMax = mtrMax === null ? m.date : Math.max(mtrMax, m.date); });
  if (rdNum) mtr.paired.forEach(function (m) { if (isNum(m.date) && m.date <= RD && isNum(m.qty)) mtrPaired += m.qty; });
  mtr.lines.forEach(function (l) {
    const m = l.m, A = m.date;
    if (!isNum(A) || !rdNum) return; // any line in the MTR sheet = delivered, Ready or Done (Beda 05-12 18:43)
    const part = l.part; if (part === undefined) { if (A <= RD && isNum(m.qty)) addTo(l.accessory ? mtrAccessory : mtrUnmapped, mtrItemKey(m.item) || '(no product)', m.qty); return; }
    if (A <= RD && l.pair) mtrPaired -= N(m.qty);
    const soi = trimS(m.soi), boms = soiBoms[lc(soi)], mb = msnBom(m.msn, boms), key = soi + '|' + str(part) + '|' + mb.bom;
    if (A <= RD) addTo(mtrTo, key, m.qty);
    if (A < RD) addTo(mtrBefore, key, m.qty);
    if (A < TRACK_START) addTo(mtrPre, key, m.qty);
    if (A < MS!) addTo(mtrPreM, key, m.qty);
    if (A <= RD && A >= REV_FROM! && boms && mb.flag && isNum(m.qty)) mtrRev.push({ d: A, soi: soi, msn: trimS(m.msn), part: str(part), q: m.qty, mtr: trimS(m.mtrNo), flag: mb.flag, bom: mb.bom, boms: boms });
  });
  return { mtrPre, mtrPreM, mtrBefore, mtrTo, mtrMax, REV_FROM, soiBoms, bomName, mtrRev, mtrUnmapped, mtrAccessory, mtrPaired };
}
