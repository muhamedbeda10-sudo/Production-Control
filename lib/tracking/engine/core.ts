// The tracking engine: every production-tracking number of the app, computed from the inputs (plans, records, attendance,
// MTR supply, weekly plans, settings) for one report day and shift. Typed app code (H5); it gives exactly the figures of
// the sheet engine it replaced (the number lock, lib/tracking/numberLock.test.ts).
import { paperPieces } from "../../domain/rules/partNumbers";
import { N, blank, col, eq, isNum, lc, padRow, str, type Cell, type Grid } from "./values";
import { fmtDMY, isoDay, monthLabel, monthValue, ymd } from "./dates";
import { serialOfYmd } from "../../domain/rules/calendar";
import { LVP, LV_PANELS, LV_PANELS_ALWAYS, MBP, PLAN, STAGES, STAGES4, isWStep, type Line } from "./layout";
import { LOG_COLS, inputRecords } from "./inputs/tables";
import { mtrCounted, mtrSupplyOf, soiBomsOf } from "./mtr";
import { ek, fgBomS, onLine, pctTxt, stack } from "./report/format";
import type { ClosedNoPaper, CutPrograms, OrderStage, Order, OrderParts, MtrReview, WeekCompDue, TrackInputs, Sums, CalcNum, PlanLinks, MonthScope, DashRaw, ReportDay, LogView, LineFigures, DashBlock, DashLine } from "./types";
import { machineLogsReport } from "./report/machineLogs";
import { dashLayoutReport } from "./report/dashLayout";
import { weeklyPlanOf } from "./weeklyPlan";
import { blastedOf } from "./shotPlacement";
import { orderFiguresOf } from "./orderFigures";
import { planCellsOf, fillPlanRows } from "./planCells";
import { stageFiguresOf } from "./stageFigures";
import { logRecordsOf } from "./logRecords";
import { orderStagesOf } from "./orderStages";
import { countsOf } from "./counts";
import { ordersOf } from "./orders";
import { settingsOf } from "./settings";
import { dayPiecesOf, piecesDoneOf } from "./partPieces";
import { cutTallyOf, cutSumsOf } from "./placement";
import { piecesReport } from "./report/pieces";
import { dashboardReport, dashLineOf } from "./report/dashboard";
import { checksReport } from "./checks";
import { detailLinksOf } from "./report/detailLinks";
import { detailsReport } from "./report/details";
import { attReport, attendanceOf } from "./report/att";
import { trackingResultOf, type DashScope, type DashToday, type DeptCell, type ProductionReportFigures } from "./result";
import { delayedReport } from "./report/delayed";
import { gapsReport } from "./report/gaps";
import { closedListOf } from "./report/closedNoPaper";
import { sourcesReport } from "./report/sources";
import { mtrReport } from "./report/mtrTab";

