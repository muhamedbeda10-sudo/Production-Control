// The Log read for the plans: each production record checked against the plans (FG, MO / BoM pins, Parts #), turned into
// effects on the MO stages (TX bending = cutting, D148; tank painted = fins welded, D131), part-level buckets for records
// of some parts only (D098), and the review text of each record (H5 S2).
import { addTo, blank, ceil, col, eq, isNum, lc, stableSort, str, trimS, type Cell } from "./values";
import { BOX_DESIGN, PLAN, SHOT, isWStep, type Line } from "./layout";
import type { Routing } from "../../domain/rules/routing";
import { invalidComponents } from "../../domain/rules/mapIntegrity";
import { MB_PIECES, mbKindOfProduct, mbPiecesOfPlanPart, type MbKind } from "../../domain/rules/meterBoxPieces";
import { productionRecords } from "./inputs/tables";
import { moKey, partNos } from "./inputs/text";
import { countedParts, mapKeyFor, numsOf, slotOf } from "./stages";
import { keysOf, lineGrp } from "./report/format";
import { isoDay } from "./dates";
import type { Bucket, Effect, LogExtra, MapPart, Order, OrderStage, PartGroups, PartsMap, TrackInputs, LogRow, CutBent, ReportDay } from "./types";
import { pieceBucketsOf } from "./pieceBuckets";
import type { InputRecords } from "./inputs/tables";
import { inCountLabel } from "./counts";
import { COMPARED } from "../../domain/rules/cuttingPrograms";
import { programUnitsOf } from "./programUnits";

export interface LogRecordsOfDeps extends ReportDay {
  I: InputRecords;
  calc: OrderStage[];
  /** The count in force on an MO's stage (ADR 0055), and the day each FG | stage | part is counted to on all its MOs. */
  /** The day a paper's stage is counted to (ADR 0055; `countsOf`). */
  heldTo: (o: Order | null | undefined, fg: Cell, stage: Cell, part: Cell) => number | undefined;
  fgTab: Record<Line, Record<string, Cell>>;
  inp: TrackInputs;
  lvParts: Record<string, 1>;
  orders: Order[];
  routing: Routing;
  txParts: Record<string, 1>;
}

