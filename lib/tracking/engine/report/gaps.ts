// Paper gaps of the report day: papers expected against papers recorded, units supplied with no painting record, stages
// recorded below a later stage, what each inferring rule added (Rescue plan v1 S3; H5 S2).
import type { LogView, Bucket, BucketState, OrderStage, Order, Sums, AttSlot, GapsRaw, CutBent, Shift, ReportDay, PaperGaps, PaperSlot, StageBelow } from "../types";
import { CARRIED_NOTE, N, blank, eq, isNum, lc, padRow, stableSort, str, trimS, fmtInt, type Cell, type Grid } from "../values";
import { WEEKDAY_SHORT as DWD } from "../../../domain/rules/calendar";
import { fmtDM, fmtDMY, isOff, ymd } from "../dates";
import { TRACK_START } from "../layout";
import { deptOf, stageDept } from "../stages";
import { LV_PANELS, type Routing } from "../../../domain/rules/routing";
import type { InputRecords, TrackSettings } from "../inputs/tables";

export interface GapsReportDeps extends ReportDay, Pick<LogView, 'log' | 'logIJ'> {
  routing: Routing;
  I: InputRecords;
  SHF: Shift;
  bucketState: (b: Bucket, maxSlot: number) => BucketState;
  calc: OrderStage[];
  calcByKey: Record<string, OrderStage[]>;
  cutAsBent: Record<string, CutBent>;
  fgBom: (o: Order) => string;
  papers: TrackSettings["papers"];
  orders: Order[];
  rollGrp: Record<string, OrderStage[]>;
  weekend: Cell;
}

