// Each MO's figures: done, finished in the shift and on the day, delivered, FG transferred, status, achievement (D115,
// D221), remaining, the delay notes typed for it (H5 S2).
import { N, blank, col, eq, isNum, lc, str, trimS, type Cell } from "./values";
import { eomonth, monthValue } from "./dates";
import { PLAN } from "./layout";


import type { OrderStage, Order, UnitField } from "./types";

import type { InputRecords, ListsRow } from "./inputs/tables";

export interface OrderFiguresOfDeps {
  I: InputRecords;
  calcByKey: Record<string, OrderStage[]>;
  lists: ListsRow[];
  minifs: (key: Cell, stage: string, f: UnitField) => number;
  orders: Order[];
  txDone: (key: Cell, f: UnitField) => number;
  txStatus: Record<number, string>;
}

export function orderFiguresOf(ctx: OrderFiguresOfDeps) {
  const { I, calcByKey, lists, minifs, orders, txDone, txStatus } = ctx;
  // ---------- orders block (Calc AK:BR) ----------
  const { fgt, mof } = I;
  const prior: Cell[][] = [['MO', 'SOI', 'FG Code']]; // header row 2 is inside COUNTIFS($AO$2:AO2,...)
  orders.forEach(function (o) {
    const P = PLAN[o.tab], row = o.row;
    o.soi = col(row, P.soi);
    const an = str(o.soi), dash = an.indexOf('-'); o.project = dash >= 0 ? an.slice(0, dash) : o.soi;
    o.mo = trimS(str(col(row, P.mo)).split('\n').join(' / '));
    o.fgCode = o.fg; o.plannedQty = N(o.qtyRaw);
    if (blank(o.fgCode)) o.moKey = '';
    else {
      const dup = prior.some(function (p) { return eq(p[0], o.mo) && eq(p[1], o.soi) && !blank(p[2]); });
      o.moKey = (o.mo === '' || o.mo === '-' ? 'No MO' : o.mo) + ' | ' + (blank(o.soi) ? '-' : str(o.soi)) + (dup ? ' · ' + o.key : '');
    }
    prior.push([o.mo, o.soi, o.fgCode]);
    if (o.tab === 'TX') {
      o.product = blank(col(row, PLAN.TX.kva)) ? '' : str(col(row, PLAN.TX.kva)) + ' kVA · ' + str(col(row, PLAN.TX.rating));
      o.planMonth = col(row, PLAN.TX.month);
      if (blank(o.planMonth)) o.dueDate = ''; else if (isNum(o.planMonth)) o.dueDate = eomonth(o.planMonth); else { const mv = monthValue(o.planMonth); o.dueDate = mv === null ? '' : eomonth(mv); }
      o.planStatus = txStatus[o.rowIdx];
    } else {
      const PB = PLAN[o.tab as 'MB' | 'LV'];
      o.product = col(row, PB.product);
      o.planMonth = blank(col(row, PB.week)) ? 'Not scheduled' : col(row, PB.week);
      // the plan month (Beda 07-12 11:04: 'Dec-2026' instead of a WEEK, D118): due = its month end; an old 'WEEK n' = the Lists week end
      const mvW = isNum(o.planMonth) ? o.planMonth : monthValue(o.planMonth); let wk: Cell | null = null;
      if (mvW === null) { for (const l of lists) if (eq(l.week, o.planMonth)) { wk = l.weekEnd; break; } }
      o.dueDate = mvW !== null ? eomonth(mvW) : (wk === null ? '' : wk as number);
      o.planStatus = '';
    }
    // AMo = whole units completed in the report month through the report day, as recorded like today's AX / AY (Sheet 2).
    // A unit is done when every component is finished (Beda 05-12 17:18): painted; Core Frame at Welding (its shot blast
    // is not recorded) and Fins at Welding (their last plan stage); Mono Frame / Drain Valve left out. Later stages roll back.
    function mk(f: UnitField) { return o.tab === 'TX' ? txDone(o.key, f) : minifs(o.key, 'Painting', f); }
    o.doneAtOpening = mk('unitsOpening'); o.doneAtDayStart = mk('unitsDayStart'); o.done = mk('unitsDayEnd'); o.doneThisMonth = mk('unitsDayEndInclParts') - mk('unitsMonthStart'); o.finishedDayShift = mk('unitsDayShiftRec') - mk('unitsDayStartInclParts'); o.finishedNightShift = mk('unitsDayEndRec') - mk('unitsDayShiftRec'); o.finishedOnDay = o.finishedDayShift + o.finishedNightShift; o.suppliedNoRecord = mk('unitsDayEndInclParts') - mk('unitsDayEndRec'); o.doneBySupplyOnly = Math.max(0, o.done - mk('unitsDayEndPreMtr')); o.openingOverSupply = [Math.max(0, o.doneAtOpening - mk('unitsMtrOnlyOpening')), Math.max(0, o.doneAtOpening - mk('unitsMtrOnlyDayEnd'))]; // AW0 opening, AWs start of the report day, AW its end; AX / AY = finished by record in its day / night shift; AZm = supplied that day with no record (RULE 4). Paper gaps only: AZc = units in Done at the day's end that the papers since tracking do not show (the MTR to date made them complete); AZo = opening units the MTR supply alone does not confirm [before tracking, through the report day]
    o.area = P.area;
    if (o.tab === 'TX') { o.deliveredOnDay = minifs(o.key, 'Delivery', 'unitsSupplied') - minifs(o.key, 'Delivery', 'unitsSuppliedBefore'); o.deliveredToDate = minifs(o.key, 'Delivery', 'unitsSupplied'); }
    else { o.deliveredOnDay = '—'; o.deliveredToDate = '—'; } // no delivery stage for LV/MB (Beda 05-12 13:44)
    o.rank = o.seq;
    o.loosePieces = (calcByKey[lc(o.key)] || []).reduce(function (s, c) { return s + c.todayPieces; }, 0);
    const parts: string[] = []; (calcByKey[lc(o.key)] || []).forEach(function (c) { if (c.todayPieces > 0) parts.push(str(c.part) + ' ' + lc(str(c.stage)) + ' ' + str(c.todayPieces)); });
    o.looseParts = parts.join('  ·  ');
  });
  const orderByAP: Record<string, Order> = {}; orders.forEach(function (o) { if (o.moKey !== '' && !(lc(o.moKey) in orderByAP)) orderByAP[lc(o.moKey)] = o; });
  orders.forEach(function (o) { o.lineLabel = o.line; });
  const fgtOut = fgt.map(function (r): [Cell, Cell, string] {
    const A = r.date, B = r.moKey, C = r.qty, o = blank(B) ? null : orderByAP[lc(str(B))];
    const F = blank(B) ? '' : (o ? o.lineLabel : ''), G = blank(B) ? '' : (o ? o.fgCode : ''); let H: string;
    if (blank(A) && blank(B) && blank(C)) H = '';
    else if (blank(A) || blank(B) || blank(C)) H = '⚠ Missing data';
    else if (blank(F)) H = '⚠ MO not in plan';
    else if (N(C) <= 0) H = '⚠ Qty must be > 0';
    else H = '✓';
    return [F, G, H];
  });
  const mofOut = mof.map(function (r): [Cell, string] {
    const A = r.date, B = r.moKey, o = blank(B) ? null : orderByAP[lc(str(B))];
    const G = blank(B) ? '' : (o ? o.lineLabel : ''); let H: string;
    if (blank(A) && blank(B)) H = '';
    else if (blank(A) || blank(B)) H = '⚠ Missing data';
    else if (blank(G)) H = '⚠ MO not in plan';
    else if (blank(r.delayReason) && blank(r.action) && blank(r.expectedDelivery)) H = '⚠ Nothing to record';
    else H = '✓';
    return [G, H];
  });
  return { fgt, fgtOut, mof, mofOut };
}