export function logRecordsOf(ctx: LogRecordsOfDeps) {
  const { I, RD, calc, heldTo, fgTab, inp, lvParts, orders, rdNum, routing, txParts } = ctx;

  // ---------- Lists E: FG list (the orders' FGs: a cancelled order's is not in the plan, ADR 0081) ----------
  const fgSeen: Record<string, 1> = {}; let fgList: Cell[] = [];
  orders.forEach(function (o) { const v = o.fg; if (blank(v)) return; const k = isNum(v) ? 'n' + v : 's' + str(v); if (!fgSeen[k]) { fgSeen[k] = 1; fgList.push(v); } });
  fgList = stableSort(fgList.map(function (v) { return [v]; }), [[0, true]]).map(function (r) { return r[0]; });
  const fgInList: Record<string, 1> = {}; fgList.forEach(function (v) { fgInList[lc(str(v))] = 1; });

  const moIdx: Record<string, Order | null> = {}, fgBoms: Record<string, Record<string, string>> = {}, bomFgs: Record<string, Record<string, Cell>> = {};
  const bomOpenFg: Record<string, Cell> = {}; // a BoM's FG for a row that names the BoM alone: the FG of its first open order in the queue (ADR 0092)
  const fgKind: Record<string, MbKind | null> = {}; // a meter box FG's kind by its plan product (DMB / SMB): the pieces a kind takes apart (ADR 0093)
  const kindOf = (o: Order) => mbKindOfProduct(str(col(o.row, PLAN.MB.product)));
  orders.forEach(function (o) {
    if (o.tab === 'MB' && !blank(o.fg) && !(lc(str(o.fg)) in fgKind)) fgKind[lc(str(o.fg))] = kindOf(o);
    const P = PLAN[o.tab], m = moKey(col(o.row, P.mo));
    o.bom = o.tab === 'TX' ? trimS(col(o.row, P.bom as number)) : '';
    o.design = o.tab === 'TX' ? '' : trimS(col(o.row, BOX_DESIGN));
    if (o.bom) { (fgBoms[lc(str(o.fg))] = fgBoms[lc(str(o.fg))] || {})[lc(o.bom)] = o.bom; (bomFgs[lc(o.bom)] = bomFgs[lc(o.bom)] || {})[lc(str(o.fg))] = o.fg; }
    if (o.bom && !blank(o.fg) && !(lc(o.bom) in bomOpenFg) && !eq(col(o.row, PLAN.TX.status), 'Finished')) bomOpenFg[lc(o.bom)] = o.fg; // TX orders come in plan-row order = the queue (ADR 0081); cancelled ones are no orders
    if (!m) return;
    [m, '#' + m.replace(/^.*mo\//, '')].forEach(function (k) { moIdx[k] = moIdx.hasOwnProperty(k) && moIdx[k] !== o ? null : o; });
  });
  function findMO(v: unknown): Order | null | undefined { // undefined = not in plan, null = matches several plan rows
    const m = moKey(v), s = '#' + m.replace(/^.*mo\//, '');
    return moIdx.hasOwnProperty(m) ? moIdx[m] : moIdx[s];
  }
  const pmap: Record<string, PartsMap> = {}, legName: Record<string, string> = {}, legKey: Record<string, boolean> = {}; // legKey: line|component|part # -> key part on any model of the line (D200)
  // A broken specific map must also mask a generic fallback for this component.
  const invalid = invalidComponents(I.pmap);
  invalid.forEach((key) => { pmap[key] = {}; });
  // A Part group (ADR 0100, #772): an old pooled part # kept for the papers on it, its pieces counted on its single parts;
  // it is no part of the unit itself. A group none of whose parts is on its map stays a plain line.
  const pgroups: Record<string, PartGroups> = {}, grouped: { k: string; n: number; part: MapPart; ms: number[]; lk: string }[] = [];
  const keyOn = function (lk: string, key: boolean) { legKey[lk] = !!legKey[lk] || key; };
  I.pmap.forEach(function (r) {
    const m = trimS(r.model), c = trimS(r.component), n = r.partNo, pcs = r.pcs; if (!m || !c || !isNum(n) || !isNum(pcs) || invalid.has(lc(m + '|' + c))) return;
    const k = lc(m + '|' + c), part: MapPart = { name: str(r.name), pcs, bent: eq(r.bent, 'Yes'), key: eq(r.key, 'Yes') }, lk = lc(trimS(r.line) + '|' + c + '|' + n);
    const ms = blank(r.group) ? null : partNos(r.group);
    if (ms && ms.length) grouped.push({ k, n: n as number, part, ms, lk });
    else (pmap[k] = pmap[k] || {})[n as number] = part;
    keyOn(lk, !!part.key); // the number's key flag on the line's other models, as before the split (D200)
    legName[lc(c + '|' + n)] = str(r.name);
  });
  grouped.forEach(function (g) {
    const ms = g.ms.filter(function (x, j) { return x !== g.n && g.ms.indexOf(x) === j && !!pmap[g.k] && !!pmap[g.k][x]; });
    if (ms.length) (pgroups[g.k] = pgroups[g.k] || {})[g.n] = ms;
    else (pmap[g.k] = pmap[g.k] || {})[g.n] = g.part;
  });
  function partsLabel(part: Cell, nos: number[]) { return nos.map(function (n) { const nm = legName[lc(str(part) + '|' + n)]; return nm ? n + ' ' + nm : String(n); }).join(' · '); }
  function isOk(i: number) { return logIJ[i][0].charAt(0) === '✓'; }
  // Meter-box parts made as several pieces per box (lib/domain/rules/meterBoxPieces.ts): Log qty is pieces, plans count boxes.
  const MB_CUT_PARTS = new Set(MB_PIECES.map((p) => lc(p.planPart)));
  const PCS_R0 = 4; // the first row of the Pieces tab's view (format-scripts/pieces_setup.py, RS_VIEWS_ 'PC')
  const wholeU: Record<string, [number, number][]> = {}; // whole units per part-level bucket, filled with the stage figures

  const log: LogRow[] = productionRecords(inp.log), logIJ: [string, Cell, ...string[]][] = [], logX: LogExtra[] = [];
  const { unitSteps, bucketState, cumWin, cumThrough } = pieceBucketsOf({ log, logX });
  const programs = programUnitsOf({ RD, rdNum, calc, programs: inp.settings.programs, log, logX });
  let eff: Effect[] = [];
  const pBuckets: Record<string, Bucket> = {};
  let pBucketList: string[] = [];
  // A transformer model the plans hold no order of (Beda 27-12, ADR 0139): the row names its BoM alone and no order gives
  // that BoM an FG. Its work is the line's production of the day under the BoM's own name, on no order; once the order is
  // on the plan the BoM finds its FG above and the same rows count on it, so never twice. Only TX plans name a BoM.
  function modelNoOrder(x: LogExtra, lr: LogRow) { return blank(lr.fg) && x.bom && !bomFgs[lc(x.bom)] && !x.order && txParts[lc(str(lr.part))] ? x.bom : ''; }
  const PCS_ONLY = '✓ · pieces only: '; // counted as pieces in the reports, never placed on a plan (Beda 06-12: 'record them too')
  log.forEach(function (lr, i) {
    const x: LogExtra = { mo: lr.mo, bom: trimS(lr.bom), partsNo: lr.partsNo, order: undefined, partNos: [], counts: [], map: null, model: '', pinMO: '', pinBOM: '' };
    if (!blank(x.mo)) { x.order = findMO(x.mo); if (x.order && blank(lr.fg)) lr.fg = x.order.fg; }
    if (blank(lr.fg) && x.bom) { // the BoM's one FG; a BoM the plan lists under several FGs (FG-44004 / TX-44004): its first open order's (ADR 0092)
      const fs = keysOf(bomFgs[lc(x.bom)]);
      if (fs.length === 1) lr.fg = bomFgs[lc(x.bom)][fs[0]]; else if (fs.length > 1 && lc(x.bom) in bomOpenFg) lr.fg = bomOpenFg[lc(x.bom)];
    }
    const noOrder = modelNoOrder(x, lr);
    const A = lr.date, B = lr.shift, C = lr.stage, E = noOrder || lr.fg, F = lr.part, G = lr.qty; let I = '', Jl: Cell = '';
    const isTX = !!noOrder || !blank(E) && fgTab.TX[lc(str(E))] !== undefined, boms = isTX ? fgBoms[lc(str(E))] : null;
    const ws = isWStep(C), isMB = !blank(E) && fgTab.MB[lc(str(E))] !== undefined;
    if (!blank(G)) {
      if (!blank(x.mo) && !x.order) I = x.order === null ? '⚠ MO matches several plan rows' : '⚠ MO not in plan';
      else if (blank(A) || blank(B) || blank(C) || blank(F)) I = '⚠ Missing data';
      else if (blank(E)) I = PCS_ONLY + 'no FG (standard part)'; // recorded as pieces (Beda 06-12 04:51)
      else if (noOrder) I = '✓';
      else if (x.order && !eq(x.order.fg, E)) I = '⚠ MO is for ' + str(x.order.fg);
      else if (!fgInList[lc(str(E))]) I = '⚠ FG not in plan';
      else if (isTX) I = !txParts[lc(str(F))] ? PCS_ONLY + 'not a plan part' : '✓';
      else I = !lvParts[lc(str(F))] ? PCS_ONLY + 'not a plan part' : (eq(C, 'Delivery') ? '⚠ No delivery for LV/MB' : '✓'); // Beda 05-12 13:44: delivery is TX only
      if (I === '✓' && x.bom && isTX && boms && !boms[lc(x.bom)]) I = '⚠ BOM not in plan for this FG';
      if (I === '✓' && x.bom && x.order && x.order.bom && !eq(x.order.bom, x.bom)) I = '⚠ BOM differs from the MO (' + x.order.bom + ')';
      if (I === '✓' && ws && !isMB) I = '⚠ ' + ws + ' is a meter-box stage: use Welding';
      if (I === '✓' && lr.press && !(isMB && routing.pressed('MB', F))) I = '⚠ Pressing is only for meter-box BODY / BOTT: use Bending';
      if (I === '✓' && !isNum(G)) I = '⚠ Qty is not a number';
      if (I === '✓' && !blank(x.partsNo)) { const pn = partNos(x.partsNo); if (pn === null) { x.partNos = []; I = '⚠ Parts # not readable (e.g. 1, 3-5)'; } else x.partNos = pn; }
    }
    if (!blank(E)) Jl = isTX ? 'TX' : (fgTab.MB[lc(str(E))] !== undefined ? 'MB' : (fgTab.LV[lc(str(E))] !== undefined ? fgTab.LV[lc(str(E))] : ''));
    const rec = routing.recorded(Jl, F, C, isNum(A) ? isoDay(A) : ''); // plan stage this row moves (none for a weld step that does not close its welding that day, ADR 0116, 0128, or shot blasting)
    x.stage = rec.stage; x.shot = eq(C, SHOT); x.step = rec.step || x.shot;
    const ran = I.charAt(0) === '✓' && isNum(G) && isNum(A) ? programs.read(E, C, F, isoDay(A)) : null; // a panel project counted by its cutting programs (ADR 0150)
    if (ran === 'compared') I = COMPARED;
    else if (ran) {
      const to = heldTo(x.order, E, x.stage, ran.parts[0]);
      if (to !== undefined && isNum(A) && A <= to) { I = '✓ · ' + inCountLabel(to); x.inCount = to; }
      else { I = '✓'; x.programs = ran; x.model = str(E); if (x.order) x.pinMO = lc(x.order.key); }
    }
    if (I === '✓' && !x.step && !x.programs && isNum(A)) { // the stage counted on the floor after this paper (ADR 0055): its MO's, else every MO of its FG
      const to = heldTo(x.order, E, x.stage, F);
      if (to !== undefined && A <= to) { I = '✓ · ' + inCountLabel(to); x.inCount = to; } // kept, its day and machine as recorded; not added again
    }
    if (I === '✓' && !x.step && !x.programs) {
      const bl = keysOf(boms);
      x.model = x.bom || (x.order && x.order.bom) || (bl.length === 1 ? (boms as Record<string, string>)[bl[0]] : '') || str(E);
      if (x.order) x.pinMO = lc(x.order.key);
      else if (x.bom && bl.length > 1) x.pinBOM = lc(str(E) + '|' + x.bom);
      if (x.partNos.length) {
        const mk = mapKeyFor(pmap, x.bom || (x.order && x.order.design) || x.model, E, Jl, F); // a box order's design map first (#1165)
        x.map = mk === null ? null : pmap[mk];
        if (mk !== null && pgroups[mk]) x.groups = pgroups[mk];
        x.counts = countedParts(x.map, x.groups, x.partNos);
        if (!x.map) I = '✓ · no parts map for ' + x.model + ' ' + str(F) + ': not counted in units';
        else {
          const unk = x.partNos.filter(function (n) { return !(x.map as PartsMap)[n] && !(x.groups && x.groups[n]); });
          if (unk.length) I = '✓ · Part # ' + unk.join(', ') + ' not in the parts map of ' + x.model;
        }
        // a bucket with no parts map never makes a unit, but its pieces still show on the report day
        const bk = [x.map ? '' : 'NM', x.pinMO ? 'MO:' + x.pinMO : (x.pinBOM ? 'BOM:' + x.pinBOM : 'FG:' + lc(str(E))), lc(str(x.stage)), lc(str(F))].join('|');
        if (!pBuckets[bk]) { pBuckets[bk] = { rows: [], map: x.map || {}, fg: E, stage: x.stage, part: F, line: Jl, pinMO: x.pinMO, pinBOM: x.pinBOM, model: x.model, ref: x.order ? str(col(x.order.row, PLAN[x.order.tab].mo)) : x.model, ...(x.order ? { order: x.order } : {}), ...(noOrder ? { noOrder: true } : {}) }; pBucketList.push(bk); }
        pBuckets[bk].rows.push(i);
      } else if (Jl === 'MB' && MB_CUT_PARTS.has(lc(str(F)))) { // papers count pieces at every stage, the plan counts boxes (Beda 06-12: hinge covers bent / welded in pcs)
        x.pcsPerUnit = mbPiecesOfPlanPart(F, x.order && x.order.tab === 'MB' ? kindOf(x.order) : fgKind[lc(str(E))] ?? null); // a Single box: one glass holder (ADR 0093)
        const ck = ['CV', x.pinMO ? 'MO:' + x.pinMO : (x.pinBOM ? 'BOM:' + x.pinBOM : 'FG:' + lc(str(E))), lc(str(x.stage)), lc(str(F))].join('|');
        if (!pBuckets[ck]) { pBuckets[ck] = { rows: [], map: { 1: { pcs: x.pcsPerUnit } }, conv: x.pcsPerUnit, fg: E, stage: x.stage, part: F, line: Jl, pinMO: x.pinMO, pinBOM: x.pinBOM, model: x.model, ref: '' }; pBucketList.push(ck); }
        pBuckets[ck].rows.push(i);
      } else eff.push({ date: A, shift: B, stage: x.stage, fg: E, part: F, qty: G, line: Jl, pinMO: x.pinMO, pinBOM: x.pinBOM, row: i, ...(noOrder ? { noOrder: true } : {}) });
    }
    if (noOrder && I.charAt(0) === '✓') { x.noOrder = true; I += ' · no order for ' + noOrder + ' yet'; }
    logIJ.push([I, Jl]); logX.push(x);
    if (x.programs) programs.take(i, Jl); else if (ran === 'compared') programs.compare(i, Jl);
  });
  // a part-level bucket that makes units: not one with no parts map, nor a meter box's pieces per box, nor a TX bending
  // paper's (kept aside for Paper gaps below, D148)
  function makesUnits(bk: string) { const b = pBuckets[bk]; return bk.indexOf('NM|') !== 0 && !b.conv && !(b.line === 'TX' && eq(b.stage, 'Bending')); }
  shareNoMoPieces();
  // Pieces of one part with and without the MO make one unit (Beda 12-12 card, ADR 0050, #474): a Parts # paper that
  // names no MO first fills what the MOs with their own papers of that component + stage (TX: of that BoM) are short for
  // the units their most advanced key part supports, each up to its quantity less its opening and its whole-component
  // papers; the MOs in queue order (ADR 0081), the papers oldest first, against every piece the MO ends up with; what is
  // left stays the BoM's / FG's pieces, as before. A unit still counts in the slot its last piece was made.
  function shareNoMoPieces() {
    const same = function (b: Bucket) { return [lc(str(b.fg)), b.line === 'TX' ? lc(b.model) : '', lc(str(b.stage)), lc(str(b.part))].join('|'); };
    const stageKey = function (mo: Cell, stage: Cell, part: Cell) { return [str(mo), str(stage), str(part)].join('|'); };
    const pinned: Record<string, Bucket[]> = {};
    pBucketList.forEach(function (bk) { const b = pBuckets[bk]; if (b.pinMO && b.order && makesUnits(bk)) (pinned[same(b)] = pinned[same(b)] || []).push(b); });
    if (!Object.keys(pinned).length) return;
    // the units an MO stage still has room for beyond its opening and whole-component papers (the same OrderStage rows as the stage figures)
    const room: Record<string, number> = {};
    calc.forEach(function (c) { room[lc(stageKey(c.moKey, c.stage, c.part))] = c.needed; });
    eff.forEach(function (e) { if (e.pinMO) addTo(room, stageKey(e.pinMO, e.stage, e.part), isNum(e.qty) ? -e.qty : ''); });
    interface MoFill { b: Bucket; t: Record<string, number>; most: number; room: number }
    const fills: Record<string, MoFill[]> = {}; // per group: the MOs in queue order (ADR 0081), every piece each ends up with
    Object.keys(pinned).forEach(function (z) {
      fills[z] = pinned[z].sort(function (a, c) { return (a.order as Order).seq - (c.order as Order).seq; }).map(function (m) {
        const t = cumThrough(m, Infinity);
        return { b: m, t, room: room[lc(stageKey(m.pinMO, m.stage, m.part))] || 0, most: numsOf(m).reduce(function (x, p) { return Math.max(x, ceil((t[p] || 0) / m.map[p].pcs)); }, 0) };
      });
    });
    const took = new Set<Bucket>();
    pBucketList.forEach(function (bk) {
      const u = pBuckets[bk], mos = !u.pinMO && makesUnits(bk) ? fills[same(u)] : undefined;
      if (!mos) return;
      const rows = u.rows.filter(function (i) { return isNum(log[i].qty) && slotOf(log[i]) !== null; }).map(function (i) { return [(slotOf(log[i]) as number) * 1e7 + i, i]; });
      rows.sort(function (a, c) { return a[0] - c[0]; }).forEach(function (r) { // oldest first
        const i = r[1], q = log[i].qty as number, left: Record<number, number> = {}; let gave = false;
        logX[i].counts.forEach(function (pc) {
          const n = pc[0]; let a = q * pc[1];
          mos.forEach(function (f) {
            const m = f.b; if (a <= 0 || !m.map[n]) return;
            const give = Math.min(a, Math.min(f.most, f.room) * m.map[n].pcs - (f.t[n] || 0));
            if (give <= 0) return;
            m.take = m.take || {}; if (!m.take[i]) { m.take[i] = {}; m.rows.push(i); took.add(m); }
            m.take[i][n] = give; f.t[n] = (f.t[n] || 0) + give; a -= give; gave = true;
          });
          left[n] = a;
        });
        if (gave) { u.take = u.take || {}; u.take[i] = left; }
      });
    });
    took.forEach(function (m) { m.rows.sort(function (a, c) { return a - c; }); });
  }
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
    return Math.max(0, bucketState(b, hi).units - bucketState(b, lo).units);
  } // the whole units a bucket completes, slot by slot
  pBucketList.forEach(function (bk) {
    const b = pBuckets[bk];
    unitSteps(b, function (s: number, q: number) {
      eff.push({ date: Math.floor(s / 2), shift: s % 2 ? 'Night' : 'Day', stage: b.stage, fg: b.fg, part: b.part, qty: q, line: b.line, pinMO: b.pinMO, pinBOM: b.pinBOM,
        mirrored: !!b.mirror, rows: b.rows.filter(function (i) { return slotOf(log[i]) === s; }) }); // syn: the Log rows are placed once, by the Cutting bucket
    });
  });
  programs.steps(function (e) { eff.push(e); });
  const partStages: Record<string, true> = {}; // plan tab | stage | component recorded by Parts # (#474): the Details tab lists its whole map
  pBucketList.forEach(function (bk) { const b = pBuckets[bk]; if (bk.indexOf('NM|') !== 0 && !b.conv) partStages[lc(lineGrp(b.line) + '|' + str(b.stage) + '|' + str(b.part))] = true; });
  return { partStages, eff, effBP, pBucketList, pBuckets, doneIn, log, wholeU, logX, isOk, logIJ, PCS_ONLY, partsLabel, bucketState, cumThrough, cumWin, legKey, legName, pmap, PCS_R0, cutAsBent, MB_CUT_PARTS, findMO, cutPrograms: programs.states };
}
