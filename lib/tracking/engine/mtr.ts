// MTR supply: which BoM of a project an MTR line's MSN stands for (RULE 3, Beda's card 07-12 13:52).
import { N, lc, sumIf, trimS, type Cell, blank, col, isNum, str, addTo } from "./values";
import type { MtrField, OrderStage, Sums, Order, MtrReview, ReportDay } from "./types";
import { serialOfYmd } from "../../domain/rules/calendar";
import { ymd } from "./dates";
import { PLAN, TRACK_START } from "./layout";
import type { InputRecords } from "./inputs/tables";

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

export interface MtrSupplyOfDeps extends ReportDay {
  I: InputRecords;
  MS: number | null;
  mtrMap: Record<string, Cell>;
  orders: Order[];
}

export function mtrSupplyOf(ctx: MtrSupplyOfDeps) {
  const { I, MS, RD, mtrMap, orders, rdNum } = ctx;
  // ---------- MTR keys ----------
  // RULE 3 (Beda's card 07-12 13:52): an MTR supply line counts first on the MOs of its SOI whose BoM = the model written
  // on the line (MSN#, col D), oldest first, and never on an MO of another BoM of that SOI. An MSN one character away
  // from exactly one BoM of the SOI is read as that BoM. A line whose MSN matches no BoM of its SOI goes to the SOI's
  // only BoM, or, when the SOI holds several, to its MOs in order as before. Those lines, and supply over what the MOs of
  // a BoM need, are listed for review on the MTR tab (mtrRev). Sums are keyed SOI | component | BoM ('' = SOI order).
  const soiBoms: Record<string, string[]> = {}, bomName: Record<string, string> = {}; // SOI -> the BoMs of its TX MOs (lower case); bomName: as written in the plan
  orders.forEach(function (o) {
    if (o.tab !== 'TX' || blank(o.bom)) return;
    const k = lc(trimS(col(o.row, PLAN.TX.soi))), a = (soiBoms[k] = soiBoms[k] || []); if (a.indexOf(lc(o.bom)) < 0) a.push(lc(o.bom));
    bomName[lc(o.bom)] = o.bom;
  });
  const mtrUnmapped: Sums = {}; // the MTR item names no library MTR item maps to a component, through the report day: counted nowhere
  const mtrTo: Sums = {}, mtrBefore: Sums = {}, mtrPre: Sums = {}, mtrPreM: Sums = {}; let mtrMax: number | null = null; const mtrRev: MtrReview[] = []; // mtrPre: supplied before tracking started (part of the opening); mtrPreM: before the report month
  let REV_FROM: number|null = null; // the review block looks back to the first day of the month before the report month
  if (rdNum) { const pm = ymd(MS! - 1); REV_FROM = serialOfYmd(pm[0], pm[1], 1); }
  I.mtr.forEach(function (m) {
    const A = m.date; if (isNum(A)) mtrMax = mtrMax === null ? A : Math.max(mtrMax, A);
    if (!isNum(A) || !rdNum) return; // any line in the MTR sheet = delivered, Ready or Done (Beda 05-12 18:43)
    const part = mtrMap[lc(trimS(m.item))]; if (part === undefined || blank(part)) { if (A <= RD && isNum(m.qty)) addTo(mtrUnmapped, trimS(m.item) || '(no product)', m.qty); return; }
    const soi = trimS(m.soi), boms = soiBoms[lc(soi)], mb = msnBom(m.msn, boms), key = soi + '|' + str(part) + '|' + mb.bom;
    if (A <= RD) addTo(mtrTo, key, m.qty);
    if (A < RD) addTo(mtrBefore, key, m.qty);
    if (A < TRACK_START) addTo(mtrPre, key, m.qty);
    if (A < MS!) addTo(mtrPreM, key, m.qty);
    if (A <= RD && A >= REV_FROM! && boms && mb.flag && isNum(m.qty)) mtrRev.push({ d: A, soi: soi, msn: trimS(m.msn), part: str(part), q: m.qty, mtr: trimS(m.mtrNo), flag: mb.flag, bom: mb.bom, boms: boms });
  });
  return { mtrPre, mtrPreM, mtrBefore, mtrTo, mtrMax, REV_FROM, soiBoms, bomName, mtrRev, mtrUnmapped };
}
