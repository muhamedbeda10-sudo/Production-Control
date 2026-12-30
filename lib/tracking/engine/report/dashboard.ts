// The Dashboard's figures of a day: per product line, the plan as it stands, the departments and their attendance, the
// component progress, the fixed blocks (H5 S2; dashLayoutReport lays them out).
import { paperPieces } from "../../../domain/rules/partNumbers";
import { N, blank, eq, isNum, lc, stableSort, str, fmtInt, type Cell, type Grid, type Row } from "../values";
import type { MtrCounted } from "../mtr";
import { fmtDM } from "../dates";
import { LVP, LV_PANELS, MBP, SHOT, STAGES, STAGES4, TXP, planStageOf } from "../layout";
import { onPress } from "../stages";
import type { Routing } from "../../../domain/rules/routing";
import { bandPQ, bandRows, onLine, pcsCell, pctTxt, reportStageOf, DASH_DEL, DONE_W, dashPad } from "./format";
import type { OrderStage, Order, Sums, Rows, UnitField, CalcNum, MonthScope, LineFigures, DashBlock, PartsProgress, Shift, ReportDay, LogView, DashLine, DashStageShares, DashHeat, DashHeatRow, DashDelayedList, DashDelayedMo } from "../types";
import type { DeptCell, DeptPiece, NoOrderUnits } from "../result";

export interface DashboardReportDeps extends ReportDay, LogView {
  routing: Routing;
  HEAD6: string[];
  LN3: [string, string[]][];
  MB_CUT_PARTS: ReadonlySet<string>;
  readonly MSCOPE: MonthScope | null;
  SHF: Shift;
  SHORT: Record<string, string>;
  SHT: string;
  TF: CalcNum;
  calcByKey: Record<string, OrderStage[]>;
  cell: (o: Order, s: Cell, p: Cell, f: CalcNum) => number | "" | "-";
  co: (ls: Cell[], pred: (o: Order) => boolean) => number;
  combos: Record<string, 1>;
  cp: (f: keyof OrderStage, l: Cell, s: Cell, p?: Cell) => number;
  detLink: (o: Order | null | undefined, v: Cell, g?: Cell, f?: Cell) => Cell;
  fgBom: (o: Order) => string;
  hasLS: (l: Cell, s: string) => boolean;
  heatLog: Grid;
  inScope: (o: Order) => boolean;
  isOk: (i: number) => boolean;
  lineShift: (l: string, s: string, p: string, shift: string) => number;
  noOrderUnits: (l: string, s: string, p: string) => NoOrderUnits[];
  minifs: (key: Cell, stage: string, f: UnitField) => number;
  mkF: keyof Order;
  moHead: (o: Order) => [number, number, Cell];
  /** The MTR lines in component units (mtrCounted, ADR 0108). */
  mtr: { lines: MtrCounted[] };
  noOrd: (ls: Cell[]) => boolean;
  openOf: (o: Order) => [string, string];
  orders: Order[];
  partsProgress: () => PartsProgress[];
  pcsLink: (v: Cell, line: Cell, stage: Cell, part: Cell, moKey?: Cell) => Cell;
  piecesOn: { (o: Order): boolean; (o: Order, s: Cell, p: Cell): PartsProgress["left"] | undefined; };
  qSh: (q: number[]) => number;
  so: (f: keyof Order, ls: Cell[], pred?: (o: Order) => boolean) => number;
  srcDelivery: (part: Cell, label: string, v: Cell) => Cell;
  srcDept: (lines: string[], stage: string, part: Cell, label: string, v: Cell, shot?: boolean, press?: boolean) => Cell;
  srcDeptKey: (lines: string[], stage: string, part: Cell, shot?: boolean) => string;
  /** The department tables' cells by name (the production report's, #802): filled as the tables are made. */
  deptCells: DeptCell[];
  tgtOrBlank: (l: Cell, ask?: { stage?: string; component?: string }) => Cell;
  workedToday: (o: Order) => boolean;
}

