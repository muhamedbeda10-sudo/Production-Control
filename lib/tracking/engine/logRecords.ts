// The Log read for the plans: each production record checked against the plans (FG, MO / BoM pins, Parts #), turned into
// effects on the MO stages (TX bending = cutting, D148; tank painted = fins welded, D131), part-level buckets for records
// of some parts only (D098), and the review text of each record (H5 S2).
import { blank, col, eq, isNum, lc, stableSort, str, trimS, type Cell } from "./values";

import { MB_PRESS, PLAN, SHOT, isWStep, type Line } from "./layout";
import { productionRecords } from "./inputs/tables";
import { moKey, partNos } from "./inputs/text";

import { slotOf } from "./stages";

import { keysOf } from "./report/format";
import type { Bucket, Effect, LogExtra, Order, PartsMap, TrackInputs, LogRow, Sums, CutBent } from "./types";

import { pieceBuckets } from "./pieceBuckets";

import type { InputRecords } from "./inputs/tables";

export interface LogRecordsOfDeps {
  I: InputRecords;
  RD: number;
  fgTab: Record<Line, Record<string, Cell>>;
  inp: TrackInputs;
  lvParts: Record<string, 1>;
  orders: Order[];
  rdNum: boolean;
  txParts: Record<string, 1>;
}