// The rules' version: stamped on every stored day (raw.v). A stored day of another version is computed again before a
// month adds it up (Report.gs rsMonths_). Raise it whenever a rule changes what a day's numbers mean.
const VER = '2026-12-30 B32';
// ---------- main: the steps of one run, in order ----------
function computeAll(inp: TrackInputs) {
  const RD = inp.rd as number, rdNum = isNum(RD); // RD is '' when there is no report day: every use below is guarded by rdNum
  const day: ReportDay = { RD, rdNum };
  const MS = rdNum ? serialOfYmd(ymd(RD)[0], ymd(RD)[1], 1) : null; // first day of the report month (Sheet 2 month-wise)
  const { tally } = cutTallyOf({ ...day, MS });
  const settings = inp.settings; // the plant's settings (ADR 0083)
  // the input tables as typed records (inputs/tables.ts: the one place that knows the columns)
  const I = inputRecords(inp);
  const { perUnit, txParts, lvParts, mtrItems, routeOf, routing, target, weekend } = settingsOf({ settings, day: rdNum ? isoDay(RD) : '' });
  const { stageIn, orderByKey, newKeys, orders, fgTab } = ordersOf({ inp });
  const { calc, txTwins, naCells } = orderStagesOf({ newKeys, orderByKey, perUnit, routing, stageIn });
  const { applyCounts, heldTo } = countsOf({ ...day, MS, counts: I.count });
  applyCounts(calc); // the counts on the floor (ADR 0055): openings, and the papers they hold
  const { partStages, eff, effBP, pBucketList, pBuckets, doneIn, log, wholeU, logX, isOk, logIJ, PCS_ONLY, partsLabel, bucketState, cumThrough, cumWin, legKey, legName, pmap, PCS_R0, cutAsBent, MB_CUT_PARTS, findMO, cutPrograms } = logRecordsOf({ ...day, I, calc, heldTo, fgTab, inp, lvParts, orders, routing, txParts });
  const logView: LogView = { log, logIJ, logX };
  const { sBefore, sOnDay, sOn, allocZ, sAll, sOnDayE, pinME, pinBE, pinZE, sOnE, sBeforeM, bpS, bpM, bpB, bpZ, lineShift, noOrderUnits } = cutSumsOf({ ...day, doneIn, eff, effBP, pBucketList, pBuckets, routeOf, tally });
  const mtr = mtrCounted(I.mtr, mtrItems, soiBomsOf(orders).soiBoms); // the MTR lines in component units, the one reading every count uses (ADR 0108)
  const { mtrPre, mtrPreM, mtrBefore, mtrTo, mtrMax, REV_FROM, soiBoms, bomName, mtrRev, mtrUnmapped, mtrAccessory, mtrPaired } = mtrSupplyOf({ ...day, I, MS, mtr, orders });
  const { txDone, minifs, calcByKey, compAch, pendO, placedRow, logPlaced, byZ, rollGrp, combos, openOf, notPlacedWhy, mtrOver, mtrOverTo } = stageFiguresOf({ ...logView, ...day, PCS_ONLY, allocZ, bpB, bpM, bpS, bpZ, calc, eff, isOk, mtrBefore, mtrPre, mtrPreM, mtrTo, pinBE, pinME, pinZE, routeOf, routing, sAll, sBefore, sBeforeM, sOn, sOnDay, sOnDayE, sOnE, txTwins, wholeU });
  const { dayLoose, dayUnits, nkClosed, pcsDone, pcsGot } = piecesDoneOf({ ...day, bucketState, byZ, cumThrough, cumWin, legKey, pBucketList, pBuckets, routeOf, wholeU });
  const { txStatus, planOut } = planCellsOf({ calc, inp, naCells });
  const { mof, mofOut } = orderFiguresOf({ I, calcByKey, minifs, orders, txDone, txStatus,
    blasted: blastedOf({ ...day, inp, MS, orders, calcByKey: (key) => calcByKey[lc(key)] ?? [], logIJ, planOut: planOut.TX, txStatus, routing, day: rdNum ? isoDay(RD) : '' }) });
  const { wkCur, wkCurStart, WCOMP, weekComps } = weeklyPlanOf({ ...day, I, calcByKey, compAch, minifs, mof, mofOut, orders, target, weekend });
  // ---------- Details (D160) ----------
  const { detailsTab, orderParts } = detailsReport({ ...logView, ...day, calc, fgBom, legName, orders, pcsDone, pcsGot, pendO, placedRow, planOut, pmap, partStages, routing });
  const detOut = detailsTab();
  const { detRow, detF, detLink } = detailLinksOf({ detOut }); // report tabs: text links only (rsLinkText_)
  const { pcsAt, piecesTab, pcsLink, piecesGot } = piecesReport({ ...day, PCS_R0, byZ, detLink, legName, pcsDone, pcsGot });
  // The plan tabs: each MO cell and each done cell links to its Details rows (Code.gs writes them as formulas)
  const planLinks = {} as Record<Line, PlanLinks>;
  (['TX', 'MB', 'LV'] satisfies Line[]).forEach(function (tab) {
    const P = PLAN[tab], g = planOut[tab].grid, L = g.map(function (r) { return r.map(function () { return ''; }); }), M = g.map(function () { return ['']; });
    calc.forEach(function (c) {
      if (c.order.tab !== tab || !isNum(c.planCol)) return;
      const ri = c.order.rowIdx - 3, ci = (c.planCol as number) - P.doneFrom, v = g[ri] ? g[ri][ci] : '', row = detRow(c.order, c.part, c.stage);
      if (isNum(v) && row) L[ri][ci] = detF(row, v); // the component's row on the Details tab
    });
    orders.forEach(function (o) { if (o.tab !== tab) return; const m = col(o.row, P.mo), row = detRow(o); if (row && !blank(m) && M[o.rowIdx - 3]) M[o.rowIdx - 3][0] = detF(row, m); });
    planLinks[tab] = { grid: L, mo: M };
  });

  // MSCOPE: the Dashboard month view counts only the MOs planned in that month (Beda 07-12 11:12, D120); null = every MO
  let MSCOPE: MonthScope | null = null;
  function inScope(o: Order) { return !MSCOPE || MSCOPE.keys[lc(o.key)] === 1; }
  function so(f: keyof Order, ls: Cell[], pred?: (o: Order) => boolean) { let s = 0; orders.forEach(function (o) { const v = o[f]; if (onLine(o, ls) && inScope(o) && (!pred || pred(o)) && isNum(v)) s += v; }); return s; }
  function co(ls: Cell[], pred: (o: Order) => boolean) { let n = 0; orders.forEach(function (o) { if (onLine(o, ls) && inScope(o) && pred(o)) n++; }); return n; }
  // cp / hasLS run thousands of times per report: sums are indexed once per field (calc is final by here; same "=" rules as eq)
  const cpIdx: Record<string, Sums> = {};
  let lsIdx: Record<string, 1> | null = null;
  function cp(f: keyof OrderStage, l: Cell, s: Cell, p?: Cell) {
    const ck = f + (MSCOPE ? '|' + MSCOPE.label : ''); let m = cpIdx[ck];
    if (!m) {
      m = cpIdx[ck] = {};
      calc.forEach(function (c) { const v = c[f]; if (!isNum(v) || (MSCOPE && MSCOPE.keys[lc(c.moKey)] !== 1)) return; let k = ek(c.line) + '|' + ek(c.stage); m![k] = (m![k] || 0) + v; k += '|' + ek(c.part); m![k] = (m![k] || 0) + v; });
    }
    return m[ek(l) + '|' + ek(s) + (p === undefined ? '' : '|' + ek(p))] || 0;
  }
  function hasLS(l: Cell, s: string) {
    if (!lsIdx) { const idx: Record<string, 1> = (lsIdx = {}); calc.forEach(function (c) { idx[ek(c.line) + '|' + ek(c.stage)] = 1; }); }
    return !!lsIdx[ek(l) + '|' + ek(s)];
  }
  function tgtOrBlank(l: Cell, ask?: { stage?: string; component?: string }) { const t = target(l, ask); return t === null ? '' : t; } // the target on the report day (ADR 0123)

  // ---------- Daily Report ----------
  const drTop = { F2: 0, J2: '' };
  if (rdNum) {
    log.forEach(function (r, i) { if (eq(r.date, RD) && logIJ[i][0].charAt(0) === '⚠') drTop.F2++; });
    mof.forEach(function (r, i) { if (eq(r.date, RD) && mofOut[i][1].charAt(0) === '⚠') drTop.F2++; });
  }
  drTop.J2 = inp.mtrError ? 'Not linked yet' : 'Linked · last MTR ' + fmtDMY(mtrMax === null ? 0 : mtrMax);
  const summary: Cell[][] = [];
  // USS and PSS always; LSS (#1150) and SLP (#1156), planned now and then, when the month plans them
  ['TX', ...LV_PANELS.filter(function (l) { return LV_PANELS_ALWAYS.includes(l) || !noOrd([l]); }), 'MB'].forEach(function (l) {
    const ls = [l];
    const G = so('plannedQty', ls), H = so('done', ls), I = G === 0 ? '' : Math.min(1, so('achievementWeight', ls) / G);
    const K = so('finishedDayShift', ls), L = so('finishedNightShift', ls), Nt = tgtOrBlank(l);
    summary.push([co(ls, function (o) { return o.plannedQty > 0 && o.status !== 'Completed'; }), co(ls, function (o) { return o.status === 'Completed'; }),
      co(ls, function (o) { return o.status === 'In Progress'; }), co(ls, function (o) { return o.status === 'Delayed'; }), G, H, I, I === '' ? '' : 1 - I,
      K, L, K + L, Nt, N(Nt) === 0 ? '' : (K + L) / N(Nt), so('deliveredOnDay', ls), so('deliveredToDate', ls)]);
  });
  const tot = [0, 1, 2, 3, 4, 5].map(function (i) { return summary.reduce(function (s, r) { return s + N(r[i]); }, 0); });
  // the Total's achievement is weighted by the planned quantity, as each line's (#628 phase 3; was done ÷ planned)
  const Ti = tot[4] === 0 ? '' : Math.min(1, so('achievementWeight', ['TX', ...LV_PANELS, 'MB']) / tot[4]);
  summary.push((tot as Cell[]).concat([Ti, Ti === '' ? '' : 1 - Ti,
    summary.reduce(function (s, r) { return s + N(r[8]); }, 0), summary.reduce(function (s, r) { return s + N(r[9]); }, 0), summary.reduce(function (s, r) { return s + N(r[10]); }, 0),
    '', '', summary.reduce(function (s, r) { return s + N(r[13]); }, 0), summary.reduce(function (s, r) { return s + N(r[14]); }, 0)]));
  // the template has no formula in N10:O10

  // ---------- Daily Fabrication Report (layout of the old daily report, Beda 05-12) ----------
  // Row tag in column A drives the colours: S section, G group header, H header, T today line, C done-to-date line,
  // P first part row of an MO (MB/LV), Q other part rows, Z total, N nothing, A attendance row, E spacer.
  const SHORT: Record<string, string> = { Cutting: 'CUT', Bending: 'BEND', Welding: 'WELD', Painting: 'PAINT', Delivery: 'DLV' };
  // Shift filter in the Daily Report title bar (Beda 05-12): Day, Night or both. S = day, T = night, U = whole day (Calc).
  const shTxt = str(inp.shift), SHF = (/day/i.test(shTxt) && /night/i.test(shTxt)) ? '' : (/night/i.test(shTxt) ? 'Night' : (/day/i.test(shTxt) ? 'Day' : ''));
  const TF: CalcNum = SHF === 'Day' ? 'todayDayShift' : (SHF === 'Night' ? 'todayNightShift' : 'todayPieces'), SHI = SHF === 'Day' ? [0] : (SHF === 'Night' ? [1] : [0, 1]);
  const { partsProgress, ppMO, qSh, piecesOn, workedToday, pieceWork } = dayPiecesOf({ ...logView, ...day, SHF, SHI, bucketState, calcByKey, dayLoose, dayUnits, doneIn, legName, orders, pBucketList, pBuckets });
  const { gapsTab } = gapsReport({ ...day, I, SHF, bucketState, calc, calcByKey, cutAsBent, fgBom, log, logIJ, orders, papers: settings.papers, rollGrp, routing, weekend });
  const { srcDept, srcDelivery, srcView, srcDeptKey, srcDeptRecords, srcRecordOf } = sourcesReport({ ...logView, ...day, I, SHF, bucketState, cumThrough, fgBom, legKey, legName, mtrItems, orders, pBuckets, partsProgress, pcsAt, pcsDone, get pcsGotR() { return piecesGot(); }, pendO, piecesTab, placedRow, ppMO, qSh, soiBoms });
  const SHT = SHF ? '  ·  ' + SHF.toUpperCase() + ' SHIFT' : '';
  const attendance = attendanceOf({ ...day, I, SHF, depts: settings.depts });
  const { attSection } = attReport({ SHT, attendance });
  function cell(o: Order, s: Cell, p: Cell, f: CalcNum) { // pieces of one MO / stage / part; '-' when the MO does not need it
    const rows = (calcByKey[lc(o.key)] || []).filter(function (c) { return eq(c.stage, s) && eq(c.part, p); });
    if (!rows.length) return '-';
    const v = rows.reduce(function (a, c) { return a + c[f]; }, 0);
    return v === 0 ? '' : v;
  }
  function moHead(o: Order): [number, number, Cell] { // Required, units done to date, achievement (Beda 05-12 11:27: only these three)
    return [o.plannedQty, o.done, pctTxt(o.achievement)];
  }
  function fgBom(o: Order) { return fgBomS(o.fgCode, o.tab === 'TX' ? col(o.row, PLAN.TX.bom) : ''); }
  const HEAD6 = ['Required', 'Done', 'Achieved'];
  const SHOW_REVIEW = false; // Beda 08-12 06:02 (D149): the FOR REVIEW tables (MTR tab, Delayed MOs tab) are not shown on the report; the Log columns keep each row's 'not placed'
  const MTR_REV_MAX = 60, MTR_NAME: Record<string, string> = { Core: 'Core Frame' };
  // Two tables side by side (Beda 07-12 07:43: attendance next to its production table, not under it): the left one in
  // A..L, column M a gap (Beda 07-12 08:12: not stuck together), the right one from N. Tag = left tag + right tag ('KA');
  // one letter when both are the same or one side is empty. The Daily Report colours read LEFT($A) on A..L, RIGHT($A) on N..U.
  const SIDE_C = 13;
  function side(L: Grid, R: Grid): Grid {
    const out: Grid = [];
    for (let k = 0; k < Math.max(L.length, R.length); k++) {
      const l = L[k] || ['E'], r = R[k] || ['E'], row = padRow(l.slice(0, SIDE_C), SIDE_C).concat(r.slice(1));
      row[0] = l[0] === r[0] ? l[0] : str(l[0]) + str(r[0]);
      out.push(row);
    }
    return out;
  }
  const E: Grid = [['E']];
  const TXORD = ['Fins', 'Core', 'Top Cover', 'Tank', 'Cable Box', 'Arrester Bracket', 'Mono Box']; // no Mono Frame / Drain Valve (Beda 05-12)
  // Daily Report = the production tables; the per-MO item tables (TR, meter box, LV / USS) have their own tab 'MO Items' (Beda 07-12 07:26)
  // order (Beda 07-12 07:41): TX production + its attendance, then USS and meter box production + their attendance
  // each attendance table beside its production table (Beda 07-12 07:43). The meter-box welding steps are not here
  // (Beda 07-12 14:41): they stay recorded in the Log and show as their own groups on Machine Logs only.
  // the product lines of the Dashboard, and the order field of the units finished in the shift picked
  const LN3: [string, string[]][] = [['Transformers', ['TX']], ['LV panels', [...LV_PANELS]], ['Meter boxes', ['MB']]];
  const mkF: keyof Order = SHF === 'Day' ? 'finishedDayShift' : (SHF === 'Night' ? 'finishedNightShift' : 'finishedOnDay');
  const heatLog: Grid = []; // heat()'s all-MOs cells, for the consistency check
  const deptCells: DeptCell[] = []; // the department tables' cells by name (the production report's, #802)
  const { deptSection, lineDeptSection, partSection, planLines, planShares, planDone, planHeat, planDelayed, planFixed } = dashboardReport({ ...logView, ...day, HEAD6, LN3, MB_CUT_PARTS, get MSCOPE() { return MSCOPE; }, SHF, SHORT, SHT, TF, calcByKey, cell, co, combos, cp, detLink, fgBom, hasLS, heatLog, inScope, isOk, lineShift, noOrderUnits, minifs, mkF, moHead, mtr, noOrd, openOf, orders, partsProgress, pcsLink, piecesOn, qSh, routing, so, srcDelivery, srcDept, srcDeptKey, tgtOrBlank, workedToday, deptCells });
  const drB = stack([side(deptSection(), attSection('ATTENDANCE  ·  TR', 'TR')), E,
    side(lineDeptSection('LV PANELS  ·  DEPARTMENTS', [...LV_PANELS], LVP, STAGES4, 'USS').concat(E,
      lineDeptSection('METER BOXES  ·  DEPARTMENTS', ['MB'], MBP, ['Cutting', 'Pressing'].concat(STAGES4.slice(1)), 'MB')), attSection('ATTENDANCE  ·  LV / MB', 'LV'))]);
  const moB = stack([partSection('TRANSFORMERS  (TR)' + SHT, ['TX'], TXORD, STAGES, { 'Core': 'Core Frame' }), E,
    partSection('METER BOXES  (SMB / DMB)' + SHT, ['MB'], MBP, STAGES4), E,
    partSection('LV PANELS  (USS / PSS)' + SHT, [...LV_PANELS], LVP, STAGES4)]);
  const body = drB.body;
  const { mcMach, mcTop, mc, machineCells } = machineLogsReport({ ...logView, ...day, PCS_ONLY, SHF, SHT, isOk, partsLabel, pieceWork, routing });

  // The lines the Delayed MOs list covers: the blocks of the old management report (Tank, USS / PSS, Meter Box; Feeder
  // Pillar dropped, Beda 06-12 13:33). SOI_NAME: the product names of the weekly plan vs supplied table.
  const DELAY_LINES = ['TX', ...LV_PANELS, 'MB'], SOI_NAME: Record<string, string> = { Core: 'Core Frame', 'Arrester Bracket': 'Arrester' };
  const { delayedTab } = delayedReport({ ...day, DELAY_LINES, SHOW_REVIEW, detLink, fgBom, isOk, log, logX, notPlacedWhy, openOf, orders, placedRow });
  const { mtrTab, mtrWeek } = mtrReport({ ...day, I, MTR_NAME, MTR_REV_MAX, REV_FROM, SHOW_REVIEW, SOI_NAME, WCOMP, bomName, findMO, inp, mtr, mtrItems, mtrOver, mtrRev, orders, soiBoms, wkCur, wkCurStart });

  // ---------- Dashboard (visual, Beda 05-12 17:06 + 17:08): cards, by-department, charts, component heatmaps ----------
  // Fixed layout (rows / columns below match vdash/build_dash.py, which draws the formats and the charts).
  // dash.blocks = [row, col, values] written as they are.
  // The numbers are gathered first (raw, plain JSON: the month view adds days up, ENG.monthDash), then laid out by dashLayoutReport.
  function noOrd(ls: Cell[]) { return so('plannedQty', ls) === 0; }
  const raw = { v: VER, shf: SHF, rd: rdNum ? RD : null, wk: wkCur, lines: [] } as Partial<DashRaw> as DashRaw;
  raw.lines = planLines();
  // 2. the report day: what was recorded in the Log, the MTR sheet and Attendance
  const pcs: Record<string, number> = {}, pcsSh: Record<string, [number, number]> = {}, att: Record<string, [number, number]> = { TR: [0, 0], LV: [0, 0] }, deptArea: Record<string, string> = {};
  // Record the links while counting. A single row may contribute to more than one stage.
  const pieceRows: PieceSource[] = [];
  let logToday = 0, logIssues = 0, wSteps = 0, mtrQ = 0, mtrN = 0;
  ['Cutting', 'Bending', 'Welding', 'Painting'].forEach(function (s) { pcs[s] = 0; pcsSh[s] = [0, 0]; });
  log.forEach(function (r, i) {
    if (!rdNum || !eq(r.date, RD) || !isOk(i) || !isNum(r.qty)) return;
    const st = str(r.stage), weld = !!isWStep(st) || eq(st, 'Welding'), s = weld ? 'Welding' : st, q = paperPieces(N(r.qty), logX[i].partNos);
    if (!pcs.hasOwnProperty(s)) return;
    const tx = logIJ[i][1] === 'TX'; if (tx && s === 'Bending') return; // TX bending = cutting (D148): its pieces come from the cutting rows
    const early = weld && !!logX[i].step; // meter-box weld steps that do not close its welding (Routing, ADR 0116, 0128): not finished welds (tile and chart alike)
    (tx && s === 'Cutting' ? ['Cutting', 'Bending'] : [s]).forEach(function (s2) {
      if (!early) pcsSh[s2][eq(r.shift, 'Night') ? 1 : 0] += q; // both shifts, for the Day vs Night chart
      if (SHF && !eq(r.shift, SHF)) return;
      if (early) wSteps += q;
      else {
        pcs[s2] += q;
        pieceRows.push({ stage: s2, index: i, pieces: q });
      }
    });
  });
  log.forEach(function (r, i) {
    if (!rdNum || !eq(r.date, RD) || (SHF && !eq(r.shift, SHF))) return;
    if (isOk(i)) logToday++; if (logIJ[i][0].charAt(0) === '⚠') logIssues++;
  });
  I.mtr.forEach(function (m) { const q7 = m.qty; if (rdNum && eq(m.date, RD) && isNum(q7)) { mtrQ += q7; mtrN++; } });
  settings.depts.forEach(function (d) { deptArea[lc(d.dept)] = d.area; });
  I.att.forEach(function (r) {
    if (!rdNum || !eq(r.date, RD) || (SHF && !eq(r.shift, SHF))) return;
    const a = att[deptArea[lc(str(r.dept))]]; if (!a) return; a[0] += N(r.present); a[1] += N(r.absent);
  });
  raw.mach = Object.keys(mcMach); raw.logN = logToday; raw.logIss = logIssues; raw.pcs = pcs; raw.pcsSh = pcsSh; raw.wSteps = wSteps;
  raw.mtrQ = mtrQ; raw.mtrN = mtrN; raw.att = att as DashRaw['att'];
  // 3. units finished in the period vs the line's own target, ALL MOs (the factory's output does not depend on the plan
  // month of the MO): complete units whose last component was finished that day (D106). The 'made per department' table
  // is off the Dashboard (Beda 07-12 12:42).
  raw.tgt = raw.lines.map(function (L) { return L.none ? '' : L.tg; });
  // the plan blocks of a scope (every MO, or a plan month's), by name for the screens and laid out for the Excel file
  function dashScope(lines: LineFigures[]): { named: DashScope; dDone: Grid; fixed: DashBlock[] } {
    const stages = planShares(), heat = planHeat(), delayed = planDelayed();
    const byLine = <T>(xs: T[]) => Object.fromEntries(LN3.map(function (x, i) { return [dashLineOf(x[1]), xs[i]]; })) as Record<DashLine, T>;
    return { named: { lines: byLine(lines), stages: byLine(stages), heat, delayed }, dDone: planDone(stages), fixed: planFixed(heat, delayed) };
  }
  const dayScope = dashScope(raw.lines), monthScopes: Record<string, DashScope> = {};
  raw.dDone = dayScope.dDone;
  raw.fixed = dayScope.fixed;
  // the same plan blocks for the MOs of each plan month (o.planMonth: 'Dec-2026' / a date), for the Dashboard month view
  raw.byMon = {};
  const monKeys: Record<string, Record<string, 1>> = {};
  orders.forEach(function (o) { const mv = isNum(o.planMonth) ? o.planMonth : monthValue(o.planMonth); if (mv === null || !(o.plannedQty > 0)) return; const lb = monthLabel(mv); (monKeys[lb] = monKeys[lb] || {})[lc(o.key)] = 1; });
  Object.keys(monKeys).forEach(function (lb) {
    MSCOPE = { label: lb, keys: monKeys[lb] };
    try { const ml = planLines(), m = dashScope(ml); raw.byMon[lb] = { lines: ml, dDone: m.dDone, fixed: m.fixed }; monthScopes[lb] = m.named; } finally { MSCOPE = null; }
  });
  const dash = dashLayoutReport(raw, null);
  fillPlanRows({ calcByKey, orders, planOut });
  const piecesOut = piecesTab();
  const { view: gapsOut, named: paperGaps } = gapsTab();
  const { consistencyChecks } = checksReport({ LN3, calc, calcByKey, gapsOut, heatLog, lineShift, log, logIJ, orders, partsProgress, planOut, raw, rollGrp, txTwins });
  const dlOut = delayedTab();
  const today: DashToday = { machines: raw.mach.length, entries: raw.logN, issues: raw.logIss, pcs: raw.pcs, pcsByShift: raw.pcsSh, weldSteps: raw.wSteps,
    supplied: raw.mtrQ, mtrLines: raw.mtrN, att: raw.att, target: Object.fromEntries(LN3.map(function (x, i) { return [dashLineOf(x[1]), raw.tgt[i]]; })) as Record<DashLine, number | ''> };
  const check = consistencyChecks(dlOut);
  const mtrOut = mtrTab();
  // the production report's figures by name (#802): the department cells, the machine rows, the records behind both, the week vs the MTR
  const production: ProductionReportFigures = {
    depts: deptCells,
    machines: machineCells.map(function (m) { return m.cell; }),
    records: srcDeptRecords().concat(machineCells.flatMap(function ({ cell: c, rows }) {
      // every part of the row's key, so two rows never share a title (the Sources page and the Excel links pick rows by it)
      const title = [c.stage, c.machine, c.line, c.fgBom, c.mo, c.part, c.parts !== 'whole' ? c.parts : ''].filter(Boolean).join('  ·  ');
      return rows.map(function (i) { return srcRecordOf(i, 'machine', c.key, title); });
    })),
    mtrWeek: mtrWeek(),
  };
  const result = trackingResultOf({ attendance, check, paperGaps, dashboard: { day: dayScope.named, months: monthScopes, today }, inp, logIJ, logPlaced, orders, planOut, production, routing, txStatus });
  const out = {
    gaps: gapsOut, pcs: piecesOut, det: detOut, planLinks: planLinks,
    check: check,
    logIJ: logIJ,
    plans: planOut, result,
    dr: { top: drTop, summary: summary.map(function (r) { return r.slice(0, 7); }), body: body, seps: drB.seps, mo: moB }, // Beda 05-12 11:24: summary shows only up to Achievement
    mc: { top: mcTop, rows: mc.map(function (r) { return padRow(r, 11); }) },
    // this run's plan sizes (totRow, lastData), a copy: the next run sets the shared layout's again
    dash: dash, mtr: mtrOut, PLAN: { TX: { ...PLAN.TX }, MB: { ...PLAN.MB }, LV: { ...PLAN.LV } }, src: srcView(),
    dl: dlOut
  };
  // Runs are cached across Next.js route bundles. A module-local WeakMap would lose the links
  // when another route reads the same run. Keep them on the run, out of JSON and the workbook.
  const mtrDetails: MtrDetails = {
    alloc: calc.filter(function (c) { return c.mtrKey !== ''; }).map(function (c) { return { mo: c.order.mo, soi: str(c.order.soi), component: str(c.part), bom: c.order.bom, need: c.qty, supplied: N(c.mtrToDay) }; }),
    counted: { ...mtrTo }, over: { ...mtrOverTo }, unmapped: { ...mtrUnmapped }, accessory: { ...mtrAccessory }, paired: mtrPaired, review: mtrRev.slice(),
  };
  // each Log row as the engine read it (#974, the paper facts): its stage (a meter box's Pressing = Bending) and its pieces
  const logRows: LogRowRead[] = log.map(function (r, i) { return { stage: str(logX[i].stage), pieces: isNum(r.qty) ? paperPieces(N(r.qty), logX[i].partNos) : 0 }; });
  const closed = closedListOf({ ...day, SHF, rollGrp, placedRow, routing, fgBom, log, logX, pmap, planOut, partStages, legName, nkClosed }, result.plans.TX);
  const details: RunDetails = { figures: calc.map((c) => traceFigureOf(c, rdNum ? c.placedDay : c.placedAll)), parts: orderParts(), pieceRows, mtr: mtrDetails, logRows, weekComps, closed, cutPrograms: cutPrograms(placedRow) };
  Object.defineProperty(out, DETAILS, { value: details });
  return out;
}
/** One MO x component x stage for Trace: where its plan cell is, the opening typed (or the count, and its day), the units the papers placed on it
 *  give (through the report day; every day when there is none) and the units done to date. */
