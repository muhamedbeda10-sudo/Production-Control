// The figures of every MO stage: records placed on the MOs per cut window (D133, D149), MTR supply spread over the MOs
// (RULE 3), pieces done with the floors along the route (D136, D131, D148), whole units, the report day's figures (RULE 4)
// (H5 S2).
import { N, blank, col, eq, isNum, lc, str, floor, fmtInt, sumIf, type Cell } from "./values";
import { inCountLabel } from "./counts";
import { PLAN, STAGES } from "./layout";
import { mtrFill } from "./mtr";
import { at3, bomKey, moNo, pinSum, fillUnits } from "./stages";
import type { Routing } from "../../domain/rules/routing";
import type { BendFloor, ClosedUnits, OrderStage, DoneField, Effect, Order, Placed, Sums, CutKey, Trio, Route, UnitField, SomeCuts, Cuts, LogView, ReportDay } from "./types";
import type { LogPlaced } from "./result";
import { notPlacedOf } from "./placement";
import { openWorkOf } from "./openWork";
import { achievementOf } from "./achievement";

export interface StageFiguresOfDeps extends LogView, ReportDay {
  routing: Routing;
  PCS_ONLY: string;
  allocZ: (list: OrderStage[], total: number, cuts: CutKey[], spill?: Sums | null, pmM?: SomeCuts, pmB?: SomeCuts, pmZ?: SomeCuts, capOf?: (c: OrderStage) => number) => number[];
  bpB: Cuts;
  bpM: Cuts;
  bpS: Cuts;
  bpZ: Cuts;
  calc: OrderStage[];
  eff: Effect[];
  isOk: (i: number) => boolean;
  mtrBefore: Sums;
  mtrPre: Sums;
  mtrPreM: Sums;
  mtrTo: Sums;
  pinBE: SomeCuts;
  pinME: SomeCuts;
  pinZE: SomeCuts;
  routeOf: (bk: string, part: Cell) => Route | null;
  sAll: Sums;
  sBefore: Sums;
  sBeforeM: Sums;
  sOn: Sums;
  sOnDay: Sums;
  sOnDayE: Sums;
  sOnE: Sums;
  txTwins: (f: (bend: OrderStage, cut: OrderStage) => void) => void;
  wholeU: Record<string, [number, number][]>;
}

