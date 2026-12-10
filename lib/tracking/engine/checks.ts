// The engine's own checks of a run (the Check tab, out.check): every rule's figures against the others, OK / FAIL with the
// first rows off (H5 S2; S5 makes each one a typed test as well).
import { N, blank, eq, isNum, lc, str, type Cell, type Grid } from "./values";

import { type Line } from "./layout";


import { ek } from "./report/format";
import type { OrderStage, Order, Sums, PlanOut, CalcNum, LineFigures, DashRaw, PartsProgress } from "./types";

import type { GapsRaw } from "./types";
import type { ProductionRecord } from "./inputs/tables";

export interface SelfCheckDeps {
  LN3: [string, string[]][];
  readonly calc: OrderStage[];
  calcByKey: Record<string, OrderStage[]>;
  gapsOut: { top: string; rows: string[][]; raw: GapsRaw; off: boolean; } | { rows: Grid; raw: GapsRaw; top: string; off?: undefined; };
  heatLog: Grid;
  lineShift: (l: string, s: string, p: string, shift: string) => number;
  log: ProductionRecord[];
  logIJ: [string, Cell, ...string[]][];
  orders: Order[];
  partsProgress: () => PartsProgress[];
  planOut: Record<Line, PlanOut>;
  raw: DashRaw;
  rollGrp: Record<string, OrderStage[]>;
  txTwins: (f: (bend: OrderStage, cut: OrderStage) => void) => void;
}