/** The Dashboard's line of a plan line group (LN3: TX; USS + PSS; MB). */
export const dashLineOf = (ls: readonly string[]): DashLine => (ls[0] === 'TX' ? 'TX' : ls[0] === 'MB' ? 'MB' : 'LV');

export function dashboardReport(ctx: DashboardReportDeps) {
  const { HEAD6, LN3, MB_CUT_PARTS, RD, SHF, SHORT, SHT, TF, calcByKey, cell, co, combos, cp, detLink, fgBom, hasLS, heatLog, inScope, isOk, lineShift, noOrderUnits, log, logIJ, logX, minifs, mkF, moHead, mtr, noOrd, openOf, orders, partsProgress, pcsLink, piecesOn, qSh, rdNum, routing, so, srcDelivery, srcDept, srcDeptKey, tgtOrBlank, workedToday, deptCells } = ctx;

  // One row per part the MO has; TODAY stages, then DONE TO DATE stages side by side (same look for TX, MB, LV; Beda 05-12 11:07).
  function partSection(title: string, ls: string[], parts: string[], stages: string[], label?: Record<string, string>) {
    const n = stages.length, out: Rows = [], sh = stages.map(function (s) { return s === 'Bending' && ls[0] === 'MB' ? 'BEND / PRESS' : SHORT[s]; });
    const g: Cell[] = ['G', '', '', '', '', '', '', '', 'TODAY']; for (let i = 1; i < n; i++) g.push(''); g.push('DONE TO DATE');
    out.push(['S', title]); out.push(g);
    out.push(['H', ls[0] === 'TX' ? 'SOI' : 'SO', 'MO', ls[0] === 'TX' ? 'FG / BOM' : 'BOM'].concat(HEAD6, ['Part'], sh, sh));
    const mos = orders.filter(function (o) {
      if (!onLine(o, ls) || !workedToday(o)) return false;
      return TF === 'todayPieces' || (calcByKey[lc(o.key)] || []).some(function (c) { return isNum(c[TF]) && c[TF] > 0; }) || piecesOn(o);
    });
    const th = [0, 0], tot = stages.map(function () { return 0; });
    mos.forEach(function (o) {
      const mh = moHead(o); th[0] += mh[0]; th[1] += mh[1];
      const mine = parts.filter(function (p) { return (calcByKey[lc(o.key)] || []).some(function (c) { return eq(c.part, p); }); });
      mine.forEach(function (p, k: number) {
        const t = stages.map(function (s0, i): Cell {
          const s = reportStageOf(o.lineLabel, s0, RD), v = cell(o, s, p, TF); if (isNum(v)) tot[i] += v; // USS: BEND = its CUT on the days before 29-12 (ADR 0104, 0151)
          const lp = piecesOn(o, s, p);
          return lp ? pcsLink(pcsCell(v, lp), ls[0], s, p, o.key) : v;
        });
        const d = stages.map(function (s) { return cell(o, reportStageOf(o.lineLabel, s, RD), p, 'pcsDayEnd'); });
        const fgb = fgBom(o);
        const lead: Cell[] = k === 0 ? ([o.soi, detLink(o, o.mo), fgb + (ls.length > 1 ? '  ·  ' + str(o.lineLabel) : '')] as Cell[]).concat(mh) : ['', '', '', '', '', ''];
        out.push(([k === 0 ? 'P' : 'Q'] as Cell[]).concat(lead, [(label && label[p]) || p], t, d));
      });
    });
    bandRows(out, bandPQ);
    out.seps = [4, 7, 8, 8 + n, 8 + 2 * n];
    if (!mos.length) out.push(['N', 'No production recorded on this date']);
    else out.push((['Z', 'Total', '', mos.length + ' MOs'] as Cell[]).concat(th, [th[0] === 0 ? '' : pctTxt(Math.min(1, th[1] / th[0])), 'Today'], tot));
    return out;
  }
  // one department row's cells by name, beside the grid's row: what the cell shows, its units and loose pieces, its Sources block
  // each cell carries its own target (a component's own at the stage, else the stage's, else the line's: ADR 0123)
  function deptRow(group: DashLine, dept: string, stage: string, done: number, need: number, cells: (Omit<DeptCell, 'group' | 'dept' | 'stage' | 'target' | 'achieved' | 'loose'> & { tg: Cell; loose?: DeptPiece[] })[]) {
    cells.forEach(function ({ tg, ...c }) { deptCells.push({ group, dept, stage, loose: [], ...c, target: N(tg) || null, achieved: need ? done / need : null }); });
  }
  // the units a cell counts that moved no MO's stage, per shift (Beda 17-12, #1141): the shift's units less what its MOs'
  // stage took in it
  function overOf(ls: Cell[], stageOf: (l: Cell) => string, p: string): Pick<DeptCell, 'overDay' | 'overNight' | 'noOrder'> {
    let day = 0, night = 0;
    const noOrder = ls.flatMap(function (l) { return noOrderUnits(str(l), stageOf(l), p); });
    noOrder.forEach(function (u) { day -= u.day; night -= u.night; }); // named on their own rows, not over a plan (ADR 0139)
    ls.forEach(function (l) { day += lineShift(str(l), stageOf(l), p, 'Day'); night += lineShift(str(l), stageOf(l), p, 'Night'); });
    Object.keys(calcByKey).forEach(function (k) { calcByKey[k].forEach(function (c) {
      if (eq(c.part, p) && ls.some(function (l) { return eq(c.line, l) && eq(c.stage, stageOf(l)); })) { day -= N(c.todayDayShift); night -= N(c.todayNightShift); }
    }); });
    return { overDay: Math.max(day, 0), overNight: Math.max(night, 0), noOrder };
  }
  const NO_OVER = { overDay: 0, overNight: 0, noOrder: [] };
  function shownOf(v: Cell): number | string | null { return v === '-' ? null : isNum(v) ? v : str(v); }
  function loose(lefts: PartsProgress['left']) { return lefts.reduce(function (t, x) { return t + x.q; }, 0); }
  // the cell's pieces short of a whole unit by MO (else BoM) and part: the rows a pcs figure opens (Beda 21-12)
  function piecesOf(xs: PartsProgress[]): DeptPiece[] { const out: DeptPiece[] = []; xs.forEach(function (x) { x.left.forEach(function (l) { if (l.q) out.push({ ref: x.ref, part: l.nm, pcs: l.q }); }); }); return out; }
  function deptSection() { // TX: what each department finished on the report day, whole components, vs the daily target per item
    const items = ['Core', 'Top Cover', 'Tank', 'Cable Box', 'Mono Box', 'Arrester Bracket', 'Fins'];
    const out: Grid = [['S', 'TRANSFORMERS  ·  DEPARTMENTS' + SHT],
      (['H', 'Department'] as Cell[]).concat(items.map(function (p) { return p === 'Core' ? 'Core Frame' : p; }), ['Target / day', 'Achieved'])];
    const mtrDay: Sums = {}; // Delivery = what the MTR sheet shows supplied to Area 2 on the report date (Beda 05-12)
    if (rdNum) mtr.lines.forEach(function (l) { const pt = l.part, q7 = l.m.qty; if (eq(l.m.date, RD) && pt !== undefined && isNum(q7)) mtrDay[lc(pt)] = (mtrDay[lc(pt)] || 0) + q7; });
    const shotQ: Sums = {}, shotPcs: Record<string, DeptPiece[]> = {}; // shot blasting: whole components (pieces when Parts # given) on the report day; no plan column
    log.forEach(function (r, i) {
      if (!logX[i].shot || !isOk(i) || !rdNum || r.date !== RD || !isNum(r.qty) || !eq(logIJ[i][1], 'TX') || (SHF && !eq(r.shift, SHF))) return;
      const k = lc(str(r.part)) + (logX[i].partNos.length ? '|p' : '|u'), pc = paperPieces(N(r.qty), logX[i].partNos); shotQ[k] = (shotQ[k] || 0) + pc;
      if (logX[i].partNos.length && pc) (shotPcs[lc(str(r.part))] = shotPcs[lc(str(r.part))] || []).push({ ref: str(r.mo) || str(r.fg) || logX[i].bom, part: 'Part ' + str(logX[i].partsNo), pcs: pc });
    });
    // TX bending = its cutting (ADR 0018): one row 'Cutting / Bending', never a copied Bending row (Beda 14-12, #717)
    ['Cutting', 'Welding', SHOT].concat(STAGES.slice(3)).forEach(function (s) {
      let done = 0, need = 0;
      const cells: Parameters<typeof deptRow>[5] = [], tg = tgtOrBlank('TX', { stage: s });
      const v = items.map(function (p): Cell {
        const label = p === 'Core' ? 'Core Frame' : p, tg = tgtOrBlank('TX', { stage: s, component: p }), na = { component: p, label, units: null, pieces: 0, shown: null, counted: null, fig: '', tg, ...NO_OVER };
        if (s === SHOT) {
          if (!combos[lc('TX|Welding|' + p)] || p === 'Fins') { cells.push(na); return '-'; }
          const u = shotQ[lc(p) + '|u'] || 0, pc = shotQ[lc(p) + '|p'] || 0; done += Math.min(u, N(tg) || u); need += N(tg);
          const shown = pc ? pcsCell(u, [{ q: pc, nm: '' }]) : u, c = srcDept(['TX'], s, p, label, shown, true);
          cells.push({ component: p, label, units: u, pieces: pc, shown: shownOf(shown), counted: u, fig: srcDeptKey(['TX'], s, p, true), tg, ...NO_OVER, loose: shotPcs[lc(p)] || [] });
          return c;
        }
        if (!combos[lc('TX|' + s + '|' + p)]) { cells.push(na); return '-'; }
        const q = s === 'Delivery' ? (mtrDay[lc(p)] || 0) : lineShift('TX', s, p, SHF || '*'); done += Math.min(q, N(tg) || q); need += N(tg);
        if (s === 'Delivery') { cells.push({ component: p, label, units: q, pieces: 0, shown: q, counted: q, fig: '', tg, ...NO_OVER }); return srcDelivery(p, label, q); }
        const pp = partsProgress().filter(function (x) { return x.line === 'TX' && qSh(x.q) > 0 && eq(x.stage, s) && eq(x.part, p); });
        let lefts: PartsProgress['left'] = []; pp.forEach(function (x) { lefts = lefts.concat(x.left); });
        const shown = pcsCell(q, lefts), c = srcDept(['TX'], s, p, label, shown); // units + pieces that made no whole unit; the cell links to its records (D202)
        cells.push({ component: p, label, units: q, pieces: loose(lefts), shown: shownOf(shown), counted: q, fig: srcDeptKey(['TX'], s, p), tg, ...overOf(['TX'], function () { return s; }, p), loose: piecesOf(pp) });
        return c;
      });
      const dept = s === 'Cutting' ? 'Cutting / Bending' : s;
      deptRow('TX', dept, s, done, need, cells);
      out.push((['K', dept] as Cell[]).concat(v, [tg, need ? pctTxt(done / need) : '']));
    });
    return out;
  }
  // Meter box / LV (USS, PSS): the same department table (Beda 07-12 07:41), stages Cutting..Painting, vs the line's daily target
  function lineDeptSection(title: string, ls: string[], items: string[], stages: string[], tl: string) {
    // tag 'L': items in C..J (blank slots padded), Target in K, Achieved in L (the colours read $K)
    const pad: string[] = []; for (let k = items.length; k < 8; k++) pad.push('');
    const out: Grid = [['S', title + SHT], (['H', 'Department'] as Cell[]).concat(items, pad, ['Target / day', 'Achieved'])];
    stages.forEach(function (s) {
      let done = 0, need = 0;
      const cells: Parameters<typeof deptRow>[5] = [], tg = tgtOrBlank(tl, { stage: s });
      const rs = str(planStageOf(s)); // MB press = the Bending slot of BODY / BOTT (planStageOf)
      const st = function (l: Cell) { return reportStageOf(l, rs, RD); }; // USS: the Bending row reads its Cutting on the days before 29-12 (ADR 0104, 0151); PSS its own bending
      const v = items.map(function (p): Cell {
        const tg = tgtOrBlank(tl, { stage: s, component: p }), na = { component: p, label: p, units: null, pieces: 0, shown: null, counted: null, fig: '', tg, ...NO_OVER };
        if (tl === 'MB' && (s === 'Pressing' ? !routing.pressed('MB', p) : (s === 'Bending' && routing.pressed('MB', p)))) { cells.push(na); return '-'; }
        const on = ls.filter(function (l) { return combos[lc(l + '|' + st(l) + '|' + p)]; }); if (!on.length) { cells.push(na); return '-'; }
        let q = 0, lefts: PartsProgress['left'] = [];
        on.forEach(function (l) { q += lineShift(l, st(l), p, SHF || '*'); });
        const pp = partsProgress().filter(function (x) { return ls.some(function (l) { return eq(x.line, l); }) && qSh(x.q) > 0 && eq(x.stage, st(x.line)) && eq(x.part, p); });
        pp.forEach(function (x) { lefts = lefts.concat(x.left); });
        need += N(tg);
        // hinge covers / glass holders at every stage (Beda 07-12 11:04, D119), every part at cutting and bending (Beda 22-12, ADR 0129):
        // the pieces as on the day's papers; the target counts boxes, so Achieved reads the units those pieces make by themselves
        const cutBend = tl === 'MB' && (eq(s, 'Cutting') || eq(s, 'Bending')), cv = cutBend || (tl === 'MB' && MB_CUT_PARTS.has(lc(p)));
        if (cutBend) q = Math.max(0, pp.reduce(function (t, x) { return t - x.units + x.unitsDay; }, q));
        // the press (Beda 21-12, 30-12): the pieces the press machine made on the day's papers (never what a press brake bent of the same part), a BODY key part one box each ("751 Box"), never units made
        // with pieces of earlier days; its Achieved reads them too
        const press = tl === 'MB' && s === 'Pressing', box = press && eq(p, 'BODY');
        // a box = the BODY's key part pressed (the DM box itself); its other Parts # (brackets, members) are no box (Beda 21-12)
        const boxPieces = function (i: number, qty: number) { const x = logX[i]; if (!x.partNos.length) return qty; const m = x.map; return m ? x.counts.reduce(function (a, [n, share]) { return a + (m[n] && m[n].key ? qty * share : 0); }, 0) : 0; };
        // the word says what was pressed: "N Box" when every piece counted is the box itself (Part #1 of each BODY map, or a row
        // with no Parts #); a top plate (#2, a key part too) in the cell makes it "N pcs"; a bracket is not counted, so not named (#1305)
        const isBox = function (i: number) { const x = logX[i]; return !x.partNos.length || x.counts.every(function ([n]) { return Number(n) === 1 || !(x.map && x.map[n] && x.map[n].key); }); };
        if (cv || press) { let pc = 0, boxes = box; const its: DeptPiece[] = []; log.forEach(function (r, i) {
          if (!(isOk(i) && rdNum && r.date === RD && isNum(r.qty) && !logX[i].step && eq(logX[i].stage, rs) && eq(r.part, p) && eq(logIJ[i][1], 'MB') && (!press || onPress(r)) && (!SHF || eq(r.shift, SHF)))) return;
          const n = box ? boxPieces(i, N(r.qty)) : N(r.qty); pc += n;
          if (n && !isBox(i)) boxes = false;
          if (n) its.push({ ref: str(r.mo) || str(r.fg), part: blank(logX[i].partsNo) ? str(r.part) : 'Part ' + str(logX[i].partsNo), pcs: n }); // the cell's pieces by paper row (Beda 21-12)
        }); const word = boxes ? ' Box' : ' pcs', shown = pc ? fmtInt(pc) + word : 0, c = srcDept(ls, rs, p, p, shown, false, press);
          const counted = press ? pc : q; done += Math.min(counted, N(tg) || counted);
          cells.push({ component: p, label: p, units: null, pieces: pc, shown, counted, fig: srcDeptKey(ls, rs, p), tg, ...NO_OVER, loose: its }); return c; }
        done += Math.min(q, N(tg) || q);
        const shown = pcsCell(q, lefts), c = srcDept(ls, rs, p, p, shown);
        cells.push({ component: p, label: p, units: q, pieces: loose(lefts), shown: shownOf(shown), counted: q, fig: srcDeptKey(ls, rs, p), tg, ...(s === 'Delivery' ? NO_OVER : overOf(on, st, p)), loose: piecesOf(pp) });
        return c;
      });
      deptRow(dashLineOf(ls), s, rs, done, need, cells);
      out.push((['L', s] as Cell[]).concat(v, pad, [tg, need ? pctTxt(done / need) : '']));
    });
    return out;
  }
  function tgtL(ls: Cell[]) { let t = 0, any = false; ls.forEach(function (l) { if (!noOrd([l])) { const v = tgtOrBlank(l); if (N(v)) { t += N(v); any = true; } } }); return any ? t : ''; }
  // 1. each plan where it stands now; made on the report day
  function planLines() { return LN3.map(function (x): LineFigures {
    const ls = x[1];
    return { none: noOrd(ls), req: so('plannedQty', ls), dn: so('done', ls), st: so('doneAtDayStart', ls), op: so('doneAtOpening', ls), sup: SHF === 'Night' ? 0 : so('suppliedNoRecord', ls), supA: so('suppliedNoRecord', ls), // sup: the MTR has no shift, shown with the day shift; supA: whole day (tie-out)
      ach: so('achievementWeight', ls), left: so('remaining', ls), mk: so(mkF, ls), mkD: so('finishedDayShift', ls), mkN: so('finishedNightShift', ls), tg: tgtL(ls),
      nMO: co(ls, function (o) { return o.plannedQty > 0; }), open: co(ls, function (o) { return o.plannedQty > 0 && o.status !== 'Completed'; }),
      del: co(ls, function (o) { return o.status === 'Delayed'; }), done: co(ls, function (o) { return o.status === 'Completed'; }), prog: co(ls, function (o) { return o.status === 'In Progress'; }) };
  }); }
  // done to date per stage: complete units that reached the stage / planned. Row over B:P in the tile groups
  // (3, 3, 2, 3, 3 columns): % on the group's first cell, 'units / planned' on its last.
  function planShares(): DashStageShares[] { return LN3.map(function (x) {
    const ls = x[1], none = noOrd(ls), req = so('plannedQty', ls);
    return { line: dashLineOf(ls), name: x[0], cells: STAGES.map(function (s) {
      const off = none || (s === 'Delivery' && ls[0] !== 'TX') || !ls.some(function (l) { return hasLS(l, s); });
      const v = off ? 0 : orders.filter(function (o) { return onLine(o, ls) && inScope(o); }).reduce(function (a, o) { return a + minifs(o.key, s, 'unitsDayEnd'); }, 0);
      return { stage: s, share: off ? '—' : (req ? Math.min(1, v / req) : ''), text: off ? '' : fmtInt(v) + ' / ' + fmtInt(req) };
    }) };
  }); }
  function planDone(shares: DashStageShares[]): Grid { return shares.map(function (l) {
    const row: Cell[] = [l.name];
    l.cells.forEach(function (c, k) { row.push(c.share); if (DONE_W[k] === 3) row.push(''); row.push(c.text); });
    return row;
  }); }
  // 4. component progress (rows 63-76): pieces done up to the report day / pieces required, per component x stage. The same
  // MO cells as MO Items 'DONE TO DATE' (field R), so an earlier day shows where things stood on that day (audit 07-12 15:25;
  // it read AI = to the newest Log day whatever the day picked). heatLog: the all-MOs cells, for the consistency check.
  function heat(items: [string, string, string][], stages: string[]): DashHeatRow[] {
    return items.map(function (it) {
      return { name: it[0], cells: stages.map(function (s): Cell {
        if ((it[1] !== 'TX' && s === 'Delivery') || noOrd([it[1]])) return '—';
        const I = cp('qty', it[1], s, it[2]), v = I === 0 ? '—' : Math.min(1, cp('pcsDayEnd', it[1], s, it[2]) / I);
        if (!ctx.MSCOPE) heatLog.push([it[0], it[1], s, it[2], v]);
        return v;
      }) };
    });
  }
  function planHeat(): DashHeat {
    const TX = heat(TXP.filter(function (p) { return p !== 'Mono Frame' && p !== 'Drain Valve'; }).map(function (p): [string, string, string] { return [p === 'Core' ? 'Core Frame' : p, 'TX', p]; }), STAGES);
    const MB = heat(MBP.map(function (p): [string, string, string] { return [p, 'MB', p]; }), STAGES4);
    const lvItems: [string, string, string][] = []; LV_PANELS.forEach(function (l) { if (!noOrd([l])) LVP.forEach(function (p) { lvItems.push([l + '  ·  ' + p, l, p]); }); });
    return { TX, MB, LV: heat(lvItems, STAGES4) };
  }
  // 5. delayed MOs (rows 78-90), oldest due date first
  function planDelayed(): DashDelayedList {
    let del = orders.filter(function (o) { return o.status === 'Delayed' && inScope(o); });
    del = stableSort(del.map(function (o) { return [o, isNum(o.dueDate) ? o.dueDate : 9e9, -N(o.remaining)] as const; }), [[1, true], [2, true]]).map(function (x) { return x[0]; });
    // every delayed MO is listed (Beda 07-12 11:28), DASH_DEL at most (the sheet is formatted that far); the rest: Delayed MOs tab
    return { count: del.length, mos: del.slice(0, DASH_DEL).map(function (o): DashDelayedMo {
      const w = openOf(o);
      return { key: o.tab, mo: o.mo, soi: o.soi, line: o.lineLabel, planned: o.plannedQty, done: o.done, remaining: o.remaining, due: isNum(o.dueDate) ? fmtDM(o.dueDate) : '',
        daysLate: isNum(o.dueDate) && rdNum ? RD - o.dueDate : '', achievement: isNum(o.achievement) ? o.achievement : '', product: str(o.product) + '  ·  ' + fgBom(o), why: w[0], open: w[1] };
    }) };
  }
  function planFixed(h: DashHeat, d: DashDelayedList) { const fx: DashBlock[] = []; // blocks that show where things stand (to date): the month view has its own (its MOs)
  const grid = function (rows: DashHeatRow[]): Grid { return rows.map(function (r) { return ([r.name] as Cell[]).concat(r.cells); }); };
  fx.push([63, 2, grid(h.TX)]);
  fx.push([63, 10, grid(h.MB).map(function (r) { return ([r[0], ''] as Cell[]).concat(r.slice(1)); })]); // name over J:K
  fx.push([73, 2, dashPad(grid(h.LV), 4, 5)]);
  fx.push([78, 2, [['DELAYED MOs  ·  ' + d.count + (d.count > DASH_DEL ? '  ·  the ' + DASH_DEL + ' oldest here, all in the Delayed MOs tab' : (d.count ? '  ·  all listed, oldest due first' : ''))]]]);
  const delRows: Grid = [];
  d.mos.forEach(function (m) {
    delRows.push([m.mo, m.soi, '', m.line, m.planned, m.done, m.remaining, m.due, m.daysLate, m.achievement, m.product]);
    delRows.push([m.why, m.open, '', '', '', '', '', '', '', '', '']);
  });
  if (!d.count) delRows.push(['No delayed MOs', '', '', '', '', '', '', '', '', '', '']);
  fx.push([80, 2, dashPad(delRows, Math.max(20, delRows.length), 12).map(function (r: Row) { return r.slice(0, 11); })]);
  // 7. chart data (hidden columns S:V): MOs by status, plan progress
  fx.push([31, 19, LN3.map(function (x) { return ([x[0]] as Cell[]).concat(['Completed', 'In Progress', 'Delayed'].map(function (st) { return co(x[1], function (o) { return o.status === st; }); })); })]);
  fx.push([36, 19, LN3.map(function (x) { return [x[0], so('done', x[1]), so('remaining', x[1])]; })]);
  return fx; }
  return { deptSection, lineDeptSection, partSection, planLines, planShares, planDone, planHeat, planDelayed, planFixed };
}