export function gapsReport(ctx: GapsReportDeps) {
  const { I, RD, SHF, bucketState, calcByKey, cutAsBent, fgBom, log, logIJ, orders, rdNum, rollGrp, routing, weekend, calc } = ctx;

  // ---------- Paper gaps (Rescue plan v1, S3; Beda's cards 07-12 17:21, 17:23 and 17:31) ----------
  // What the report day's numbers rest on beyond the papers, per department, so each supervisor corrects his own paper:
  //   1. papers expected (Plant setup's expected papers: department x line, day / night) against the Log rows of the day, with the attendance
  //      of the department beside them (present with nothing recorded, production with no attendance sheet);
  //   2. TX units supplied to Area 2 (MTR) whose painting record is missing (suppliedNoRecord on the day, doneBySupplyOnly still open);
  //   3. an MO component recorded at a stage below what a later stage records;
  //   4. how much each rule that infers (D148, D131, D136, D127, D141) added, on the day and since tracking started;
  //   5. TX opening units the MTR supply alone does not confirm yet (openingOverSupply; passive tracking).
  // Output only, whole day (no shift filter): nothing here feeds a plan, a tile or another tab.
  function gapsTab() {
    const W = 12, out: Grid = [], gx: GapsRaw = { expected: 0, toClose: 0, noPaper: [], attNoProd: [], prodNoAtt: [], sup: 0, supOpen: 0, below: [0, 0, 0], rules: {}, opUnits0: 0, opMOs0: 0, opUnits: 0, opMOs: 0 };
    const named: PaperGaps = { expected: [], below: [], noAttendance: [], supplied: [], belowRows: [] };
    if (!rdNum || RD < TRACK_START || SHF) { // a whole-day view: kept only for the whole-day run (rsPartsFor_ drops it under a shift filter)
      return { view: { top: '', rows: [padRow(['N', SHF ? 'Whole day only' : (rdNum ? 'Recording starts on ' + fmtDMY(TRACK_START) + ': no papers are expected before it' : 'Pick a report day')], W)], raw: gx, off: true }, named };
    }
    const SHN = ['Day', 'Night'], since = 'since ' + fmtDM(TRACK_START), S0 = TRACK_START * 2 - 1, S1 = RD * 2 - 1, S2 = RD * 2 + 1; // slots: before tracking, the day's start, its end
    function shIdx(v: Cell): number { return eq(v, 'Day') ? 0 : (eq(v, 'Night') ? 1 : -1); }
    function pos(x: number) { return Math.max(0, x); }
    function push(r: Cell[]) { out.push(padRow(r, W)); }
    function n1(n: number, one: string, many: string) { return fmtInt(n) + ' ' + (n === 1 ? one : many); }
    function recv(n: number) { return 'Received  ·  ' + n1(n, 'row', 'rows'); }
    function fill2(f: number[]) { const open = pos(f[2] - f[0]); return [Math.min(open, pos(f[2] - f[1])), open]; } // f = at the opening, the day's start, its end -> [new on the day, open since tracking]
    // 1. papers and attendance
    const exp: { d: string; l: string; on: boolean[] }[] = [], nLine: Sums = {}, got: Record<string, [number, number, string, string]> = {}, gotD: Record<string, number[]> = {}, att: Record<string, (AttSlot | null)[]> = {}, attAll: Record<string, AttSlot> = {}, zero: Record<string, 1> = {}, carried = [0, 0, 0]; // carried: slots on the day, their workers, slots since tracking
    for (const p of ctx.papers) {
      const d = trimS(p.dept); if (!d) continue;
      exp.push({ d: d, l: trimS(p.line), on: [p.day, p.night] }); nLine[lc(d)] = (nLine[lc(d)] || 0) + 1;
    }
    // one LV panel paper a department (Beda 21-12): a panel product the department's list does not name (PSS, LSS, SLP)
    // hands in the paper of the panel line it does name (USS), so a PSS day's rows fill the USS paper
    const panel = (l: Cell) => (LV_PANELS as readonly string[]).indexOf(trimS(l).toUpperCase()) >= 0;
    function paperLine(dp: string, l: Cell): Cell {
      if (!panel(l)) return l;
      const ls = exp.filter(function (e) { return lc(e.d) === lc(dp); });
      if (ls.some(function (e) { return lc(e.l) === lc(str(l)); })) return l;
      const own = ls.find(function (e) { return panel(e.l); });
      return own ? own.l : l;
    }
    log.forEach(function (r, i) {
      if (r.date !== RD || !isNum(r.qty)) return;
      const s = shIdx(r.shift); if (s < 0) return;
      const dp = deptOf(r, logIJ[i][1]); if (!dp) return;
      const ln = paperLine(dp, logIJ[i][1]), k = lc(dp + '|' + ln); (got[k] = got[k] || [0, 0, dp, str(ln)])[s as 0 | 1]++; (gotD[lc(dp)] = gotD[lc(dp)] || [0, 0])[s]++;
    });
    I.att.forEach(function (r) {
      const s = shIdx(r.shift), m = CARRIED_NOTE.exec(str(r.note)), dt = r.date; if (!isNum(dt) || s < 0 || blank(r.dept) || dt < TRACK_START || dt > RD) return;
      const k = dt + '|' + s + '|' + lc(trimS(r.dept)), a = (attAll[k] = attAll[k] || { p: 0, cp: 0, real: 0, from: '' });
      if (m) { a.cp += N(r.present); a.from = m[1]; } else { a.p += N(r.present); a.real++; }
    });
    Object.keys(attAll).forEach(function (k) { // a slot is carried only while it has no real row (att_carry.py drops its row once the sheet arrives)
      const a = attAll[k], q = k.split('|'); if (a.real) a.from = ''; else { a.p = a.cp; carried[2]++; }
      if (+q[0] !== RD) return;
      (att[q[2]] = att[q[2]] || [null, null])[+q[1]] = a; if (!a.real) { carried[0]++; carried[1] += a.p; }
    });
    I.zero.forEach(function (r) { const s = shIdx(r.shift); if (eq(r.date, RD) && s >= 0) zero[lc(trimS(r.dept) + '|' + trimS(r.line)) + '|' + s] = 1; });
    function isZero(dp: string, l: string, s: number) { return !!(zero[lc(dp + '|' + l) + '|' + s] || zero[lc(dp) + '||' + s]); } // a zero paper with no line covers the department
    const offDay = isOff(RD, weekend), seen: Record<string, Record<string, 1>> = {}, onSeen: Record<string, 1> = {}, pRows: Grid = [];
    let both = 0;
    exp.forEach(function (e) {
      const kd = lc(e.d), first = !seen[kd], a = att[kd] || [null, null], cells: string[] = [], attc: Cell[] = [], issues: string[] = [], slots: PaperSlot[] = [];
      (seen[kd] = seen[kd] || {})[lc(e.l)] = 1;
      [0, 1].forEach(function (s) {
        const as = a[s], nd = (gotD[kd] || [0, 0])[s], n = nLine[kd] === 1 ? nd : (got[lc(e.d + '|' + e.l)] || [0, 0])[s as 0 | 1], worked = !!as && !as.from && as.p > 0;
        let missing = false, t: string;
        // a day off (Lists W): a paper is expected only from a department that worked (real attendance) and recorded nothing,
        // once per department: on its first line that hands a paper in that shift
        const firstOn = e.on[s] && !onSeen[kd + '|' + s]; if (e.on[s]) onSeen[kd + '|' + s] = 1;
        const due = e.on[s] && (!offDay || (worked && !nd && firstOn));
        if (n) { t = recv(n) + (e.on[s] ? '' : '  ·  not on the list'); slots.push({ state: 'received', rows: n }); }
        else if (isZero(e.d, e.l, s)) { t = 'Zero paper'; slots.push({ state: 'zero', rows: 0 }); }
        else if (!e.on[s]) { t = '—'; slots.push({ state: 'notExpected', rows: 0 }); }
        else if (!due) { t = 'Day off'; slots.push({ state: 'dayOff', rows: 0 }); }
        else { t = 'NOT RECEIVED'; slots.push({ state: 'missing', rows: 0 }); missing = true; gx.noPaper.push({ dept: e.d, line: e.l, shift: SHN[s] }); issues.push(SHN[s] + ' paper not received' + (worked && !nd ? ' (' + as!.p + ' present)' : '')); }
        if (due || (e.on[s] && n)) gx.expected++;
        cells.push(t);
        if (!first) { attc.push(''); return; }
        attc.push(as ? (as.from ? 'Carried  ·  ' + as.p : as.p + ' present') : '—');
        const z = exp.some(function (x) { return lc(x.d) === kd && isZero(x.d, x.l, s); });
        if (worked && !nd && !z) { gx.attNoProd.push({ dept: e.d, shift: SHN[s], present: as!.p }); if (!missing) issues.push(SHN[s] + ': ' + as!.p + ' present, nothing recorded'); }
        if (nd && (!as || as.from)) { gx.prodNoAtt.push({ dept: e.d, shift: SHN[s], from: as ? as.from : '' }); issues.push(SHN[s] + ': production recorded, no attendance sheet' + (as ? ' (carried from ' + as.from + ')' : '')); }
      });
      pRows.push([issues.length ? 'W' : 'D', e.d, e.l, cells[0], cells[1], attc[0], attc[1], '', '', '', '', issues.join('   ·   ')]);
      named.expected.push({ dept: e.d, line: e.l, listed: true, day: slots[0], night: slots[1] });
    });
    named.noAttendance = gx.prodNoAtt;
    gx.attNoProd.forEach(function (x) { // the same department + shift also has a paper not received (on any of its lines): one gap, not two
      x.noPaper = gx.noPaper.some(function (p) { return p.dept === x.dept && p.shift === x.shift; }); if (x.noPaper) both++;
    });
    Object.keys(got).sort().forEach(function (k) { // rows of a line the list does not expect from that department (a department with one line takes them all)
      const g = got[k], kd = lc(g[2]); if (nLine[kd] === 1 || (seen[kd] && seen[kd][lc(g[3])])) return;
      pRows.push(['D', g[2], g[3] || 'no FG', g[0] ? recv(g[0]) : '—', g[1] ? recv(g[1]) : '—', '', '', '', '', '', '', g[3] ? 'this line is not on the expected list of the department' : 'rows with no FG: their line is not known']);
      const slot = (n: number): PaperSlot => (n ? { state: 'received', rows: n } : { state: 'notExpected', rows: 0 });
      named.expected.push({ dept: g[2], line: g[3] || 'no FG', listed: false, day: slot(g[0]), night: slot(g[1]) });
    });
    // 2. TX supplied with no painting record
    const tx = orders.filter(function (o) { return o.tab === 'TX' && o.plannedQty > 0; }), cRows: Grid = [];
    stableSort(tx.filter(function (o) { return N(o.suppliedNoRecord) > 0 || N(o.doneBySupplyOnly) > 0; }).map(function (o) { return [o, -N(o.suppliedNoRecord), -N(o.doneBySupplyOnly)] as const; }), [[1, true], [2, true]]).forEach(function (x) {
      const o = x[0], miss: string[] = [];
      (calcByKey[lc(o.key)] || []).forEach(function (c) { if (eq(c.stage, routing.finishOf('TX', c.part)) && c.pcsDayEnd - c.pcsDayEndPreMtr > 0) miss.push(str(c.part) + ' ' + fmtInt(c.pcsDayEnd - c.pcsDayEndPreMtr) + (eq(c.stage, 'Painting') ? '' : ' (' + lc(str(c.stage)) + ')')); });
      gx.sup += N(o.suppliedNoRecord); gx.supOpen += N(o.doneBySupplyOnly);
      cRows.push(['C', 'Transformer Painting', o.mo, o.soi, o.plannedQty, o.done, N(o.suppliedNoRecord), N(o.doneBySupplyOnly), '', '', '', fgBom(o) + (miss.length ? '   ·   no record: ' + miss.join(', ') : '')]);
    });
    // 3. a stage recorded below a later stage (by record only, the MTR as it stood before tracking)
    const below: StageBelow[] = [];
    Object.keys(rollGrp).forEach(function (k) {
      let later: OrderStage | null = null; // the later stage with the most recorded
      rollGrp[k].forEach(function (c) { // last stage first
        if (c.mtrKey !== '') return;
        const f = fill2([0, 1, 2].map(function (t) { return c.flooredPreMtrTrio[t] - c.recordedTrio[t]; })), nw = f[0], open = f[1];
        if (open > 0) {
          gx.below[0]++; gx.below[1] += open; gx.below[2] += nw;
          below.push({ dept: stageDept(c, routing), mo: c.order.mo, line: c.order.lineLabel, part: str(c.part), stage: str(c.stage), recorded: c.recordedTrio[2], laterStage: later ? str(later.stage) : '', laterRecorded: later ? Math.min(later.recordedTrio[2], c.qty) : '', newOnDay: nw, open: open, fgBom: fgBom(c.order) });
        }
        if (!later || c.recordedTrio[2] > later.recordedTrio[2]) later = c;
      });
    });
    // by department, the largest first
    named.below = stableSort(below.map(function (b, k) { return [b.dept, b.open, b.mo, b.part, k] as const; }), [[0, true], [1, false], [2, true], [3, true]]).map(function (x) { return below[x[4]]; });
    const bRows: Grid = named.below.map(function (b) { return ['B', b.dept, b.mo, b.line, b.part, b.stage, b.recorded, b.laterStage, b.laterRecorded, b.newOnDay, b.open, b.fgBom]; });
    // 4. the rules that infer
    const cut = [0, 0], fins = [0, 0], mtrF = [0, 0];
    function addFill(acc: number[], f: number[]) { const v = fill2(f); acc[0] += v[0]; acc[1] += v[1]; }
    Object.keys(cutAsBent).forEach(function (z) { // per FG + component: components cut that no bending paper shows yet
      const g = cutAsBent[z];
      addFill(cut, [S0, S1, S2].map(function (s) {
        function cum(l: [number, number][]) { return l.reduce(function (t, x) { return t + (x[0] <= s ? x[1] : 0); }, 0); }
        function unitsIn(l: Bucket[]) { return l.reduce(function (t: number, b: Bucket) { return t + bucketState(b, s).units; }, 0); }
        return pos(cum(g.c) + unitsIn(g.cb) - cum(g.b) - unitsIn(g.bb));
      }));
    });
    calc.forEach(function (c) {
      if (c.bendLift) addFill(cut, c.bendLift);
      if (c.finsLift) addFill(fins, c.finsLift);
      if (c.mtrKey === '') addFill(mtrF, [0, 1, 2].map(function (t) { return c.flooredTrio[t] - c.flooredPreMtrTrio[t]; }));
    });
    gx.rules = { D148: cut, D131: fins, D136: [gx.below[2] + mtrF[0], gx.below[1] + mtrF[1]], D127: [carried[0], carried[2]], D141: [gx.sup, gx.supOpen] };
    // 5. TX opening units not confirmed by the MTR supply
    const oRows: Grid = [];
    stableSort(tx.filter(function (o) { return o.openingOverSupply[0] > 0 || o.openingOverSupply[1] > 0; }).map(function (o) { return [o, -o.openingOverSupply[1], -o.openingOverSupply[0]] as const; }), [[1, true], [2, true]]).forEach(function (x) {
      const o = x[0];
      if (o.openingOverSupply[0] > 0) { gx.opUnits0 += o.openingOverSupply[0]; gx.opMOs0++; }
      if (o.openingOverSupply[1] > 0) { gx.opUnits += o.openingOverSupply[1]; gx.opMOs++; oRows.push(['O', 'TX Plan', o.mo, o.soi, o.plannedQty, o.doneAtOpening, o.doneAtOpening - o.openingOverSupply[1], o.openingOverSupply[1], '', '', '', fgBom(o)]); }
    });
    // layout
    const day = DWD[ymd(RD)[3]] + ' ' + fmtDMY(RD), nFix = gx.toClose = gx.noPaper.length + gx.attNoProd.length - both + gx.prodNoAtt.length;
    push(['S', 'IN SHORT  ·  ' + day + '  ·  whole day']);
    push(['H', 'Gap', '', 'On this day', 'Still open', '', '', '', '', '', '', 'Who closes it']);
    push([gx.noPaper.length ? 'W' : 'D', 'Papers not received', '', gx.noPaper.length, '', '', '', '', '', '', '', exp.length ? 'of ' + gx.expected + ' expected  ·  the department hands the paper, also when it made nothing (zero paper)' : 'the expected-papers list (Lists AO:AR) is empty']);
    push([gx.attNoProd.length ? 'W' : 'D', 'Present, nothing recorded', '', gx.attNoProd.length, '', '', '', '', '', '', '', 'department + shift with workers present and no production row' + (both ? '  ·  ' + both + ' of them in the row above too' : '')]);
    push([gx.prodNoAtt.length ? 'W' : 'D', 'Production, no attendance sheet', '', gx.prodNoAtt.length, '', '', '', '', '', '', '', 'department + shift with production rows and no attendance sheet of its own: the attendance shown is carried from an earlier day (D127), or there is none']);
    push([gx.sup || gx.supOpen ? 'W' : 'D', 'TX units supplied, no painting record', '', gx.sup, gx.supOpen, '', '', '', '', '', '', 'Transformer Painting  ·  units in Done only because the MTR shows them supplied (D141)']);
    push([gx.below[1] ? 'W' : 'D', 'Recorded below a later stage', '', gx.below[2], gx.below[1], '', '', '', '', '', '', 'pieces  ·  ' + n1(gx.below[0], 'MO component', 'MO components') + '  ·  the department of the earlier stage']);
    push(['D', 'TX opening units not confirmed by supply', '', '', gx.opUnits, '', '', '', '', '', '', n1(gx.opMOs, 'MO', 'MOs') + '  ·  tracking only, nothing to correct  ·  it was ' + fmtInt(gx.opUnits0) + ' in ' + n1(gx.opMOs0, 'MO', 'MOs') + ' when tracking started']);
    push(['E']); push(['S', 'PAPERS AND ATTENDANCE  ·  expected against received']);
    push(['H', 'Department', 'Line', 'Day paper', 'Night paper', 'Day attendance', 'Night attendance', '', '', '', '', 'To correct']);
    if (pRows.length) pRows.forEach(push); else push(['N', 'The expected-papers list (Lists AO:AR) is empty']);
    push(['E']); const supAt = out.length; push(['S', 'TRANSFORMERS  ·  SUPPLIED TO AREA 2 WITH NO PAINTING RECORD  ·  ' + n1(gx.sup, 'unit', 'units') + ' on this day  ·  ' + fmtInt(gx.supOpen) + ' still open ' + since]);
    push(['H', 'Department', 'MO', 'SOI', 'Planned', 'Done', 'On this day', 'Still open', '', '', '', 'FG  ·  BoM  ·  components with no record']);
    if (cRows.length) cRows.forEach(push); else push(['N', 'Every supplied unit has its painting record']);
    named.supplied = out.slice(supAt);
    push(['E']); const belowAt = out.length; push(['S', 'RECORDED BELOW A LATER STAGE  ·  ' + fmtInt(gx.below[2]) + ' pcs new on this day  ·  ' + fmtInt(gx.below[1]) + ' pcs open ' + since]);
    push(['H', 'Department', 'MO', 'Line', 'Component', 'Stage', 'Recorded', 'Later stage', 'Recorded there', 'New on this day', 'Open', 'FG  ·  BoM']);
    if (bRows.length) bRows.forEach(push); else push(['N', 'No stage is recorded below a later one']);
    named.belowRows = out.slice(belowAt);
    push(['E']); push(['S', 'FILLED BY A RULE, NOT BY A PAPER']);
    push(['H', 'Rule', '', 'On this day', 'Open ' + since, 'Counted in', '', '', '', '', '', 'What the rule does']);
    [['D148', 'Bending = cutting (TX)', 'components', 'bending counted from the cutting papers, with no bending paper of its own'],
      ['D131', 'Tank painted = fins welded (TX)', 'fins pcs', 'fins welding counted from the tank painting record'],
      ['D136', 'A later stage or the MTR is a floor', 'pcs', 'an earlier stage lifted to a later stage record (' + fmtInt(gx.below[1]) + ' open) or to the MTR supply (' + fmtInt(mtrF[1]) + ' open)'],
      ['D127', 'Attendance carried', 'dept x shift', 'no attendance sheet: the last recorded one of that department + shift is shown (' + fmtInt(carried[1]) + ' workers on this day)'],
      ['D141', 'Supplied, no painting record (TX)', 'units', 'whole units in Done only because the MTR shows them supplied']].forEach(function (r) {
      const v = gx.rules[r[0]]; push(['R', r[0] + '  ·  ' + r[1], '', v[0], v[1], r[2], '', '', '', '', '', r[3]]);
    });
    push(['E']); push(['S', 'TRANSFORMERS  ·  OPENING UNITS NOT CONFIRMED BY THE MTR SUPPLY  ·  ' + n1(gx.opUnits, 'unit', 'units') + ' in ' + n1(gx.opMOs, 'MO', 'MOs') + '  ·  tracking only']);
    push(['H', 'Source', 'MO', 'SOI', 'Planned', 'Done at opening', 'Confirmed by supply', 'Not confirmed', '', '', '', 'FG  ·  BoM']);
    if (oRows.length) oRows.forEach(push); else push(['N', 'The MTR supply confirms every opening unit']);
    return { named, view: { rows: out, raw: gx, top: day + '   ·   ' + (nFix ? n1(nFix, 'paper gap', 'paper gaps') + ' to close' : 'no paper gap') + '   ·   ' + n1(gx.sup, 'TX unit', 'TX units') + ' supplied with no painting record on this day, ' + fmtInt(gx.supOpen) + ' still open' } };
  }
  return { gapsTab };
}
/** What the Paper gaps tab gives: its rows, the numbers behind them and its title. */
export type GapsView = ReturnType<ReturnType<typeof gapsReport>["gapsTab"]>["view"];