function traceFigureOf(c: OrderStage, papers: number) {
  const o = c.order;
  return { tab: o.tab, rowIdx: o.rowIdx, key: o.key, mo: o.mo, soi: o.soi, planCol: c.planCol, stage: c.stage, part: c.part, qty: c.qty, opening: c.opening, countedTo: c.countedTo ?? null, papers, done: c.pcsToDate };
}
export type TraceFigure = ReturnType<typeof traceFigureOf>;

interface PieceSource { stage: string; index: number; pieces: number }
const DETAILS = Symbol.for("atc.tracking.runDetails");
/** The MTR supply as the run filled it (brief phase 6): each TX Delivery row's supply (`mtrToDay`), the counted supply
 *  per SOI | component | BoM ('' = the project's pool: no model match), what no MO of the plan needs, the MTR items no
 *  library item maps (counted nowhere) and the lines matched by a fallback (RULE 3 review). Through the report day. */
export interface MtrDetails {
  alloc: { mo: string; soi: string; component: string; bom: string; need: number; supplied: number }[];
  counted: Record<string, number>; over: Record<string, number>; unmapped: Record<string, number>; review: MtrReview[];
  /** The items marked Accessory (no plan component), and the pairs' pieces beyond the units they make (ADR 0108). */
  accessory: Record<string, number>; paired: number;
}
/** A Log row as the run read it (#974): the stage it counts at and its pieces (qty x the Parts # it names). */
export interface LogRowRead { stage: string; pieces: number }
interface RunDetails { figures: TraceFigure[]; parts: OrderParts[]; pieceRows: PieceSource[]; mtr: MtrDetails; logRows: LogRowRead[]; weekComps: WeekCompDue[]; closed: ClosedNoPaper[]; cutPrograms: CutPrograms[] }
function detailsOf(out: object) {
  return (out as { [DETAILS]?: RunDetails })[DETAILS];
}
/** A run and what is kept beside it (out of JSON), as one plain value a worker thread can post. */
export interface PackedRun { out: ReturnType<typeof computeAll>; details: RunDetails | undefined }
export const packRun = (out: ReturnType<typeof computeAll>): PackedRun => ({ out, details: detailsOf(out) });
/** The run a worker thread posted, with what is kept beside it back in its place. */
export function unpackRun({ out, details }: PackedRun): ReturnType<typeof computeAll> {
  if (details) Object.defineProperty(out, DETAILS, { value: details });
  return out;
}