export function selfChecks(ctx: SelfCheckDeps) {
  const { LN3, calcByKey, gapsOut, heatLog, lineShift, log, logIJ, orders, partsProgress, planOut, raw, rollGrp, txTwins } = ctx;

  // ---------- consistency check (Beda 07-12 12:17): the same number is the same wherever it shows ----------
  // rows [check, 'OK' | 'FAIL', what was compared (+ what is off)]; Code.gs shows them on the hidden 'Rules' tab and
  // warns on a FAIL. Each check compares two places that are computed apart, or a rule the numbers must keep.
  function selfCheck(dlOut: { n: number }) {
    const out: Grid = [], live = orders.filter(function (o) { return o.plannedQty > 0; });
    function chk(name: string, bad: string[], what: string) { out.push(checkRow(name, bad, what)); }
    function mo(o: Order) { return o.mo || String(o.key); }
    chk('Tie-out per MO', live.filter(function (o) { return N(o.doneAtDayStart) + N(o.finishedDayShift) + N(o.finishedNightShift) + N(o.suppliedNoRecord) !== N(o.done); }).map(mo),
      'Done at start + Finished by record + Supplied, no painting record = Done (' + live.length + ' MOs)');
    chk('Done inside the plan', live.filter(function (o) { return !(0 <= N(o.doneAtOpening) && N(o.doneAtOpening) <= N(o.doneAtDayStart) && N(o.doneAtDayStart) <= N(o.done) && N(o.done) <= o.plannedQty); }).map(mo),
      '0 <= opening <= Done at start <= Done <= Planned');
    chk('Remaining per MO', live.filter(function (o) { return N(o.remaining) !== Math.max(0, o.plannedQty - N(o.done)); }).map(mo), 'Remaining = Planned - Done');
    const scopes = ([['all MOs', raw.lines]] as [string, LineFigures[]][]).concat(Object.keys(raw.byMon).map(function (lb): [string, LineFigures[]] { return [lb, raw.byMon[lb].lines]; })), offT: string[] = [], offR: string[] = [];
    scopes.forEach(function (sc) { sc[1].forEach(function (L, i) {
      if (L.st + L.mkD + L.mkN + L.supA !== L.dn) offT.push(LN3[i][0] + ' ' + sc[0] + ': ' + L.st + ' + ' + (L.mkD + L.mkN) + ' + ' + L.supA + ' <> ' + L.dn);
      if (L.left !== L.req - L.dn) offR.push(LN3[i][0] + ' ' + sc[0]);
    }); });
    chk('Tie-out per line', offT, 'the same three terms on the Dashboard lines, all MOs and each plan month (' + scopes.length + ' scopes)');
    chk('Tiles: Planned - Done = Remaining', offR, 'per line, all MOs and each plan month');
    const offP: string[] = [];
    ([['TX', 0], ['LV', 1], ['MB', 2]] as [Line, number][]).forEach(function (x) {
      const po = planOut[x[0]], t = [0, 0]; if (!po || !po.sum) return;
      po.sum.forEach(function (r) { t[0] += N(r[0]); t[1] += N(r[1]); });
      const L = raw.lines[x[1]];
      if (t[0] !== L.req || t[1] !== L.dn) offP.push(x[0] + ' Plan ' + t[0] + ' / ' + t[1] + ' <> tile ' + L.req + ' / ' + L.dn);
    });
    chk('Plan tabs = Dashboard tiles', offP, 'Planned and Done summed down each plan tab = the line on the Dashboard (all MOs)');
    let nDel = 0; raw.lines.forEach(function (L) { nDel += L.del; });
    chk('Delayed MOs tab = tiles', dlOut.n === nDel ? [] : ['tab ' + dlOut.n + ' <> tiles ' + nDel], 'the MOs listed on Delayed MOs = the Delayed count of the three lines');
    const offS: string[] = [];
    Object.keys(rollGrp).forEach(function (k) { let later: OrderStage | null = null; rollGrp[k].forEach(function (c) { // last stage first
      if (later && c.pcsDayEnd < Math.min(later.pcsDayEnd, c.qty)) offS.push(str(c.moKey) + ' ' + str(c.part) + ' ' + str(c.stage));
      later = c;
    }); });
    chk('Stage order', offS, 'an earlier stage of a component never shows less than a later one');
    const offB: string[] = [], dayBal: Sums = {}; // TX: bending = cutting (D148): the day's units, its pieces, and the plan cells
    const txParts2: Record<string, 1> = {}; ctx.calc.forEach(function (c) { if (c.order.tab === 'TX' && (eq(c.stage, 'Cutting') || eq(c.stage, 'Bending'))) txParts2[str(c.part)] = 1; });
    Object.keys(txParts2).forEach(function (p) {
      ['Day', 'Night'].forEach(function (sh) { if (lineShift('TX', 'Bending', p, sh) !== lineShift('TX', 'Cutting', p, sh)) offB.push(p + ' ' + lc(sh) + ' units'); });
    });
    partsProgress().forEach(function (x) {
      const cut = eq(x.stage, 'Cutting'); if (x.line !== 'TX' || !(cut || eq(x.stage, 'Bending'))) return;
      const k = str(x.ref) + ' ' + str(x.part); dayBal[k] = (dayBal[k] || 0) + (cut ? 1 : -1) * (x.units * 1e6 + x.leftPcs);
    });
    Object.keys(dayBal).forEach(function (k) { if (dayBal[k]) offB.push(k + ' pieces of the day'); });
    txTwins(function (b, c) { if ((['opening', 'pcsDayEnd', 'pcsToDate', 'todayDayShift', 'todayNightShift', 'todayPieces'] satisfies CalcNum[]).some(function (f) { return b[f] !== c[f]; })) offB.push(str(c.moKey) + ' ' + str(c.part) + ' MO cells'); });
    chk('TX bending = cutting', offB, 'transformers: units and pieces of the report day at Bending = at Cutting, per component; per MO + component the opening, the day and the pieces done at Bending = at Cutting');
    const byMO: Record<string, number[]> = {}, offH: string[] = []; // the component table against the MO cells it must add up (as on MO Items, up to the report day)
    orders.forEach(function (o) { (calcByKey[lc(o.key)] || []).forEach(function (c) {
      const k = ek(o.lineLabel) + '|' + ek(c.stage) + '|' + ek(c.part), t = (byMO[k] = byMO[k] || [0, 0]); t[0] += N(c.pcsDayEnd); t[1] += N(c.qty);
    }); });
    heatLog.forEach(function (h) {
      const t = byMO[ek(h[1]) + '|' + ek(h[2]) + '|' + ek(h[3])] || [0, 0], e = t[1] === 0 ? '—' : Math.min(1, t[0] / t[1]);
      if (e !== h[4] && !(isNum(e) && isNum(h[4]) && Math.abs(e - h[4]) < 1e-9)) offH.push(h[0] + ' ' + h[2] + ': table ' + h[4] + ' <> MO cells ' + e);
    });
    chk('Component progress = MO cells', offH, 'each cell of the Dashboard component table = pieces done up to the report day / required, summed over the MOs (' + heatLog.length + ' cells)');
    const gSup = gapsOut.raw.sup, gOpen = gapsOut.raw.supOpen, gOp = gapsOut.raw.opUnits, gOp0 = gapsOut.raw.opUnits0; // gapsOut.off: a day before tracking has no gap list
    chk('Paper gaps = Dashboard', gapsOut.off || (gSup === raw.lines[0].supA && gOpen <= raw.lines[0].dn && gOp <= gOp0) ? [] : ['tab ' + gSup + ' / open ' + gOpen + ' <> line ' + raw.lines[0].supA + ' / done ' + raw.lines[0].dn + ' · opening not confirmed ' + gOp + ' > ' + gOp0],
      'TX units supplied with no painting record listed on Paper gaps = the Dashboard line; still open and opening not confirmed stay inside Done and the opening');
    chk('Log rows checked', log.map(function (r, i) { return isNum(r.date) && isNum(r.qty) && blank(logIJ[i][0]) ? 'Log row ' + (i + 2) : ''; }).filter(String), 'every dated Log row with a qty has its Check text');
    return out;
  }
  return { selfCheck };
}
/** One line of the Check tab: the check, OK or FAIL, what it compares and the first rows that are off. */
export function checkRow(name: string, bad: string[], what: string): Cell[] { return [name, bad.length ? 'FAIL' : 'OK', what + (bad.length ? '   ·   ' + bad.length + ' off: ' + bad.slice(0, 5).join(', ') : '')]; }