export function stageFiguresOf(ctx: StageFiguresOfDeps) {
  const { PCS_ONLY, allocZ, bpB, bpM, bpS, bpZ, calc, eff, isOk, log, logIJ, logX, mtrBefore, mtrPre, mtrPreM, mtrTo, pinBE, pinME, pinZE, rdNum, routeOf, routing, sAll, sBefore, sBeforeM, sOn, sOnDay, sOnDayE, sOnE, txTwins, wholeU } = ctx;
  // ---------- Calc per row ----------
  const byZ: Record<string, OrderStage[]> = {}, byAA: Record<string, OrderStage[]> = {};
  calc.forEach(function (c) { (byZ[lc(c.groupKey)] = byZ[lc(c.groupKey)] || []).push(c); });
  // TX Delivery rows: AA = the MTR key (SOI | component); the supply fills the MOs of its BoM oldest first (mtrFill):
  // AE0 = supplied before tracking started (part of the opening), AF before the report day, AE through it
  calc.forEach(function (c) {
    c.mtrKey = (c.order.tab === 'TX' && eq(c.stage, 'Delivery')) ? str(c.order.row[PLAN.TX.soi] === undefined ? '' : col(c.order.row, PLAN.TX.soi)) + '|' + str(c.part) : '';
    if (c.mtrKey !== '') (byAA[lc(c.mtrKey)] = byAA[lc(c.mtrKey)] || []).push(c);
  });
  const rollGrp: Record<string, OrderStage[]> = {}; // the rows of one MO + component, last stage first
  calc.forEach(function (c) { const k = lc(c.moKey) + '|' + lc(str(c.part)); (rollGrp[k] = rollGrp[k] || []).push(c); });
  Object.keys(rollGrp).forEach(function (k) { rollGrp[k].sort(function (a, b) { return STAGES.indexOf(str(b.stage)) - STAGES.indexOf(str(a.stage)); }); });
  calc.forEach(function (c) { if (c.mtrKey === '') c.mtrPreTracking = c.mtrToDay = c.mtrBeforeDay = c.mtrBeforeMonth = ''; });
  const overPre: Sums = {}, overTo: Sums = {};
  mtrFill(byAA, mtrPre, 'mtrPreTracking', overPre); mtrFill(byAA, mtrPreM, 'mtrBeforeMonth'); mtrFill(byAA, mtrBefore, 'mtrBeforeDay'); mtrFill(byAA, mtrTo, 'mtrToDay', overTo);
  // supplied since tracking started and needed by no MO of the plan (older over-supply is history, it stays out)
  const mtrOver = Object.keys(overTo).map(function (k) { const p = k.split('|'); return { aa: p[0] + '|' + p[1], bom: p[2], q: overTo[k] - (overPre[k] || 0) }; }).filter(function (x) { return x.q > 0; });
  const spillA: Sums = {};
  Object.keys(byZ).forEach(function (z) {
    const list = byZ[z].slice().sort(function (a, b) { return a.seq - b.seq; });
    const M = sumIf(sBefore, z), Nd = sumIf(sOnDay, z), O = sumIf(sOn, z);
    const gp = allocZ(list, M, ['b']), gq = allocZ(list, M + Nd, ['b', 'd']), gr = allocZ(list, M + O, ['b', 'o']), ga = allocZ(list, sumIf(sAll, z), ['a'], spillA);
    const gqE = allocZ(list, M + sumIf(sOnDayE, z), ['b', 'd'], null, pinME, pinBE, pinZE), grE = allocZ(list, M + sumIf(sOnE, z), ['b', 'o'], null, pinME, pinBE, pinZE);
    const gm = allocZ(list, sumIf(sBeforeM, z), ['m']); // done before the report month (Sheet 2)
    list.forEach(function (c, j) { c.placedDayShiftUnits = gqE[j]; c.placedDayUnits = grE[j]; c.placedBeforeMonth = gm[j]; });
    list.forEach(function (c, j) { c.poolBefore = M; c.poolDayShift = Nd; c.poolDay = O; c.placedBefore = gp[j]; c.placedDayShift = gq[j]; c.placedDay = gr[j]; c.placedAll = ga[j]; });
    if (sumIf(bpS.a, z)) { // the TX bending papers on these MOs (D152), over the bending opening as typed
      const bpAt = function (cuts: CutKey[]) { return allocZ(list, pinSum(bpS, cuts, z), cuts, null, bpM, bpB, bpZ, function (c) { return Math.max(c.qty - c.openingTyped, 0); }); };
      const bP = bpAt(['b']), bQ = bpAt(['b', 'd']), bR = bpAt(['b', 'o']), bA = rdNum ? bR : bpAt(['a']), bPM = bpAt(['m']);
      list.forEach(function (c, j) { c.bendPapers = { pcsDayStart: c.openingTyped + bP[j], pcsDayShift: c.openingTyped + bQ[j], pcsDayEnd: c.openingTyped + bR[j], pcsToDate: c.openingTyped + bA[j], pcsMonthStart: c.openingTyped + bPM[j] }; });
    }
  });
  // Placed on MO (Beda 05-12 19:05): the MO(s) each Log row's qty landed on, in allocZ's order (MO pin, BoM pin,
  // then oldest MO first), rows by date, Day before Night. Column E stays the user's pin; this is output only.
  const placedRow: (Placed | null)[] = log.map(function () { return null; }); // per Log row: { o: MO labels, m: qty per MO, un: qty not placed, ko: [[order, qty]] }
  const { notPlacedWhy } = notPlacedOf({ byZ, log, logX, placedRow });
  const logPlaced: LogPlaced[] = log.map(function () { return { placements: [], byUnits: false }; }); // per Log row: the orders its Placed text names (#277)
  const pendO: (Order | null)[] = log.map(function () { return null; }); // per part Log row whose unit is not complete yet: the order the next unit goes to (Details)
  (function () {
    const got = placedRow, byZe: Record<string, Effect[]> = {};
    const mosOf: Record<string, string[]> = {}; // per label: the MOs its plan row's MO cell holds ('A + B'), none for 'SOI x'
    function moLbl(c: OrderStage) {
      const t = c.order.tab, m = str(col(c.order.row, PLAN[t].mo)), l = m || ('SOI ' + str(col(c.order.row, PLAN[t].soi)));
      if (!mosOf[l]) mosOf[l] = m ? m.split(/\s*\+\s*/).filter(Boolean) : [];
      return l;
    }
    function placementOf(l: string, units: number | null) { return { mo: l, mos: mosOf[l] || [], units: units }; }
    function slotE(e: Effect) { return isNum(e.date) ? e.date * 2 + (eq(e.shift, 'Night') ? 1 : 0) : 1e12; }
    function credit(e: Effect, lbl: string, u: number, rt: Route | null | undefined, ord: Order) { // rt: placed by a paper BoM correction; ord: the plan row (Details)
      if (e.mirrored) return;
      (e.row !== undefined ? [e.row] : e.rows || []).forEach(function (i) {
        const g: Placed = (got[i] = got[i] || { labels: [], qtyBy: {}, notPlaced: 0 }); if (!g.qtyBy[lbl]) { g.qtyBy[lbl] = 0; g.labels.push(lbl); } g.qtyBy[lbl] += u;
        g.byOrder = g.byOrder || []; const kk = g.byOrder.filter(function (x) { return x[0] === ord; })[0]; if (kk) kk[1] += u; else g.byOrder.push([ord, u]);
        if (rt) { g.rerouted = (g.rerouted || 0) + u; g.rerouteWhy = rt.why; g.rerouteMOs = g.rerouteMOs || []; if (g.rerouteMOs.indexOf(lbl) < 0) g.rerouteMOs.push(lbl); if (e.row === undefined) g.rows = e.rows; }
      });
    }
    eff.forEach(function (e) { if (!isNum(e.qty) || e.qty <= 0) return; const z = lc(str(e.fg) + '|' + str(e.stage) + '|' + str(e.part)); (byZe[z] = byZe[z] || []).push(e); });
    Object.keys(byZe).forEach(function (z) {
      const list = (byZ[z] || []).slice().sort(function (a, b) { return a.seq - b.seq; }), cap = list.map(function (c) { return c.placedAll || 0; });
      const es = byZe[z].slice().sort(function (a, b) { return slotE(a) - slotE(b); }), left = es.map(function (e) { return e.qty as number; });
      function take(k: number, ok: (c: OrderStage) => boolean, rt?: Route) { const e = es[k]; list.forEach(function (c, j) { if (left[k] <= 0 || cap[j] <= 0 || !ok(c)) return; const u = Math.min(left[k], cap[j]); cap[j] -= u; left[k] -= u; credit(e, moLbl(c), u, rt, c.order);
        if (e.row !== undefined ? !e.mirrored : e.programs) { const wk = lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part); (wholeU[wk] = wholeU[wk] || []).push([slotE(e), u]); } }); } // whole-component rows: units made with all their parts (nkCut)
      es.forEach(function (e, k) { if (e.pinMO) take(k, function (c) { return lc(c.moKey) === e.pinMO; }); });
      es.forEach(function (e, k) { // what its MO did not need: the other MOs of the same BoM (any MO on a line without BoMs)
        if (!e.pinMO) return; const own = list.filter(function (c) { return lc(c.moKey) === e.pinMO; })[0]; if (!own) return;
        const bk = bomKey(own); take(k, bk ? function (c) { return bomKey(c) === bk; } : function () { return true; });
      });
      es.forEach(function (e, k) { if (e.pinBOM) take(k, function (c) { return bomKey(c) === e.pinBOM; }); });
      es.forEach(function (e, k) { // paper BoM corrected (ROUTE): the rest goes to the listed MO(s)
        const own = e.pinMO ? list.filter(function (c) { return lc(c.moKey) === e.pinMO; })[0] : null, rt = routeOf(e.pinBOM || (own ? bomKey(own) : ''), e.part);
        if (rt) take(k, function (c) { return rt!.mo[moNo(c)] === 1; }, rt);
      });
      es.forEach(function (e, k) {
        if (!e.pinMO && !e.pinBOM) take(k, function () { return true; }); // FG only: any open MO of the FG
        if (left[k] > 0 && !e.mirrored) (e.row !== undefined ? [e.row] : e.rows || []).forEach(function (i) { // units made of part rows: shared by those rows
          const g: Placed = (got[i] = got[i] || { labels: [], qtyBy: {}, notPlaced: 0 }); g.notPlaced += left[k]; if (e.row === undefined) g.rows = e.rows;
        });
      });
    });
    function nextMO(i: number) { // part rows whose unit is not complete yet: the MO the next unit goes to
      const x = logX[i], z = lc(str(log[i].fg) + '|' + str(x.stage) + '|' + str(log[i].part)), list = (byZ[z] || []).slice().sort(function (a, b) { return a.seq - b.seq; });
      const c = list.filter(function (c) { return x.pinMO ? lc(c.moKey) === x.pinMO : (!x.pinBOM || bomKey(c) === x.pinBOM); }).filter(function (c) { return c.needed > (c.placedAll || 0); })[0];
      if (!c) return 'unit not complete yet';
      pendO[i] = c.order;
      const l = moLbl(c);
      logPlaced[i] = { placements: [placementOf(l, null)], byUnits: false };
      return l + ' · unit not complete yet';
    }
    log.forEach(function (r, i) {
      const x = logX[i], g = got[i]; let t = '';
      if (isOk(i) && isNum(r.qty)) {
        if (x.step) t = x.shot ? 'shot blasting · not on the plan' : 'weld step · not on the plan';
        else if (logIJ[i][0].indexOf(PCS_ONLY) === 0) t = 'pieces only · not on the plan';
        else if (x.inCount !== undefined) t = inCountLabel(x.inCount) + ' · not added again';
        else if (!g && x.countedByCut) t = 'TX bending = cutting: production counts by the cutting paper; on the plan it counts only where it shows more than the cutting papers';
        else if (x.noOrder) t = 'no order for its model yet';
        else if (g) {
          const per = x.partNos.length || x.programs ? ' units' : (x.pcsPerUnit ? ' units (' + x.pcsPerUnit + ' pcs each)' : '');
          // the orders the text names, by name (#277): the MOs it was put on, with their units
          logPlaced[i] = { placements: g.labels.map(function (l) { return placementOf(l, g.qtyBy[l]); }), byUnits: g.labels.length > 0 && per !== '' };
          t = g.labels.map(function (l) { return l + ' ×' + fmtInt(g.qtyBy[l]) + per; }).join(' · ') + (g.notPlaced > 0 ? (g.labels.length ? ' · ' : '') + fmtInt(g.notPlaced) + (g.rows ? ' units' : '') + ' not placed' : '') + (x.countedByCut ? ' · ' + fmtInt(x.countedByCut) + ' counted by the cutting paper (TX bending = cutting)' : '');
        } else if (x.partNos.length && !x.map) t = 'not counted: no parts map';
        else if (x.programs) t = 'unit not complete yet: a program of it has not run';
        else if (x.partNos.length || x.pcsPerUnit) t = nextMO(i);
        else t = 'not placed';
      }
      logIJ[i].push(t);
    });
  })();
  // Check column (audit 05-12): a ✓ row stays counted, but says when its qty could not all go where it was meant to.
  (function () {
    function note(i: number, t: string) { if (logIJ[i][0].charAt(0) === '✓' && logIJ[i][0].indexOf(t) < 0) logIJ[i][0] = (logIJ[i][0] === '✓' ? '✓' : logIJ[i][0]) + ' · ' + t; }
    log.forEach(function (r, i) {
      const x = logX[i]; if (!isOk(i) || x.step || !isNum(r.qty)) return;
      const why = notPlacedWhy(i), g = placedRow[i];
      if (why) note(i, why[1]);
      if (g && g.rerouted) note(i, fmtInt(g.rerouted) + (g.rows ? (g.rerouted === 1 ? ' unit' : ' units') : '') + ' counted on ' + g.rerouteMOs!.join(' + ') + ': the paper wrote the wrong BoM (' + g.rerouteWhy + ')');
      let sp = x.pinMO ? spillA['MO:' + x.pinMO + '|' + lc(str(x.stage) + '|' + str(r.part))] : 0;
      sp = Math.max((sp || 0) - (g ? g.notPlaced : 0), 0); // only what really landed on another MO of its BoM
      if (sp > 0) note(i, fmtInt(sp) + ' went to another MO: this MO needed less');
    });
  })();
  calc.forEach(function (c) {
    let L = 0; (byZ[lc(c.groupKey)] || []).forEach(function (d) { if (d.seq < c.seq) L += d.needed; }); c.neededAhead = L;
    // pieces done: OP at the opening, P before the report day, Q through its day shift, R through the whole day, AI to
    // date; QE / RE = Q / R with part-level work as the day's own units; PM before the report month
    c.pcsOpening = Math.max(c.opening, N(c.mtrPreTracking));
    c.pcsDayStart = c.opening + c.placedBefore; c.pcsDayShift = c.opening + c.placedDayShift; c.pcsDayEnd = c.opening + c.placedDay; c.pcsToDate = rdNum ? c.pcsDayEnd : c.opening + c.placedAll; // to date = through the report day: an older day shows no later paper (ADR 0143)
    c.pcsDayShiftInclParts = c.pcsDayShiftRec = c.opening + c.placedDayShiftUnits; c.pcsDayEndInclParts = c.pcsDayEndRec = c.opening + c.placedDayUnits; c.pcsMonthStart = (c.openingAtMonth ?? c.opening) + (c.placedBeforeMonth || 0); // QF / RF: by record (RULE 4), see the roll-back
    c.todayDayShift = c.placedDayShiftUnits - c.placedBefore; c.todayNightShift = c.placedDayUnits - c.placedDayShiftUnits; c.todayPieces = c.placedDayUnits - c.placedBefore; // report day = the day's own units (Beda 06-12)
    if (c.bendPapers) { // a TX Bending row: never less than its bending papers show (D152); Cutting follows in the roll-back
      (['pcsDayStart', 'pcsDayShift', 'pcsDayEnd', 'pcsToDate', 'pcsMonthStart'] satisfies (keyof BendFloor)[]).forEach(function (f) { c[f] = Math.max(c[f], c.bendPapers![f]); });
      c.pcsDayShiftInclParts = Math.max(c.pcsDayShiftInclParts, c.bendPapers.pcsDayShift); c.pcsDayEndInclParts = Math.max(c.pcsDayEndInclParts, c.bendPapers.pcsDayEnd);
      c.pcsDayShiftRec = Math.max(c.pcsDayShiftRec, c.bendPapers.pcsDayStart); c.pcsDayEndRec = Math.max(c.pcsDayEndRec, c.bendPapers.pcsDayStart); // by record (RULE 4): the bending papers of the day are no production of the day, as the MTR of the day is not
    }
    // Paper gaps only (no plan, tile or report reads these): P0 / R0 = P / R with the MTR as it stood before tracking
    // (what the papers alone give since 03-12); ZO / ZR = no typed opening and no Log, the MTR supply alone (before
    // tracking / through the report day). g0 = by record at the opening, the day's start and its end, before any floor of
    // the roll-back (a TX Bending row: the larger of its cutting copy and its bending papers, D152, so a short cutting
    // paper is listed as recorded below a later stage).
    c.pcsDayStartPreMtr = c.pcsDayStart; c.pcsDayEndPreMtr = c.pcsDayEnd; c.mtrOnlyOpening = c.mtrOnlyDayEnd = 0; c.recordedTrio = [c.opening, c.pcsDayStart, c.pcsDayEnd];
  });
  calc.forEach(function (c) {
    if (c.mtrKey === '') { c.unitsSupplied = c.unitsSuppliedBefore = ''; return; }
    c.unitsSupplied = blank(c.perUnit) ? '' : floor(N(c.mtrToDay) / N(c.perUnit)); c.unitsSuppliedBefore = blank(c.perUnit) ? '' : floor(N(c.mtrBeforeDay) / N(c.perUnit));
    // TODAY Delivery per MO = MTR supplied on the report day (Beda 05-12 18:34); MTR has no shift: whole day in every shift view
    const dl = Math.max(0, N(c.mtrToDay) - N(c.mtrBeforeDay)); if (dl > 0) { c.todayDayShift = Math.max(c.todayDayShift, dl); c.todayNightShift = Math.max(c.todayNightShift, dl); c.todayPieces = Math.max(c.todayPieces, dl); }
  });
  // Beda 05-12 14:17: recording lagged, so (1) supplied per MTR = delivered (TX), and (2) a later stage done means every earlier
  // stage of that part is done: the MTR and a later stage are a FLOOR under what the Log says, never added to it.
  // ONE function for every 'pieces done' field (audit 07-12 13:26; Beda 12:17: one function per metric): the opening, the
  // start of the report day, the end of its day shift, its end and to date are all rolled back the same way, so
  //   Done at the day's start + Finished on the day = Done at the day's end, and a day starts where the day before ended.
  // RULE 4 (Beda's card 07-12 13:56): the production of a day counts by RECORD only. QF / RF = the day's Log on top of
  // what was known at its start (the MTR to the day BEFORE as floor): X1 / Y1 = the units after the day shift / at the end
  // of the day by record. A unit known complete only because the MTR of that day shows it supplied is not production of
  // the day: it is 'supplied, no painting record' (Y0 - Y1) and stays in Done. So, per MO, line and scope:
  //   Done at the day's start + Finished by record + Supplied without record = Done at the day's end.
  // Today's pieces (S, T, U) stay as recorded.
  const DONE_F: DoneField[] = ['pcsOpening', 'pcsDayStart', 'pcsDayShift', 'pcsDayEnd', 'pcsToDate', 'pcsDayShiftInclParts', 'pcsDayEndInclParts', 'pcsDayShiftRec', 'pcsDayEndRec', 'pcsMonthStart', 'pcsDayStartPreMtr', 'pcsDayEndPreMtr', 'mtrOnlyOpening', 'mtrOnlyDayEnd'];
  function lift3(c: OrderStage, was: Trio): Trio { const now = at3(c); return [now[0] - was[0], now[1] - was[1], now[2] - was[2]]; } // what a rule added to them
  // #797 (Beda 15-12: what welding or painting closes closes what comes before it): the units welded, painted or supplied
  // beyond a stage are kept on it (closedLater), a floor under its parts' pieces, the parts that are not key too (partPieces.ts
  // pcsDone; the key parts follow the floored units already). Bending closes no part here: its papers are pieces (ADR 0018).
  const W_AT = STAGES.indexOf('Welding');
  Object.keys(rollGrp).forEach(function (k) {
    const m = {} as Record<DoneField, number>; DONE_F.forEach(function (f) { m[f] = 0; });
    const w: ClosedUnits = { pcsDayEnd: 0, pcsToDate: 0, pcsOpening: 0 }; // the most units a later stage from Welding on closed
    rollGrp[k].forEach(function (c) { // last stage first
      if (c.mtrKey !== '' && isNum(c.mtrToDay)) { (['pcsDayStart', 'pcsDayShiftRec', 'pcsDayEndRec'] satisfies DoneField[]).forEach(function (f) { c[f] = Math.max(c[f], N(c.mtrBeforeDay)); }); (['pcsDayShift', 'pcsDayEnd', 'pcsToDate', 'pcsDayShiftInclParts', 'pcsDayEndInclParts'] satisfies DoneField[]).forEach(function (f) { c[f] = Math.max(c[f], N(c.mtrToDay)); }); c.pcsMonthStart = Math.max(c.pcsMonthStart, N(c.mtrBeforeMonth));
        (['pcsDayStartPreMtr', 'pcsDayEndPreMtr', 'mtrOnlyOpening'] satisfies DoneField[]).forEach(function (f) { c[f] = Math.max(c[f], N(c.mtrPreTracking)); }); c.mtrOnlyDayEnd = Math.max(c.mtrOnlyDayEnd, N(c.mtrToDay)); }
      DONE_F.forEach(function (f) { c[f] = Math.max(c[f], Math.min(m[f], c.qty)); m[f] = Math.max(m[f], c[f]); });
      c.closedLater = { pcsDayEnd: Math.min(w.pcsDayEnd, c.qty), pcsToDate: Math.min(w.pcsToDate, c.qty), pcsOpening: Math.min(w.pcsOpening, c.qty) };
      if (STAGES.indexOf(str(c.stage)) >= W_AT) { w.pcsDayEnd = Math.max(w.pcsDayEnd, c.pcsDayEnd); w.pcsToDate = Math.max(w.pcsToDate, c.pcsToDate); w.pcsOpening = Math.max(w.pcsOpening, c.pcsOpening); }
      fillUnits(c);
      c.flooredTrio = at3(c); c.flooredPreMtrTrio = [c.pcsOpening, c.pcsDayStartPreMtr, c.pcsDayEndPreMtr]; // after the floors: with the MTR to date / with the MTR before tracking only
    });
  });
  // TX fins (Beda 07-12 13:01, card 'tank painted = its fins are welded'): Fins welding of an MO = max(recorded, Tank
  // painted), also when the Fins cell of the plan was never filled. The same roll-back idea (a later stage done means the
  // earlier one is done, 05-12 14:17) across Tank -> Fins. Nobody records fins, so the day's own units (W0, X0, Y0) and the
  // month's start follow the tank as well, else a unit with a blank Fins cell would never count as finished on a day.
  (function () {
    const tankP: Record<string, OrderStage> = {}; calc.forEach(function (c) { if (c.order.tab === 'TX' && eq(c.stage, 'Painting') && eq(c.part, 'Tank')) tankP[lc(c.moKey)] = c; });
    calc.forEach(function (c) {
      const t = c.order.tab === 'TX' && eq(c.stage, 'Welding') && eq(c.part, 'Fins') ? tankP[lc(c.moKey)] : null; if (!t) return;
      const was = at3(c);
      DONE_F.forEach(function (f) { c[f] = Math.max(c[f], Math.min(t![f], c.qty)); });
      fillUnits(c);
      c.finsLift = lift3(c, was); // what the tank added to the fins (Paper gaps)
    });
  })();
  txTwins(function (b, c) { // done to date: never less bent than cut (D105, D148)
    const was = at3(b);
    DONE_F.forEach(function (f) { b[f] = Math.max(b[f], c[f]); });
    fillUnits(b);
    b.bendLift = lift3(b, was); // what cutting added to bending after the floors (Paper gaps)
  });
  const calcByKey: Record<string, OrderStage[]> = {}; calc.forEach(function (c) { (calcByKey[lc(c.moKey)] = calcByKey[lc(c.moKey)] || []).push(c); });
  const { openOf } = openWorkOf({ calcByKey });
  // A component counts at a stage only when its plan has that stage and the stage is not past its finishing stage
  // (Core Frame ends at Welding: nothing of it is recorded in Painting). Delivery always counts: the MTR supplies it.
  const combos: Record<string, 1> = {}; calc.forEach(function (c) { if (!blank(c.line)) combos[lc(c.line + '|' + c.stage + '|' + c.part)] = 1; });
  function stageOn(l: Cell, s: Cell, p: Cell) { return !!combos[lc(l + '|' + s + '|' + p)] && !(eq(l, 'TX') && eq(s, 'Painting') && routing.finishOf('TX', p) === 'Welding'); }
  function txDone(key: Cell, f: UnitField) { // MIN over the MO's components at their finishing stage; blanks ignored; none -> 0
    let m: number | null = null; (calcByKey[lc(key)] || []).forEach(function (c) { const v = c[f]; if (eq(c.stage, routing.finishOf('TX', c.part)) && isNum(v)) m = m === null ? v : Math.min(m, v); });
    return m === null ? 0 : m;
  }
  // MO achievement (Beda 07-12 09:28, D115): the AVERAGE of its components' achievement. A component's achievement
  // (Beda 10-12 03:58, D221) = the average of its making stages, each = units done at it / MO qty, capped at 100%, every
  // stage the same weight: Cutting, Bending, Welding, Painting up to the part's finishing stage (TX: Cutting and Bending
  // are one step, bending being the cutting figure; Core Frame and Fins end at Welding). Delivery is not a making stage;
  // a stage the part never passes or a part the model lacks has no Calc row (filtered above). Was: the finishing stage only.
  const ACH_STAGES = ['Cutting', 'Bending', 'Welding', 'Painting'];
  const { compAch } = achievementOf({ ACH_STAGES, calcByKey, routing });
  function minifs(key: Cell, stage: string, f: UnitField) { // MINIFS(Calc!f, A=key, F=stage); blanks ignored; none -> 0
    let m: number | null = null; (calcByKey[lc(key)] || []).forEach(function (c) { const v = c[f]; if (eq(c.stage, stage) && isNum(v) && stageOn(c.line, stage, c.part)) m = m === null ? v : Math.min(m, v); });
    return m === null ? 0 : m;
  }
  return { txDone, minifs, calcByKey, compAch, pendO, placedRow, logPlaced, byZ, rollGrp, combos, openOf, notPlacedWhy, mtrOver, mtrOverTo: overTo };
}