/** Source positions in the same order as logChecks. */
export function dashboardPieceRows(out: object): readonly PieceSource[] {
  return detailsOf(out)?.pieceRows ?? [];
}

/** Each Log row as the run read it (the facts' paper rows, #974), in the Log's order. */
function logRowsOf(out: object): readonly LogRowRead[] {
  return detailsOf(out)?.logRows ?? [];
}

/** Every MO's components, stages and parts to date for the Parts window. */
function orderPartsOf(out: object): readonly OrderParts[] {
  return detailsOf(out)?.parts ?? [];
}

/** What a later stage or the MTR closed with its own papers short (the closed list, report/closedNoPaper.ts). */
function closedNoPaperOf(out: object): readonly ClosedNoPaper[] {
  return detailsOf(out)?.closed ?? [];
}

/** The run's MTR supply (brief phase 6); null for an object that is not a run. */
function mtrDetailsOf(out: object): MtrDetails | null {
  return detailsOf(out)?.mtr ?? null;
}

/** The panel projects counted by their cutting programs (ADR 0150). */
function cutProgramsOf(out: object): readonly CutPrograms[] {
  return detailsOf(out)?.cutPrograms ?? [];
}

/** Each TX order's components as the weekly sheet in force dates them (#1083). */
function weekCompsOf(out: object): readonly WeekCompDue[] {
  return detailsOf(out)?.weekComps ?? [];
}

/** One MO x component x stage for Trace. Unrelated objects have no figures. */
function traceFiguresOf(out: object): readonly TraceFigure[] {
  return detailsOf(out)?.figures ?? [];
}

function logDays(inp: { log?: Grid }, today?: number, max?: number) {
  const seen: Record<number, 1> = {};
  (inp.log || []).forEach(function (r) { const d = r[LOG_COLS.date]; if (typeof d === 'number' && d > 0 && (!today || d <= today)) seen[Math.floor(d)] = 1; });
  return Object.keys(seen).map(Number).sort(function (a, b) { return b - a; }).slice(0, max || 1e9);
}

export { closedNoPaperOf, computeAll, cutProgramsOf, logDays, logRowsOf, mtrDetailsOf, orderPartsOf, traceFiguresOf, weekCompsOf, VER };