export function logRecordsOf(ctx: LogRecordsOfDeps) {
  const { I, RD, fgTab, inp, lvParts, orders, rdNum, txParts } = ctx;
 // opening balance: Bending = Cutting, the larger of the two typed (D105, D148)

  // ---------- Lists E: FG list ----------
  const fgSeen: Record<string, 1> = {}; let fgList: Cell[] = [];
  (['MB', 'LV', 'TX'] as const).forEach(function (tab) {
    const P = PLAN[tab], rows = inp.plans[tab];
    for (let r = 3; r < (P.lastData as number); r++) { const v = col(rows[r], P.fg); if (blank(v)) continue; const k = isNum(v) ? 'n' + v : 's' + str(v); if (!fgSeen[k]) { fgSeen[k] = 1; fgList.push(v); } }
  });
  fgList = stableSort(fgList.map(function (v) { return [v]; }), [[0, true]]).map(function (r) { return r[0]; });
  const fgInList: Record<string, 1> = {}; fgList.forEach(function (v) { fgInList[lc(str(v))] = 1; });

  const moIdx: Record<string, Order | null> = {}, fgBoms: Record<string, Record<string, string>> = {}, bomFgs: Record<string, Record<string, Cell>> = {};
  orders.forEach(function (o) {
    const P = PLAN[o.tab], m = moKey(col(o.row, P.mo));
    o.bom = o.tab === 'TX' ? trimS(col(o.row, P.bom as number)) : '';
    if (o.bom) { (fgBoms[lc(str(o.fg))] = fgBoms[lc(str(o.fg))] || {})[lc(o.bom)] = o.bom; (bomFgs[lc(o.bom)] = bomFgs[lc(o.bom)] || {})[lc(str(o.fg))] = o.fg; }
    if (!m) return;
    [m, '#' + m.replace(/^.*mo\//, '')].forEach(function (k) { moIdx[k] = moIdx.hasOwnProperty(k) && moIdx[k] !== o ? null : o; });
  });
  function findMO(v: unknown): Order | null | undefined { // undefined = not in plan, null = matches several plan rows
    const m = moKey(v), s = '#' + m.replace(/^.*mo\//, '');
    return moIdx.hasOwnProperty(m) ? moIdx[m] : moIdx[s];
  }
  const pmap: Record<string, PartsMap> = {}, legName: Record<string, string> = {}, legKey: Record<string, boolean> = {}; // legKey: line|component|part # -> key part on any model of the line (D200)
  I.pmap.forEach(function (r) {
    const m = trimS(r.model), c = trimS(r.component), n = r.partNo, pcs = r.pcs; if (!m || !c || !isNum(n)) return;
    (pmap[lc(m + '|' + c)] = pmap[lc(m + '|' + c)] || {})[n as number] = { name: str(r.name), pcs: isNum(pcs) && pcs > 0 ? pcs : 1, bent: eq(r.bent, 'Yes'), key: eq(r.key, 'Yes') };
    legName[lc(c + '|' + n)] = str(r.name);
    const lk = lc(trimS(r.line) + '|' + c + '|' + n); legKey[lk] = !!legKey[lk] || eq(r.key, 'Yes');
  });
  function partsLabel(part: Cell, nos: number[]) { return nos.map(function (n) { const nm = legName[lc(str(part) + '|' + n)]; return nm ? n + ' ' + nm : String(n); }).join(' · '); }
  function isOk(i: number) { return logIJ[i][0].charAt(0) === '✓'; }
  // Meter-box parts cut as several pieces per box (Beda's 16637 / 16639 cutting sheets 05-12: Hinge Cover qty 3 x, Glass holder 2 x):
  // Log cutting qty is pieces, plans count boxes.
  const MB_CUT_PCS: Record<string, number> = { 'hng cov': 3, 'glass': 2 };
  const PCS_R0 = 4; const nkMemo: Record<number, Sums> = {}, wholeU: Record<string, [number, number][]> = {}; // the Pieces tab (format-scripts/pieces_setup.py) and the first row of its view (RS_VIEWS_ 'PC')

  const log: LogRow[] = productionRecords(inp.log), logIJ: [string, Cell, ...string[]][] = [], logX: LogExtra[] = [];
  const { unitSteps, bucketState, cumWin, cumThrough } = pieceBuckets({ log, logX });
  let eff: Effect[] = [];
  const pBuckets: Record<string, Bucket> = {};
  let pBucketList: string[] = [];
  const PCS_ONLY = '✓ · pieces only: '; // counted as pieces in the reports, never placed on a plan (Beda 06-12: 'record them too')
  log.forEach(function (lr, i) {
    const x: LogExtra = { mo: lr.mo, bom: trimS(lr.bom), partsNo: lr.partsNo, order: undefined, partNos: [], map: null, model: '', pinMO: '', pinBOM: '' };
    if (!blank(x.mo)) { x.order = findMO(x.mo); if (x.order && blank(lr.fg)) lr.fg = x.order.fg; }
    if (blank(lr.fg) && x.bom) { const fs = keysOf(bomFgs[lc(x.bom)]); if (fs.length === 1) lr.fg = bomFgs[lc(x.bom)][fs[0]]; }
    const A = lr.date, B = lr.shift, C = lr.stage, E = lr.fg, F = lr.part, G = lr.qty; let I = '', Jl: Cell = '';
    const isTX = !blank(E) && fgTab.TX[lc(str(E))] !== undefined, boms = isTX ? fgBoms[lc(str(E))] : null;
    const ws = isWStep(C), isMB = !blank(E) && fgTab.MB[lc(str(E))] !== undefined;
    if (!blank(G)) {
      if (!blank(x.mo) && !x.order) I = x.order === null ? '⚠ MO matches several plan rows' : '⚠ MO not in plan';
      else if (blank(A) || blank(B) || blank(C) || blank(F)) I = '⚠ Missing data';
      else if (blank(E)) I = PCS_ONLY + 'no FG (standard part)'; // recorded as pieces (Beda 06-12 04:51)
      else if (x.order && !eq(x.order.fg, E)) I = '⚠ MO is for ' + str(x.order.fg);
      else if (!fgInList[lc(str(E))]) I = '⚠ FG not in plan';
      else if (isTX) I = !txParts[lc(str(F))] ? PCS_ONLY + 'not a plan part' : '✓';
      else I = !lvParts[lc(str(F))] ? PCS_ONLY + 'not a plan part' : (eq(C, 'Delivery') ? '⚠ No delivery for LV/MB' : '✓'); // Beda 05-12 13:44: delivery is TX only
      if (I === '✓' && x.bom && isTX && boms && !boms[lc(x.bom)]) I = '⚠ BOM not in plan for this FG';
      if (I === '✓' && x.bom && x.order && x.order.bom && !eq(x.order.bom, x.bom)) I = '⚠ BOM differs from the MO (' + x.order.bom + ')';
      if (I === '✓' && ws && !isMB) I = '⚠ ' + ws + ' is a meter-box stage: use Welding';
      if (I === '✓' && lr.press && !(isMB && MB_PRESS[lc(str(F))])) I = '⚠ Pressing is only for meter-box BODY / BOTT: use Bending';
      if (I === '✓' && !isNum(G)) I = '⚠ Qty is not a number';
      if (I === '✓' && !blank(x.partsNo)) { const pn = partNos(x.partsNo); if (pn === null) { x.partNos = []; I = '⚠ Parts # not readable (e.g. 1, 3-5)'; } else x.partNos = pn; }
    }
    if (!blank(E)) Jl = isTX ? 'TX' : (fgTab.MB[lc(str(E))] !== undefined ? 'MB' : (fgTab.LV[lc(str(E))] !== undefined ? fgTab.LV[lc(str(E))] : ''));
    x.stage = ws === 'Grinding' ? 'Welding' : C; x.shot = eq(C, SHOT); x.step = (ws && ws !== 'Grinding') || x.shot; // plan stage this row moves (none for an earlier weld step or shot blasting)
    if (I === '✓' && !x.step) {
      const bl = keysOf(boms);
      x.model = x.bom || (x.order && x.order.bom) || (bl.length === 1 ? (boms as Record<string, string>)[bl[0]] : '') || str(E);
      if (x.order) x.pinMO = lc(x.order.key);
      else if (x.bom && bl.length > 1) x.pinBOM = lc(str(E) + '|' + x.bom);
      if (x.partNos.length) {
        x.map = pmap[lc(x.model + '|' + str(F))] || pmap[lc(str(E) + '|' + str(F))] || pmap[lc(Jl + '|' + str(F))] || null; // last: the line's generic rows (USS / MB papers number parts by the form legend, D100)
        if (!x.map) I = '✓ · no parts map for ' + x.model + ' ' + str(F) + ': not counted in units';
        else {
          const unk = x.partNos.filter(function (n) { return !(x.map as PartsMap)[n]; });
          if (unk.length) I = '✓ · Part # ' + unk.join(', ') + ' not in the parts map of ' + x.model;
        }
        // a bucket with no parts map never makes a unit, but its pieces still show on the report day
        const bk = [x.map ? '' : 'NM', x.pinMO ? 'MO:' + x.pinMO : (x.pinBOM ? 'BOM:' + x.pinBOM : 'FG:' + lc(str(E))), lc(str(x.stage)), lc(str(F))].join('|');
        if (!pBuckets[bk]) { pBuckets[bk] = { rows: [], map: x.map || {}, fg: E, stage: x.stage, part: F, line: Jl, pinMO: x.pinMO, pinBOM: x.pinBOM, model: x.model, ref: x.order ? str(col(x.order.row, PLAN[x.order.tab].mo)) : x.model }; pBucketList.push(bk); }
        pBuckets[bk].rows.push(i);
      } else if (Jl === 'MB' && MB_CUT_PCS[lc(str(F))]) { // papers count pieces at every stage, the plan counts boxes (Beda 06-12: hinge covers bent / welded in pcs)
        x.pcsPerUnit = MB_CUT_PCS[lc(str(F))];
        const ck = ['CV', x.pinMO ? 'MO:' + x.pinMO : (x.pinBOM ? 'BOM:' + x.pinBOM : 'FG:' + lc(str(E))), lc(str(x.stage)), lc(str(F))].join('|');
        if (!pBuckets[ck]) { pBuckets[ck] = { rows: [], map: { 1: { pcs: x.pcsPerUnit } }, conv: x.pcsPerUnit, fg: E, stage: x.stage, part: F, line: Jl, pinMO: x.pinMO, pinBOM: x.pinBOM, model: x.model, ref: '' }; pBucketList.push(ck); }
        pBuckets[ck].rows.push(i);
      } else eff.push({ date: A, shift: B, stage: x.stage, fg: E, part: F, qty: G, line: Jl, pinMO: x.pinMO, pinBOM: x.pinBOM, row: i });
    }
    logIJ.push([I, Jl]); logX.push(x);
  });
  // TX: bending production IS the cutting production (Beda 08-12 05:58, D148; it replaces 'the larger of bent and cut' of
  // D105): the Bending channel is a copy of the Cutting channel, whole components and part-level buckets alike, so every
  // Bending figure of a day = the Cutting figure. TX bending papers stay in the Log and on Machine Logs ('TX bending =
  // cutting: counted by the cutting paper' in Placed on MO) and count nowhere else.
  const effBP: Effect[] = []; // what the TX bending papers show, whole components: a floor under Cutting on the plan, never production of a day (D152)
  const cutAsBent: Record<string, CutBent> = {}; // per FG + component: what was cut (c, cb) and what the bending papers show (b, bb), for Paper gaps
  (function () {
    function gapOf(fg: Cell, part: Cell) { const z = lc(str(fg) + '|' + str(part)); return (cutAsBent[z] = cutAsBent[z] || { c: [], b: [], cb: [], bb: [] }); }
    const keep: Effect[] = [], twin: Effect[] = [];
    eff.forEach(function (e) {
      const bent = eq(e.stage, 'Bending');
      if (e.line !== 'TX' || e.row === undefined || !isNum(e.qty) || !(bent || eq(e.stage, 'Cutting'))) { keep.push(e); return; }
      if (isNum(e.date)) gapOf(e.fg, e.part)[bent ? 'b' : 'c'].push([e.date * 2 + (eq(e.shift, 'Night') ? 1 : 0), e.qty as number]);
      if (bent) { logX[e.row].countedByCut = (logX[e.row].countedByCut || 0) + (e.qty as number); effBP.push(e); return; }
      keep.push(e); twin.push({ ...e, stage: 'Bending', mirrored: true });
    });
    eff = keep.concat(twin);
    pBucketList = pBucketList.filter(function (bk) { // the bending papers by part #: kept aside for Paper gaps only
      const b = pBuckets[bk]; if (b.line !== 'TX' || !eq(b.stage, 'Bending')) return true;
      b.rows.forEach(function (i) { const q = log[i].qty; if (isNum(q)) logX[i].countedByCut = (logX[i].countedByCut || 0) + q; });
      unitSteps(b, function (sl: number, q: number) { effBP.push({ date: Math.floor(sl / 2), shift: sl % 2 ? 'Night' : 'Day', stage: 'Bending', fg: b.fg, part: b.part, qty: q, pinMO: b.pinMO, pinBOM: b.pinBOM }); });
      gapOf(b.fg, b.part).bb.push(b); delete pBuckets[bk]; return false;
    });
    pBucketList.slice().forEach(function (bk) {
      const b = pBuckets[bk]; if (b.line !== 'TX' || !eq(b.stage, 'Cutting')) return;
      const p = bk.split('|'); p[p.length - 2] = 'bending'; const kb = p.join('|');
      pBuckets[kb] = { ...b, stage: 'Bending', mirror: true }; pBucketList.push(kb); // the same rows, map and unit rule as its Cutting bucket
      gapOf(b.fg, b.part).cb.push(b);
    });
  })();
  // Units FINISHED on the report day (Beda 07-12 06:33, D106): a unit counts in the shift its last needed part was done,
  // even when its other parts were done on earlier days (supersedes the day's-own-parts count of D091 for units).
  function doneIn(b: Bucket, shift: string) {
    if (!rdNum) return 0;
    const lo = shift === 'Night' ? RD * 2 : RD * 2 - 1, hi = shift === 'Day' ? RD * 2 : RD * 2 + 1;
    return Math.max(0, bucketState(b, hi).sets - bucketState(b, lo).sets);
  } // the whole units a bucket completes, slot by slot
  pBucketList.forEach(function (bk) {
    const b = pBuckets[bk];
    unitSteps(b, function (s: number, q: number) {
      eff.push({ date: Math.floor(s / 2), shift: s % 2 ? 'Night' : 'Day', stage: b.stage, fg: b.fg, part: b.part, qty: q, line: b.line, pinMO: b.pinMO, pinBOM: b.pinBOM,
        mirrored: !!b.mirror, rows: b.rows.filter(function (i) { return slotOf(log[i]) === s; }) }); // syn: the Log rows are placed once, by the Cutting bucket
    });
  });
  return { eff, effBP, pBucketList, pBuckets, doneIn, log, wholeU, logX, isOk, logIJ, PCS_ONLY, partsLabel, bucketState, cumThrough, cumWin, legKey, nkMemo, legName, pmap, PCS_R0, cutAsBent, MB_CUT_PCS, findMO };
}
