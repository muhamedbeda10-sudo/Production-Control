// The tracking engine: every production-tracking number of the app, computed from the inputs (plans, records, attendance,
// MTR supply, weekly plans, settings) for one report day and shift. Typed app code (H5); it gives exactly the figures of
// the sheet engine it replaced (the number lock, lib/tracking/numberLock.test.ts).
import { N, num0, blank, col, eq, isNum, lc, padRow, stableSort, str, trimS, floor, ceil, fmtInt, type Cell, type Grid, type Row } from "./values";
import { DWD, eomonth, fmtDM, fmtDMY, isOff, pad2, monthLabel, monthValue, monthsSort, serialOf, workdayIntl, ymd } from "./dates";
import { LINES, LINE_ORDER, LVP, MBP, MB_PRESS, PLAN, SHOT, STAGES, STAGES4, STAGE_ORDER, TRACK_START, TXP, isWStep, noStage, type Line } from "./layout";
import { ATT_HEADS, LOG_COLS, attendanceRecords, listsRows, productionRecords, stageRows, type ProductionRecord, fgTransfers, moFollowUps, mtrLines, partsMapLines, weeklyPlanLines, zeroPapers, type WeeklyPlanLine } from "./inputs/tables";
import type { BendFloor, Bucket, BucketState, OrderStage, DoneField, Effect, LogExtra, Order, PartsMap, Placed, TrackInputs } from "./types";

const DET_GID = 900118; // the Details tab's sheet id (format-scripts/details_setup.py): every MO, its numbers and its Log rows (D160)
// A link lands on its whole block, highlighted, at the TOP of the screen (Beda 09-12 08:33 + 08:38, D203): it selects the
// block's rows, columns B:L (tested in Sheets on a computer: the selected range scrolls to the top and is tinted). The Excel
// file gets the same range (rsFormula_ / the plan tabs' link text).
function linkAt(gid: number, r0: number, r1?: number) { return '#gid=' + gid + '&range=B' + r0 + ':L' + Math.max(r0, r1 || r0); }
function blockEnd(rows: Grid, r: number, stops: string[]) { // the last sheet row of the block starting on row r (rows start on sheet row 4): up to the next row tagged with one of stops
  let i = r - 4 + 1; while (i < rows.length && stops.indexOf(String(rows[i][0])) < 0) i++;
  while (i - 1 > r - 4 && (rows[i - 1][0] === 'E' || rows[i - 1][0] === '')) i--; // not the blank row between blocks
  return i - 1 + 4;
}
const SRC_GID = 900119; // the Sources tab's sheet id (format-scripts/sources_setup.py): the records behind each report number (D202)
const PCS_GID = 900117; // the Pieces tab's sheet id (format-scripts/pieces_setup.py); Report.gs reads it for the Excel link formula
// The rules' version: stamped on every stored day (raw.v). A stored day of another version is computed again before a
// month adds it up (Report.gs rsMonths_). Raise it whenever a rule changes what a day's numbers mean.
const VER = '2026-12-10 B17';
// ---------- small helpers (Sheets semantics) ----------
function sumIf(map: Record<string, number>, key: unknown): number { const v = map[lc(key)]; return v || 0; }
function addTo(map: Record<string, number>, key: unknown, q: unknown): void { if (!isNum(q)) return; const k = lc(key); map[k] = (map[k] || 0) + q; }
function weekNo(b: Cell): number { if (blank(b)) return 99; const v = Number(str(b).replace(/WEEK /g, '')); return str(b).replace(/WEEK /g, '').trim() !== '' && isFinite(v) ? v : 99; }

// ---------- main ----------
type LogRow = ProductionRecord;
/** Sums per key (lower case) of one cut of the timeline. */
type Sums = Record<string, number>;
/** The cuts: a = all, b = before the report day, m = before its month, o = on it, d = on its day shift. */
type CutKey = 'a' | 'b' | 'm' | 'o' | 'd';
type Cuts = Record<CutKey, Sums>;
type SomeCuts = { [K in CutKey]?: Sums };
/** A paper BoM correction (Lists AJ:AM): the MOs (lower case) that take the rest, and why. */
interface Route { mo: Record<string, number>; why: string }
/** An MTR line whose model does not match its SOI cleanly (MTR tab review block). */
interface MtrReview { d: number; soi: string; msn: string; part: string; q: Cell; mtr: string; flag: string; bom: string; boms: string[] }
type MtrField = 'mtrPreTracking' | 'mtrBeforeMonth' | 'mtrBeforeDay' | 'mtrToDay';
/** Whole-unit fields of a Calc row (sets of a 'pieces done' field; '' = no pieces per unit). */
type SetField = 'setsOpening' | 'setsDayStart' | 'setsDayShift' | 'setsDayEnd' | 'setsDayStartUnits' | 'setsDayShiftUnits' | 'setsDayEndUnits' | 'setsDayShiftRec' | 'setsDayEndRec' | 'setsMonthStart' | 'setsDayEndPreMtr' | 'setsMtrOnlyOpening' | 'setsMtrOnlyDayEnd' | 'setsSupplied' | 'setsSuppliedBefore';
/** One plan tab's done cells as the plan shows them, the TX status column, and the MB / LV total row. */
export interface PlanOut { grid: Grid; status: Cell[][]; tot: number[] | null; sum: Grid; sumTot?: Cell[]; sub?: { start: number; rows: Grid }; dk?: Grid }
type Trio = [number, number, number];
/** The Calc row / order fields that hold a number. */
type CalcNum = { [K in keyof OrderStage]-?: OrderStage[K] extends number ? K : never }[keyof OrderStage];
/** Loose pieces of the part-level buckets on one MO + stage + component (Pieces tab, Details). */
interface PcsGot { c: OrderStage; map: PartsMap; conv?: number; loose: Record<string, number>; bks: string[] }
/** The plan tabs' links to Details: per done cell and per MO cell. */
export interface PlanLinks { grid: string[][]; mo: string[][] }
/** The Dashboard month view: only the MOs planned in that month count. */
interface MonthScope { keys: Record<string, 1>; label: string }
/** Rows of a report block (first cell = row tag); seps: the columns a block draws a line after. */
type Rows = Grid & { seps?: number[] };
/** One product line's figures on the Dashboard (the plan as it stands, made on the report day). */
export interface LineFigures {
  none: boolean; req: number; dn: number; st: number; op: number; sup: number; supA: number; ach?: number; left: number; // ach: missing on days stored before D115
  mk: number; mkD: number; mkN: number; tg: number | ''; nMO: number; open: number; del: number; done: number; prog: number;
}
/** A block the Dashboard writes as it is: [row, column, values]. */
export type DashBlock = [number, number, Grid];
/** The plan figures of the Dashboard: for every MO, or for the MOs of one plan month. */
export interface PlanView { lines: LineFigures[]; dDone: Grid; fixed: DashBlock[] }
/** The Dashboard's numbers (plain JSON: the month view adds days up), laid out by buildDash. */
export interface DashRaw extends PlanView {
  v: string; shf: string; rd: number | null; wk: number | null; mach: string[]; logN: number; logIss: number;
  pcs: Record<string, number>; pcsSh: Record<string, [number, number]>; wSteps: number; mtrQ: number; mtrN: number;
  att: { TR: [number, number]; LV: [number, number] }; tgt: (number | '')[]; byMon: Record<string, PlanView>;
}
interface AttSlot { p: number; cp: number; real: number; from: string }
/** Paper gaps of the report day: what the Dashboard line and the gaps popup read. */
export interface GapsRaw {
  expected: number; toClose: number; noPaper: { dept: string; line: string; shift: string }[];
  attNoProd: { dept: string; shift: string; present: number; noPaper?: boolean }[]; prodNoAtt: { dept: string; shift: string; from: string }[];
  sup: number; supOpen: number; below: number[]; rules: Record<string, number[]>; opUnits0: number; opMOs0: number; opUnits: number; opMOs: number;
}
/** The Pieces tab: MOs with pieces that do not make a whole unit yet, and where each block starts (links). */
export interface PiecesView { top: string; rows: Grid; raw: { mos: number; loose: number; left: number }; at: Record<string, number> }
/** A month on the Dashboard: its name, the days worked, the calendar month of its days when that differs (a plan month). */
export interface DashMonth { label: string; n: number; of?: string; from?: number | null; to?: number | null }
/** The Dashboard of a day or a month: its title, the blocks to write and the numbers behind them. */
export interface Dash { top: string; blocks: DashBlock[]; raw: DashRaw }
/** One recorded day's Dashboard numbers (the month view and the day chain read them). */
export interface DayRaw { rd: number; raw: DashRaw }
/** Machine Logs: one machine x line x FG x MO x part # group of the report day, pieces per shift. */
interface McRow { line: Cell; fg: string; ref: string; part: Cell; pl: string; q: number[]; note: string[] }
/** Weekly plan vs supplied: one project + component + BoM of the weekly sheet in force, and what the MTR filled. */
interface WeekSlot { soi: string; g: string; mo: string[]; bom: string[]; q: number; later: number; got: number; days: number[]; bal: string[] }
/** The same per MO (one row of the table), products as columns. */
interface WeekMORow { soi: string; mo: string[]; bom: string; c: Record<string, { q: number; got: number }>; q: number; got: number; days: number[]; bal: string[]; extra?: boolean }
/** One component of an MO in the weekly sheet in force: its last oven day, whether it carries a balance, its days. */
interface WeekComp { due: number | null; bal: boolean; balDue: number | null; days: [number, number][] }
interface WeekMO { comp: Record<string, WeekComp>; lastDay: number | null; mo: Cell; soi: Cell; bom: Cell; lastQty: number }
/** An MO of the weekly sheet in force that the monthly plan lacks. */
interface WeekMissing { mo: Cell; soi: Cell; bom: Cell; last: number | null; lastQty: Cell }
/** Per FG + component: what was cut (c, cb) and what the bending papers show (b, bb), for Paper gaps. */
interface CutBent { c: [number, number][]; b: [number, number][]; cb: Bucket[]; bb: Bucket[] }
/** One part-level bucket worked on the report day: its pieces, whole units and loose pieces. */
interface PartsProgress {
  bk: string; line: Cell; fg: Cell; key: string; model: string; ref: string; part: Cell; stage: Cell; nos: number[]; q: number[];
  sets: number; missing: number[]; of: number; units: number; leftPcs: number; left: { q: number; nm: string }[];
}
function computeAll(inp: TrackInputs) {
  const RD = inp.rd as number, rdNum = isNum(RD); // RD is '' when there is no report day: every use below is guarded by rdNum
  const MS = rdNum ? serialOf(ymd(RD)[0], ymd(RD)[1], 1) : null; // first day of the report month (Sheet 2 month-wise)
  const lists = listsRows(inp.lists); // the Lists tab's rows (settings), header left out
  // the input tables as typed records (inputs/tables.ts: the one place that knows the columns)
  const I = { mtr: mtrLines(inp.mtr), att: attendanceRecords(inp.att), zero: zeroPapers(inp.zero), weekly: weeklyPlanLines(inp.weekly), pmap: partsMapLines(inp.pmap) };
  function listCol(c: 'txPart' | 'lvPart') { const out: Cell[] = []; lists.forEach(function (l) { if (!blank(l[c])) out.push(l[c]); }); return out; }
  // Lists: J set line, K set part, L per unit; R line, S target; N week, P end; W2 weekend; Z:AA MTR map; G TX parts; H LV/MB parts
  const perUnit: Record<string, Cell> = {};
  for (const l of lists) {
    const J = l.unitLine, K = l.unitPart, L = l.perUnit;
    if (blank(J) && blank(K)) continue;
    const key = lc(str(J) + '|' + str(K));
    if (!(key in perUnit)) perUnit[key] = L;
  }
    function target(line: Cell) { const r = lists.find(function (l) { return eq(l.targetLine, line); }); return r ? r.target : null; } // null = not found, '' = blank
  const weekend = lists.length ? lists[0].weekend : '';
  const mtrMap: Record<string, Cell> = {}; lists.forEach(function (l) { const z = l.mtrCode; if (!blank(z) && !(lc(z) in mtrMap)) mtrMap[lc(z)] = l.mtrPart; });
  const txParts: Record<string, 1> = {}, lvParts: Record<string, 1> = {}; listCol('txPart').forEach(function (p) { txParts[lc(p)] = 1; }); listCol('lvPart').forEach(function (p) { lvParts[lc(p)] = 1; });

  // ---------- plan rows -> orders ----------
  const orders: Order[] = [], orderByKey: Record<string, Order> = {}, newKeys: Record<Line, [number, Cell][]> = { TX: [], MB: [], LV: [] }, fgTab: Record<Line, Record<string, Cell>> = { TX: {}, MB: {}, LV: {} };
  const stageIn = stageRows(inp.calc), usedKeys: Record<string, 1> = {}; stageIn.forEach(function (c) { usedKeys[lc(c.moKey)] = 1; });
  LINES.forEach(function (tab) {
    const P = PLAN[tab], rows = inp.plans[tab]; let last = rows.length;
    let r: number;
    for (r = 3; r < rows.length; r++) if (tab !== 'TX' && str(col(rows[r], 0)) === 'TOT') { last = r; break; }
    P.totRow = last < rows.length ? last : -1; P.lastData = last;
    for (r = 3; r < last; r++) {
      const row = rows[r]; let k = col(row, P.key); const fg = col(row, P.fg);
      if (blank(k) && blank(fg)) continue;
      if (blank(k)) { // new order typed into the plan: give it a key; Calc rows are generated below
        let n = 1; while (usedKeys[lc(tab + '-N' + n)]) n++;
        k = tab + '-N' + n; usedKeys[lc(k)] = 1; newKeys[tab].push([r, k]);
      }
      const o = { key: k as string | number, tab: tab, rowIdx: r, row: row, fg: fg, qtyRaw: col(row, P.qty) } as Order;
      o.line = tab === 'LV' ? col(row, P.line as number) : tab;
      o.seq = tab === 'TX' ? (r + 1) + P.orderAdd : weekNo(col(row, P.week as number)) * 1000 + (r + 1) + P.orderAdd;
      orders.push(o); orderByKey[lc(k)] = o;
      if (!blank(fg)) fgTab[tab][lc(fg)] = o.line;
    }
  });

  // ---------- Calc rows (static map + generated rows for new orders) ----------
  let calc: OrderStage[] = [];
  stageIn.forEach(function (c) { calc.push({ moKey: c.moKey, planTab: c.tab, planCol: c.planCol, stage: c.stage, part: c.part, openingCell: c.opening } as OrderStage); });
  // template: plan column -> [stage, part] per tab, from existing map
  const tmpl: Record<Line, Record<number, [Cell, Cell]>> = { TX: {}, MB: {}, LV: {} };
  calc.forEach(function (c) { const o = orderByKey[lc(c.moKey)]; if (o && isNum(c.planCol)) tmpl[o.tab][c.planCol] = [c.stage, c.part]; });
  LINES.forEach(function (tab) {
    newKeys[tab].forEach(function (nk) {
      const o = orderByKey[lc(nk[1])], cols = Object.keys(tmpl[tab]).map(Number).sort(function (a, b) { return a - b; });
      cols.forEach(function (pc) {
        const v = col(o.row, pc); if (v === '-' || v === 'OSP') return;
        calc.push({ moKey: nk[1], planTab: tab, planCol: pc, stage: tmpl[tab][pc][0], part: tmpl[tab][pc][1], openingCell: '' } as OrderStage);
      });
    });
  });
  // rows of deleted plan rows drop out; so does a component the plan marks as not needed ('-' / 'OSP' typed in its cell,
  // also when typed after the MO got its Calc rows): it never counts in Done, Achievement or the stage sets
  const naCells: [Order, number][] = []; // [order, plan column] of the cells a part never passes (NO_STAGE): written as '-'
  calc = calc.filter(function (c) {
    const o = orderByKey[lc(c.moKey)]; if (!o) return false;
    if (noStage(o.tab, c.part, c.stage)) { if (isNum(c.planCol)) naCells.push([o, c.planCol]); return false; }
    const v = isNum(c.planCol) ? col(o.row, c.planCol) : ''; return v !== '-' && v !== 'OSP';
  });
  calc.forEach(function (c) {
    const o = orderByKey[lc(c.moKey)];
    c.order = o; c.line = o.line; c.fg = o.fg; c.qty = N(o.qtyRaw); c.seq = o.seq;
    c.opening = c.openingTyped = N(c.openingCell); c.needed = Math.max(c.qty - c.opening, 0); // Ht: the opening as typed (Hn of a TX Bending / Cutting pair becomes the larger of the two)
    c.groupKey = str(c.fg) + '|' + str(c.stage) + '|' + str(c.part);
    c.perUnit = perUnit.hasOwnProperty(lc(str(c.line) + '|' + str(c.part))) ? perUnit[lc(str(c.line) + '|' + str(c.part))] : '';
  });
  function txTwins(f: (bend: OrderStage, cut: OrderStage) => void) { // TX Cutting / Bending rows of the same MO + component (bending = cutting, D105 + D148)
    const cut: Record<string, OrderStage> = {}; calc.forEach(function (c) { if (c.order.tab === 'TX' && eq(c.stage, 'Cutting')) cut[lc(c.moKey) + '|' + lc(str(c.part))] = c; });
    calc.forEach(function (c) { const k = cut[lc(c.moKey) + '|' + lc(str(c.part))]; if (k && c.order.tab === 'TX' && eq(c.stage, 'Bending')) f(c, k); });
  }
  txTwins(function (b, c) { const h = Math.max(b.opening, c.opening); [b, c].forEach(function (x) { if (x.opening < h) { x.opening = h; x.needed = Math.max(x.qty - h, 0); } }); }); // opening balance: Bending = Cutting, the larger of the two typed (D105, D148)

  // ---------- Lists E: FG list ----------
  const fgSeen: Record<string, 1> = {}; let fgList: Cell[] = [];
  (['MB', 'LV', 'TX'] as const).forEach(function (tab) {
    const P = PLAN[tab], rows = inp.plans[tab];
    for (let r = 3; r < (P.lastData as number); r++) { const v = col(rows[r], P.fg); if (blank(v)) continue; const k = isNum(v) ? 'n' + v : 's' + str(v); if (!fgSeen[k]) { fgSeen[k] = 1; fgList.push(v); } }
  });
  fgList = stableSort(fgList.map(function (v) { return [v]; }), [[0, true]]).map(function (r) { return r[0]; });
  const fgInList: Record<string, 1> = {}; fgList.forEach(function (v) { fgInList[lc(str(v))] = 1; });

  // ---------- Log: MO / BOM / Parts # (Beda 05-12 15:01-15:02) ----------
  // Log row as the engine sees it: 0 Date, 1 Shift, 2 Stage, 3 Machine, 4 FG, 5 Part, 6 Qty, 7 Note, 8 Parts #, 9 MO, 10 BOM.
  // - MO given: the qty goes to that MO first (FG may be left blank). BOM given on a TX FG with several BoMs in the
  //   plan: to the MOs of that BoM first. Otherwise spread over the open MOs of the FG, oldest first.
  // - Parts # given: the row is only some parts of the component (Form TX legend numbers). The component counts as
  //   made only when every part the Parts Map lists for that model + component is done: whole units =
  //   min over those parts of (qty / pcs per unit), per MO / BoM / FG target, cumulative by date and shift.
  //   Plans, MO Status and the dashboard use those whole units; Machine Logs and the Daily Report show the parts.
  function normMO(x: unknown) { return lc(str(x).replace(/[\s\u00a0]/g, '')); }
  const moIdx: Record<string, Order | null> = {}, fgBoms: Record<string, Record<string, string>> = {}, bomFgs: Record<string, Record<string, Cell>> = {};
  orders.forEach(function (o) {
    const P = PLAN[o.tab], m = normMO(col(o.row, P.mo));
    o.bom = o.tab === 'TX' ? trimS(col(o.row, P.bom as number)) : '';
    if (o.bom) { (fgBoms[lc(str(o.fg))] = fgBoms[lc(str(o.fg))] || {})[lc(o.bom)] = o.bom; (bomFgs[lc(o.bom)] = bomFgs[lc(o.bom)] || {})[lc(str(o.fg))] = o.fg; }
    if (!m) return;
    [m, '#' + m.replace(/^.*mo\//, '')].forEach(function (k) { moIdx[k] = moIdx.hasOwnProperty(k) && moIdx[k] !== o ? null : o; });
  });
  function findMO(v: unknown): Order | null | undefined { // undefined = not in plan, null = matches several plan rows
    const m = normMO(v), s = '#' + m.replace(/^.*mo\//, '');
    return moIdx.hasOwnProperty(m) ? moIdx[m] : moIdx[s];
  }
  function keysOf(o: object | null | undefined) { return o ? Object.keys(o) : []; }
  const pmap: Record<string, PartsMap> = {}, legName: Record<string, string> = {}, legKey: Record<string, boolean> = {}; // legKey: line|component|part # -> key part on any model of the line (D200)
  I.pmap.forEach(function (r) {
    const m = trimS(r.model), c = trimS(r.component), n = r.partNo, pcs = r.pcs; if (!m || !c || !isNum(n)) return;
    (pmap[lc(m + '|' + c)] = pmap[lc(m + '|' + c)] || {})[n as number] = { name: str(r.name), pcs: isNum(pcs) && pcs > 0 ? pcs : 1, bent: eq(r.bent, 'Yes'), key: eq(r.key, 'Yes') };
    legName[lc(c + '|' + n)] = str(r.name);
    const lk = lc(trimS(r.line) + '|' + c + '|' + n); legKey[lk] = !!legKey[lk] || eq(r.key, 'Yes');
  });
  function keyMark(map: PartsMap, n: number) { // Pieces + Details part lines: does this part make the unit? (Beda 09-12 07:42, D202; a map with no key part: every part counts, D098)
    const any = Object.keys(map).some(function (k) { return map[+k].key; });
    return (any ? map[n].key : true) ? '  ·  KEY' : '  ·  not key';
  }
  function partNos(v: Cell): number[] | null { // "1, 3-5" -> [1, 3, 4, 5]; null when not readable
    const s = str(v).replace(/\s/g, ''), out: number[] = []; let ok = true; if (!s) return [];
    s.split(/[,;\/+&]/).forEach(function (t) {
      if (!t) return; const m = /^(\d+)(?:-(\d+))?$/.exec(t); if (!m) { ok = false; return; }
      const a = +m[1], b = m[2] ? +m[2] : a; if (b < a || b - a > 40) { ok = false; return; }
      for (let k = a; k <= b; k++) if (out.indexOf(k) < 0) out.push(k);
    });
    return ok && out.length ? out.sort(function (a, b) { return a - b; }) : null;
  }
  function partsLabel(part: Cell, nos: number[]) { return nos.map(function (n) { const nm = legName[lc(str(part) + '|' + n)]; return nm ? n + ' ' + nm : String(n); }).join(' · '); }
  function isOk(i: number) { return logIJ[i][0].charAt(0) === '✓'; }
  // Meter-box parts cut as several pieces per box (Beda's 16637 / 16639 cutting sheets 05-12: Hinge Cover qty 3 x, Glass holder 2 x):
  // Log cutting qty is pieces, plans count boxes.
  const MB_CUT_PCS: Record<string, number> = { 'hng cov': 3, 'glass': 2 };
  const PCS_R0 = 4; let pcsMemo: PiecesView | null = null, pcsGotR: Record<string, PcsGot> | null = null; const nkMemo: Record<number, Sums> = {}, wholeU: Record<string, [number, number][]> = {}; // the Pieces tab (format-scripts/pieces_setup.py) and the first row of its view (RS_VIEWS_ 'PC')

  const log: LogRow[] = productionRecords(inp.log).map(function (x) { if (eq(x.stage, 'Pressing')) { x.stage = 'Bending'; x.press = true; } return x; }), logIJ: [string, Cell, ...string[]][] = [], logX: LogExtra[] = [];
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
  // part rows -> whole-unit increments, slot by slot (date, Day before Night)
  function slotOf(r: LogRow): number | null { const d = r.date; return isNum(d) ? d * 2 + (eq(r.shift, 'Night') ? 1 : 0) : null; }
  function cumThrough(b: Bucket, maxSlot: number) { // pieces per part # through maxSlot
    const o: Record<string, number> = {};
    b.rows.forEach(function (i) { const s = slotOf(log[i]), q = log[i].qty; if (s === null || s > maxSlot || !isNum(q)) return; (b.conv ? [1] : logX[i].partNos).forEach(function (n) { o[n] = (o[n] || 0) + q; }); });
    return o;
  }
  function cumWin(b: Bucket, lo: number, hi: number) { const a = cumThrough(b, hi), z = cumThrough(b, lo), o: Record<number, number> = {}; Object.keys(a).forEach(function (k) { const n = +k, d = a[n] - (z[n] || 0); if (d > 0) o[n] = d; }); return o; } // pieces in slots (lo, hi]
  function slotsOf(b: Bucket) { const sl: number[] = []; b.rows.forEach(function (i) { const s = slotOf(log[i]); if (s !== null && sl.indexOf(s) < 0) sl.push(s); }); return sl.sort(function (a, c) { return a - c; }); }
  function bucketState(b: Bucket, maxSlot: number): BucketState { // pieces per part # through maxSlot, whole units, parts still missing for the next unit
    const cum: Record<number, number> = {}, nums = numsOf(b).sort(function (a, c) { return a - c; }), all = cumThrough(b, maxSlot);
    Object.keys(all).forEach(function (k) { const n = +k; if (b.map[n]) cum[n] = all[n]; });
    let sets = nums.reduce(function (m, n) { return Math.min(m, floor((cum[n] || 0) / b.map[n].pcs)); }, Infinity);
    sets = nums.length ? sets : 0;
    return { sets: sets, nums: nums, missing: nums.filter(function (n) { return floor((cum[n] || 0) / b.map[n].pcs) <= sets; }) };
  }
  // Report-day output (Beda 06-12 04:04): a day counts the whole units made from ITS OWN parts (min over the component's
  // parts of that day's pieces / pcs per unit); the pieces left over are shown as pieces with their part names.
  // Plans keep counting complete sets cumulatively (eff above): the unit is done once all its parts exist.
  // The parts that make a whole unit (Beda 06-12 13:59, D098): the KEY parts of the Parts Map (col L = Yes) when the
  // (Beda 09-12 06:03 + 06:09, D200: TX Core part 3 'Pressing beam stiffeners' and Tank parts 6 + 7 'Frame angles' are NOT key
  // parts, col L = No on every model.)
  // model + component has any; secondary parts never hold a unit back (they still show as pieces). At Bending only the
  // bent ones count (Beda 05-12): key parts that are bent, else every bent part. A TX Bending bucket is the copy of its
  // Cutting bucket (D148) and counts as that one does.
  function numsOf(b: Bucket): number[] {
    const ns = Object.keys(b.map).map(Number), m = b.map;
    function only(f: 'key' | 'bent', l: number[]) { const x = l.filter(function (n) { return m[n][f]; }); return x.length ? x : null; }
    const key = only('key', ns) || ns;
    if (eq(b.stage, 'Bending') && !b.mirror) return only('bent', key) || only('bent', ns) || key;
    return key;
  }
  // Units FINISHED on the report day (Beda 07-12 06:33, D106): a unit counts in the shift its last needed part was done,
  // even when its other parts were done on earlier days (supersedes the day's-own-parts count of D091 for units).
  function doneIn(b: Bucket, shift: string) {
    if (!rdNum) return 0;
    const lo = shift === 'Night' ? RD * 2 : RD * 2 - 1, hi = shift === 'Day' ? RD * 2 : RD * 2 + 1;
    return Math.max(0, bucketState(b, hi).sets - bucketState(b, lo).sets);
  }
  // Pieces beside the units (Beda 08-12 16:54, D198): counted the way the units are. Only the parts that make a unit
  // (numsOf: key parts; a part # the model's map lacks still counts unless it is a secondary part on every other model of the line, D200) count, and the units finished up to the end of the shift use the oldest pieces first (cumulative
  // sets, D106); the pieces shown = per part, the shift's own pieces still loose at its end:
  // min(pieces recorded in the shift, pieces through the shift - whole units x pcs per unit). Supersedes D091 dayOwn.
  function dayLoose(b: Bucket, shift: string): [number, number][] {
    if (!rdNum) return [];
    const lo = shift === 'Night' ? RD * 2 : RD * 2 - 1, hi = shift === 'Day' ? RD * 2 : RD * 2 + 1;
    const nums = numsOf(b), win = cumWin(b, lo, hi), all = cumThrough(b, hi), sets = bucketState(b, hi).sets;
    return Object.keys(win).map(Number).sort(function (a, c) { return a - c; }).map(function (n): [number, number] {
      if (nums.indexOf(n) >= 0) return [n, Math.max(0, Math.min(win[n], (all[n] || 0) - sets * b.map[n].pcs))];
      return [n, b.map[n] || legKey[lc(b.line + '|' + b.part + '|' + n)] === false ? 0 : win[n]]; // a secondary part of the map: not a unit's part, not counted; a part # the model's map lacks: all its pieces, unless that part # is secondary on every model of the line (D200)
    }).filter(function (x) { return x[1] > 0; });
  }
  function unitSteps(b: Bucket, f: (slot: number, units: number) => void) { let prev = 0; slotsOf(b).forEach(function (s) { const st = bucketState(b, s); b.last = st; if (st.sets !== prev) f(s, st.sets - prev); prev = st.sets; }); } // the whole units a bucket completes, slot by slot
  pBucketList.forEach(function (bk) {
    const b = pBuckets[bk];
    unitSteps(b, function (s: number, q: number) {
      eff.push({ date: Math.floor(s / 2), shift: s % 2 ? 'Night' : 'Day', stage: b.stage, fg: b.fg, part: b.part, qty: q, line: b.line, pinMO: b.pinMO, pinBOM: b.pinBOM,
        mirrored: !!b.mirror, rows: b.rows.filter(function (i) { return slotOf(log[i]) === s; }) }); // syn: the Log rows are placed once, by the Cutting bucket
    });
  });
  let ppMemo: PartsProgress[] | null = null;
  function partsProgress(): PartsProgress[] { // one row per part-level bucket worked on the report date (same for the whole run)
    if (ppMemo) return ppMemo;
    const out: PartsProgress[] = ppMemo = [];
    if (!rdNum) return out;
    pBucketList.forEach(function (bk) {
      const b = pBuckets[bk], isD = function (i: number) { return log[i].date === RD; }, today = b.rows.filter(isD);
      if (!today.length) return;
      const q = [0, 0], nos: number[] = [];
      today.forEach(function (i) { q[eq(log[i].shift, 'Night') ? 1 : 0] += log[i].qty as number; logX[i].partNos.forEach(function (n) { if (nos.indexOf(n) < 0) nos.push(n); }); });
      nos.sort(function (a, c) { return a - c; });
      const st = bucketState(b, RD * 2 + 1);
      const own = { units: doneIn(b, SHF || ''), left: dayLoose(b, SHF || '') }; const lp = own.left.reduce(function (t, x) { return t + x[1]; }, 0);
      const raw = own.left.map(function (x) { return { q: x[1], nm: b.conv ? str(b.part) : 'Part ' + x[0] + (legName[lc(str(b.part) + '|' + x[0])] ? ' ' + legName[lc(str(b.part) + '|' + x[0])].replace(/\s*\([^)]*\)/g, '') : '') }; }); // short name: no '(HV / LV)' notes
      out.push({ bk: bk, line: b.line, fg: b.fg, key: b.pinMO, model: b.model, ref: b.pinMO ? 'MO ' + b.ref.replace(/^.*MO\//i, '') : b.model, part: b.part, stage: b.stage, nos: nos, q: q, sets: st.sets, missing: st.missing, of: st.nums.length, units: own.units, leftPcs: lp, left: raw });
    });
    return out;
  }
  // Report-day cell (Beda 06-12 04:04 + 04:15): '10 units + 16 pcs (8 × Part 1 Top plate, 8 × Part 3 Side plate)', or 'N pcs (...)'
  // when no whole unit was made from the day's own parts; no fractions. lefts = [{q, nm}] of one or more buckets.
  function pcsCell(units: Cell, lefts: { q: number; nm: string }[]) {
    const by: Record<string, number> = {}, ord: string[] = [];
    lefts.forEach(function (x) { if (!(x.nm in by)) { by[x.nm] = 0; ord.push(x.nm); } by[x.nm] += x.q; });
    function pn(nm: string) { const m = /^Part (\d+)/.exec(nm); return m ? +m[1] : 1e9; }
    ord.sort(function (a, b) { return pn(a) - pn(b); });
    const tot = ord.reduce(function (t, nm) { return t + by[nm]; }, 0);
    if (!tot) return units;
    return (isNum(units) && units > 0 ? fmtInt(units) + ' units + ' : '') + fmtInt(tot) + ' pcs'; // counts only, no part names (Beda 06-12 04:35)
  }
  // A piece cell links to its rows on the Pieces tab (Beda 08-12 09:42, D153): the MO's rows (MO Items), else the line's
  // first MO with that component + stage, else the line's section. TX Bending = Cutting (D148): the Cutting rows.
  // The sheet takes the formula as it is (rsShow_); the Excel file turns it into a link to its own Pieces tab (rsFormula_).
  function pcsAt(r: number) { const pr = piecesTab().rows, t = pr[r - 4] && pr[r - 4][0]; return linkAt(PCS_GID, r, blockEnd(pr, r, t === 'S' ? ['S'] : ['M', 'S'])); } // an MO + component: its part lines; a line: its section
  function lineGrp(l: Cell) { return l === 'TX' || l === 'MB' ? l : 'LV'; } // a line's section on the Pieces tab
  function pcsLink(v: Cell, line: Cell, stage: Cell, part: Cell, moKey?: Cell) {
    if (typeof v !== 'string' || v.indexOf('pcs') < 0) return v;
    const at = piecesTab().at, ln = lineGrp(line), st = ln === 'TX' && eq(stage, 'Bending') ? 'Cutting' : str(stage);
    const r = (moKey && at[lc(moKey + '|' + st + '|' + str(part))]) || at[lc(ln + '|' + st + '|' + str(part))] || at[lc(ln)];
    return r ? '=HYPERLINK("' + pcsAt(r) + '","' + v.replace(/"/g, '""') + '")' : v;
  }
  // ---------- Sources (Beda 09-12 07:42 + card 'both', D202): every number of the department tables links to its own
  // block on the Sources tab: a title row (what the number is, how it is counted), then the records behind it (Log rows of
  // the report day + shift, or the MTR lines for Delivery). The sheet also shows a summary of the block as the cell's note
  // (Report.gs rsNotes_). Blocks are made while the tables are built (srcLink), the view is read last (srcView).
  const SRC_R0 = 4, srcRows: Grid = [], srcAt: Record<string, number> = {}, srcEnd: Record<number, number> = {};
  function srcMOs(i: number) { // the MOs a Log row went to, with their kVA
    const g = placedRow[i], os: Order[] = [];
    if (g && g.byOrder && g.byOrder.length) g.byOrder.forEach(function (x) { os.push(x[0]); });
    else if (pendO[i]) os.push(pendO[i]); else if (logX[i].order) os.push(logX[i].order);
    const mo: string[] = [], kv: string[] = [];
    os.forEach(function (o) { const m = str(o.mo) || ('SOI ' + str(o.soi)); if (mo.indexOf(m) < 0) mo.push(m); const k = str(o.product).split(' · ')[0]; if (k && kv.indexOf(k) < 0) kv.push(k); });
    if (!mo.length && !blank(log[i].mo)) mo.push(str(log[i].mo)); // not placed (a shot blasting step): the MO as typed
    return [mo.join(' / '), kv.join(' / ')];
  }
  function srcPart(i: number) { // 'Parts #' of a Log row with KEY / not key per number (blank: whole component)
    const x = logX[i], m = x.map; if (!x.partNos || !x.partNos.length) return ['', 'whole component'];
    const F = str(log[i].part), L = logIJ[i][1];
    return [str(log[i].partsNo), x.partNos.map(function (n) {
      if (m && m[n]) return n + ' ' + (m[n].name || '') + (keyMark(m, n) === '  ·  KEY' ? ' (KEY)' : ' (not key)');
      const nm = legName[lc(F + '|' + n)] || '', k = legKey[lc(L + '|' + F + '|' + n)]; // not in this model's map: as on the other models of the line (D200)
      return n + ' ' + nm + (k === false ? ' (not key)' : k ? ' (KEY, not in this model\'s parts map)' : ' (not in the parts map)');
    }).join('; ')];
  }
  // Log rows of the report day (+ shift) behind one table cell: line group, plan stage (TX Bending = the Cutting rows, D148), component
  function srcLogRows(lines: string[], stage: Cell, part: Cell, shot?: boolean) {
    const out: number[] = []; if (!rdNum) return out;
    const st = lines.indexOf('TX') >= 0 && eq(stage, 'Bending') ? 'Cutting' : str(stage);
    log.forEach(function (r, i) {
      if (r.date !== RD || !isNum(r.qty) || (SHF && !eq(r.shift, SHF)) || !eq(r.part, part)) return;
      if (!lines.some(function (l) { return eq(logIJ[i][1], l); })) return;
      if (shot ? !logX[i].shot : (logX[i].shot || !eq(logX[i].stage, st) || (logX[i].step && !eq(logX[i].stage, 'Welding')))) return;
      out.push(i);
    });
    return out.sort(function (a, b) { return ((eq(log[a].shift, 'Night') ? 1 : 0) - (eq(log[b].shift, 'Night') ? 1 : 0)) || a - b; });
  }
  function srcPush(r: Row) { srcRows.push(padRow(r, 12)); }
  // one block; returns the Sources row it starts on (the same cell asked again: the same block)
  function srcBlock(key0: string, title: string, shown: Cell, how: string, head: string[], recs: Grid, more?: Grid | null, made?: Grid | null) {
    const key = lc(key0); if (key in srcAt) return srcAt[key];
    if (srcRows.length) srcPush(['E']);
    const r0 = srcAt[key] = SRC_R0 + srcRows.length;
    srcPush(['T', title, '', '', '', '', 'Shown: ' + str(shown)]);
    srcPush(['W', how]);
    if (!recs.length) { srcPush(['N', 'No record behind this number on this day']); srcEnd[r0] = SRC_R0 + srcRows.length - 1; return r0; }
    srcPush((['H'] as Row).concat(head));
    recs.forEach(function (x) { srcPush((['R'] as Row).concat(x)); });
    if (made && made.length) { // how the units of the cell were made (Beda 09-12 09:40, D205)
      srcPush(['N', 'HOW THE UNITS WERE MADE  ·  per MO, the units whose last KEY part was done in this shift, and per KEY part the pieces that made them: loose from earlier days first (oldest pieces first), then this shift\'s. Used = units x pcs per unit.']);
      srcPush((['K'] as Row).concat(SRC_UHEAD));
      made.forEach(function (x) { srcPush((['U'] as Row).concat(x)); });
    }
    if (more && more.length) { // the KEY parts still missing to make whole units of the loose pieces (Beda 09-12 08:36, D203)
      srcPush(['N', 'TO MAKE WHOLE UNITS  ·  per MO, the KEY parts and pieces still missing at the end of the shift. Loose = every loose piece so far (any day), after the whole units, so the column adds up to the pcs shown or more (older loose pieces). Tap Pieces for the MO\'s full parts list. extra: MOs done = every MO of this BoM already has this component, no MO needs these pieces (check the papers). Grey rows = NOT KEY parts of that MO (the unit is complete without them): what the MO needs, what was cut, what is left.']);
      srcPush((['K'] as Row).concat(SRC_KHEAD));
      more.forEach(function (x) { srcPush(x[0] === 'Q' ? x : (['G'] as Row).concat(x)); }); // Q: a NOT KEY part of the MO above (D204)
    }
    srcEnd[r0] = SRC_R0 + srcRows.length - 1;
    return r0;
  }
  const SRC_KHEAD = ['Missing: 1 unit', 'Missing: all', 'Units', 'MO', 'kVA', 'FG  ·  BoM', 'Part #', 'Part (KEY)  ·  pcs per unit', 'Loose', 'The next unit still needs', 'Pieces tab']; // columns as the records above (MO in E ... Part in I)
  function srcMissing(lines: string[], stage: Cell, part: Cell) { // per bucket of the cell with loose pieces: per KEY part, loose pieces and what is missing
    const out: Grid = []; if (!rdNum) return out;
    const hi = SHF === 'Day' ? RD * 2 : RD * 2 + 1, at = piecesTab().at, pg = pcsGotR || {};
    partsProgress().forEach(function (x) {
      if (!x.leftPcs || !qSh(x.q) || !eq(x.stage, stage) || !eq(x.part, part) || !lines.some(function (l) { return eq(x.line, l); })) return;
      const b = pBuckets[x.bk]; if (!b || b.conv) return;
      const nums = numsOf(b).sort(function (a, c) { return a - c; }), all = cumThrough(b, hi), sets = bucketState(b, hi).sets, have: Record<number, number> = {}; let k = 0;
      nums.forEach(function (n) { have[n] = Math.max(0, (all[n] || 0) - sets * b.map[n].pcs); k = Math.max(k, Math.ceil(have[n] / b.map[n].pcs)); });
      // a part # this model's map lacks counts as pieces of the day (dayLoose, D200) but never makes a unit: listed too, so the Loose column covers the cell's pcs
      const un = Object.keys(all).map(Number).filter(function (n) { return !b.map[n] && all[n] > 0 && legKey[lc(b.line + '|' + b.part + '|' + n)] !== false; }).sort(function (a, c) { return a - c; });
      if (!k && !un.length) return;
      // the MO(s) the Pieces tab puts this bucket's loose pieces on (same split, pcsGot), so the link opens that MO's block
      const gl = Object.keys(pg).map(function (gk) { return pg[gk]; }).filter(function (g) { return g.bks.indexOf(x.bk) >= 0; }).sort(function (a, c) { return a.c.seq - c.c.seq; });
      const c0 = gl[0] && gl[0].c, o = c0 ? c0.order : ppMO(x), r = c0 && at[lc(c0.moKey + '|' + str(c0.stage) + '|' + str(c0.part))];
      const mo = (o ? str(o.mo) || ('SOI ' + str(o.soi)) : x.ref) + (gl.length > 1 ? '  (+' + (gl.length - 1) + ')' : ''), kv = o ? str(o.product).split(' · ')[0] : '', fb = o ? fgBom(o) : str(x.model || x.fg);
      const next = nums.filter(function (n) { return have[n] < b.map[n].pcs; }).map(function (n) { return 'P' + n + ' ×' + (b.map[n].pcs - have[n]); }).join('   ');
      nums.forEach(function (n, j) {
        const p = b.map[n].pcs, h = have[n];
        out.push([Math.max(0, p - h), Math.max(0, k * p - h), j ? '' : k, j ? '' : mo, j ? '' : kv, j ? '' : fb, n, (b.map[n].name || '') + '  ·  ' + p + ' / unit', h,
          j ? '' : next || 'nothing', j ? '' : r ? '=HYPERLINK("' + pcsAt(r) + '","Pieces ▸")' : 'extra: MOs done']);
      });
      un.forEach(function (n, j) {
        const f = !nums.length && !j;
        out.push(['', '', f ? k : '', f ? mo : '', f ? kv : '', f ? fb : '', n, 'Part # ' + n + '  ·  not in this model\'s parts map: pieces only', all[n], f ? next || 'nothing' : '', f && r ? '=HYPERLINK("' + pcsAt(r) + '","Pieces ▸")' : '']);
      });
      if (gl.length) Object.keys(b.map).map(Number).sort(function (a, c) { return a - c; }).forEach(function (n) { // its NOT KEY parts (Beda 09-12 09:14, D204)
        if (!isNK(b.map, n)) return;
        const p = b.map[n].pcs; let need = 0, done = 0;
        gl.forEach(function (g) { const c = g.c; need += c.qty * p; done += pcsDone(c, b.map, n, 0, 0, RD * 2 + 1); });
        out.push(['Q', '', '', '', '', '', '', n, (b.map[n].name || '') + '  ·  ' + p + ' / unit  ·  not key', '', 'MO needs ' + fmtInt(need) + '  ·  cut ' + fmtInt(done) + '  ·  left ' + fmtInt(need - done), '']);
      });
    });
    return out;
  }
  const SRC_UHEAD = ['Units made', 'MO', 'kVA', 'FG  ·  BoM', 'Part #', 'Part (KEY)  ·  pcs per unit', 'Loose before', 'Cut this shift', 'Used in the units', 'of them older loose', 'Loose after'];
  function srcMade(lines: string[], stage: Cell, part: Cell, v: Cell) { // per bucket of the cell that finished units in the shift: the KEY parts' pieces that made them (D205)
    const out: Grid = []; if (!rdNum) return out;
    const lo = SHF === 'Night' ? RD * 2 : RD * 2 - 1, hi = SHF === 'Day' ? RD * 2 : RD * 2 + 1; let tot = 0;
    partsProgress().forEach(function (x) {
      if (!x.units || !eq(x.stage, stage) || !eq(x.part, part) || !lines.some(function (l) { return eq(x.line, l); })) return;
      const b = pBuckets[x.bk]; if (!b || b.conv) return;
      const nums = numsOf(b).slice().sort(function (a, c) { return a - c; }), z = cumThrough(b, lo), all = cumThrough(b, hi), s0 = bucketState(b, lo).sets, u = x.units, mos: string[] = [];
      tot += u;
      b.rows.forEach(function (i) { const g = placedRow[i]; if (log[i].date === RD && g) g.labels.forEach(function (m: string) { if (mos.indexOf(m) < 0) mos.push(m); }); });
      const o = ppMO(x), kv = o ? str(o.product).split(' · ')[0] : '', fb = o ? fgBom(o) : str(x.model || x.fg), mo = mos.length ? mos.join(' / ') : (o ? str(o.mo) : x.ref);
      nums.forEach(function (n, j) {
        const p = b.map[n].pcs, lb = Math.max(0, (z[n] || 0) - s0 * p), cut = (all[n] || 0) - (z[n] || 0), used = u * p;
        out.push([j ? '' : u, j ? '' : mo, j ? '' : kv, j ? '' : fb, n, (b.map[n].name || '') + '  ·  ' + p + ' / unit', lb, cut, used, Math.min(lb, used), Math.max(0, (all[n] || 0) - (s0 + u) * p)]);
      });
    });
    const m = /^([\d,]+) units?/.exec(str(v)), cu = m ? +m[1].replace(/,/g, '') : isNum(v) ? v : 0;
    if (tot && cu > tot) out.push([cu - tot, '', '', '', '', 'Whole component on the paper (no Parts #): see the rows above', '', '', '', '', '']);
    return out;
  }
  const SRC_HEAD = ['Date', 'Shift', 'Machine', 'MO', 'kVA', 'FG  ·  BoM', 'Parts #', 'Part  (KEY = makes the unit)', 'Qty', 'Counted', 'Log row'];
  function srcLogRecs(rows: number[]): Grid {
    return rows.map(function (i) {
      const r = log[i], mo = srcMOs(i), pt = srcPart(i), ok = logIJ[i][0];
      return [isNum(r.date) ? fmtDMY(r.date) : str(r.date), str(r.shift), str(r.machine), mo[0], mo[1], str(r.fg) + (blank(r.bom) ? '' : '  ·  ' + str(r.bom)), pt[0], pt[1], r.qty, ok.charAt(0) === '✓' ? (ok === '✓' ? 'yes' : 'yes ' + ok.slice(1).trim()) : 'no: ' + ok.replace(/^⚠\s*/, ''), i + 2];
    });
  }
  function srcShTxt() { return SHF ? SHF : 'Day + Night'; }
  function srcLink(v: Cell, r: number): Cell { // the cell as a link to its Sources block (text, as every report link: rsLinkText_)
    if (!r || v === '-' || v === '' || v === null || v === undefined) return v;
    return '=HYPERLINK("' + linkAt(SRC_GID, r, srcEnd[r]) + '","' + str(v).replace(/"/g, '""') + '")';
  }
  const SRC_HOW = 'Units = whole units whose last KEY part was done in this shift (cumulative sets, D106); pcs = KEY-part pieces of this shift not in a whole unit (D198, D200). Rows marked not key do not count.';
  function srcDept(lines: string[], stage: string, part: Cell, label: string, v: Cell, shot?: boolean) {
    const day = rdNum ? DWD[ymd(RD)[3]] + ' ' + fmtDMY(RD) : '';
    const cb = lines.indexOf('TX') >= 0 && (eq(stage, 'Bending') || eq(stage, 'Cutting')) && !shot; // TX Bending = Cutting (D148): one block for both cells
    const title = label.toUpperCase() + '  ·  ' + lines.join(' / ') + '  ·  ' + (cb ? 'Cutting = Bending' : stage) + '  ·  ' + day + '  ·  ' + srcShTxt(); // the item first, plain to see (Beda 09-12 08:36)
    const how = shot ? 'Shot blasting: whole components (pieces when Parts # are given) recorded on this day.' : (cb ? 'TX Bending = the Cutting figure (D148): the rows are the cutting records. ' : '') + SRC_HOW;
    if (cb) stage = 'Cutting';
    const recs = srcLogRecs(srcLogRows(lines, stage, part, shot)); if (!recs.length && (v === 0 || v === '0')) return v; // a 0 with no record: no block
    return srcLink(v, srcBlock(lines.join('|') + '|' + stage + '|' + part + '|' + (shot ? 'shot' : ''), title, v, how, SRC_HEAD, recs, shot ? null : srcMissing(lines, stage, part), shot ? null : srcMade(lines, stage, part, v)));
  }
  const SRC_DHEAD = ['Date', 'MTR', 'SOI', 'BoM / MSN', 'MO', 'kVA', 'Item', 'Part code', 'Qty', 'Plan month', ''];
  function srcDelivery(part: Cell, label: string, v: Cell) { // the MTR lines supplied to Area 2 on the report day for one component
    const recs: Grid = [], day = rdNum ? DWD[ymd(RD)[3]] + ' ' + fmtDMY(RD) : '';
    if (rdNum) I.mtr.forEach(function (m) {
      const pt = mtrMap[lc(trimS(m.item))]; if (!eq(m.date, RD) || blank(pt) || pt === undefined || !eq(pt, part) || !isNum(m.qty)) return;
      const soi = trimS(m.soi), sois = soi.split(/\s*[&,\/]\s*/).map(lc), mb = msnBom(m.msn, soiBoms[lc(soi)]), mo: string[] = [], kv: string[] = [];
      orders.forEach(function (o) {
        if (o.tab !== 'TX' || (sois.indexOf(lc(trimS(str(o.soi)))) < 0 && !eq(o.soi, soi)) || (mb.bom && o.bom && !eq(o.bom, mb.bom))) return;
        if (mo.indexOf(str(o.mo)) < 0) mo.push(str(o.mo)); const k = str(o.product).split(' · ')[0]; if (k && kv.indexOf(k) < 0) kv.push(k);
      });
      recs.push([fmtDMY(m.date as number), str(m.mtrNo), soi, str(m.msn), mo.join(' / '), kv.join(' / '), str(m.item), str(m.partCode), m.qty, str(m.planMonth), '']);
    });
    if (!recs.length && (v === 0 || v === '0')) return v;
    return srcLink(v, srcBlock('TX|Delivery|' + part, label.toUpperCase() + '  ·  TX  ·  Delivery  ·  ' + day + '  ·  whole day', v,
      'Delivery = what the MTR sheet shows supplied to Industrial Area 2 on this day (whole day; the MTR has no shift).', SRC_DHEAD, recs));
  }
  function srcView() { return { rows: srcRows.length ? srcRows : [padRow(['N', 'Pick a report day'], 12)], top: (rdNum ? DWD[ymd(RD)[3]] + ' ' + fmtDMY(RD) + '   ·   ' : '') + srcShTxt() + '   ·   the records behind each number of the Daily Report department tables' }; }
  const sBefore: Sums = {}, sBeforeM: Sums = {}, sOn: Sums = {}, sOnDay: Sums = {}, sAll: Sums = {}, sLineOn: Sums = {}, pinM: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }, pinB: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} };
  const pinZ: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }; // all pinned qty (MO or BoM) per FG|stage|part: it never joins the free spread
  function tally(e: Effect, S: Cuts, pM: Cuts, pB: Cuts, pZ: Cuts) { // one row into the sums of every cut: a = all, b = before the report day, m = before its month, o = on it, d = on its day shift
    const key = str(e.fg) + '|' + str(e.stage) + '|' + str(e.part), pin = e.pinMO ? pM : (e.pinBOM ? pB : null), pk = (e.pinMO || e.pinBOM) + '|' + str(e.stage) + '|' + str(e.part);
    function add(f: CutKey) { addTo(S[f], key, e.qty); if (pin) { addTo(pin[f], pk, e.qty); addTo(pZ[f], key, e.qty); } }
    add('a');
    if (isNum(e.date) && rdNum) { if (e.date < RD) add('b'); if (e.date < MS!) add('m'); if (e.date === RD) { add('o'); if (eq(e.shift, 'Day')) add('d'); } }
  }
  eff.forEach(function (e) {
    tally(e, { a: sAll, b: sBefore, m: sBeforeM, o: sOn, d: sOnDay }, pinM, pinB, pinZ);
    if (isNum(e.date) && rdNum && e.date === RD) addTo(sLineOn, str(e.line) + '|' + str(e.stage) + '|' + str(e.part) + '|' + str(e.shift), e.qty);
  });
  // A component the TX bending papers show was certainly cut (Beda's card 08-12 06:29, D152): the bending papers, summed
  // and placed on the MOs like any stage (cuts b / d / o / a / m), are a floor under Bending and so under Cutting on the
  // plan (the D136 rule). They are not production of a day: that stays the cutting paper's (D148, RULE 4).
  const bpS: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }, bpM: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }, bpB: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }, bpZ: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} };
  effBP.forEach(function (e) { tally(e, bpS, bpM, bpB, bpZ); });
  // the same report-day sums with part-level work counted as the day's own units (whole-component rows as they are)
  const sOnE: Sums = {}, sOnDayE: Sums = {}, sLineE: Sums = {}, sLineAllE: Sums = {}, pinME: SomeCuts = { b: pinM.b, d: {}, o: {} }, pinBE: SomeCuts = { b: pinB.b, d: {}, o: {} }, pinZE: SomeCuts = { b: pinZ.b, d: {}, o: {} };
  function addE(e: Pick<Effect, 'fg' | 'stage' | 'part' | 'line' | 'pinMO' | 'pinBOM'>, uAll: Cell, uDay: Cell, uNight: Cell) {
    const key = str(e.fg) + '|' + str(e.stage) + '|' + str(e.part), pin = e.pinMO ? pinME : (e.pinBOM ? pinBE : null), pk = (e.pinMO || e.pinBOM) + '|' + str(e.stage) + '|' + str(e.part);
    const lk = str(e.line) + '|' + str(e.stage) + '|' + str(e.part);
    addTo(sOnE, key, uAll); addTo(sOnDayE, key, uDay); if (pin) { addTo(pin.o!, pk, uAll); addTo(pin.d!, pk, uDay); addTo(pinZE.o!, key, uAll); addTo(pinZE.d!, key, uDay); }
    addTo(sLineAllE, lk, uAll); addTo(sLineE, lk + '|Day', uDay); addTo(sLineE, lk + '|Night', uNight);
  }
  if (rdNum) {
    eff.forEach(function (e) { if (e.row === undefined || e.date !== RD) return; const d = eq(e.shift, 'Day'); addE(e, e.qty, d ? e.qty : 0, d ? 0 : e.qty); });
    pBucketList.forEach(function (bk) {
      const b = pBuckets[bk], a = doneIn(b, ''); if (!a) return;
      addE({ fg: b.fg, stage: b.stage, part: b.part, line: b.line, pinMO: b.pinMO, pinBOM: b.pinBOM }, a, doneIn(b, 'Day'), doneIn(b, 'Night'));
    });
  }
  function lineShift(l: string, s: string, p: string, shift: string) { // report-day units per line/stage/part/shift ; shift '*' = whole day
    return shift === '*' ? sumIf(sLineAllE, l + '|' + s + '|' + p) : sumIf(sLineE, l + '|' + s + '|' + p + '|' + shift);
  }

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
  function near1(a: string, b: string) { // the same text with one character changed, added or missing
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && i < b.length && a.charAt(i) === b.charAt(i)) i++;
    return a.length === b.length ? a.slice(i + 1) === b.slice(i + 1) : (a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1));
  }
  function msnBom(msn: Cell, boms: string[] | undefined): { bom: string; flag: string } { // the BoM (lower case) an MSN stands for among boms; '' = none (SOI order); flag '' | 'typo' | 'other'
    const m = lc(trimS(msn)); boms = boms || [];
    if (boms.indexOf(m) >= 0) return { bom: m, flag: '' };
    if (boms.length === 1) return { bom: boms[0], flag: m ? 'other' : '' }; // no MSN on the line of a one-BoM project: nothing to review
    const nr = boms.filter(function (b) { return near1(m, b); });
    return nr.length === 1 ? { bom: nr[0], flag: 'typo' } : { bom: '', flag: 'other' };
  }
  const mtrTo: Sums = {}, mtrBefore: Sums = {}, mtrPre: Sums = {}, mtrPreM: Sums = {}; let mtrMax: number | null = null; const mtrRev: MtrReview[] = []; // mtrPre: supplied before tracking started (part of the opening); mtrPreM: before the report month
  let REV_FROM: number|null = null; // the review block looks back to the first day of the month before the report month
  if (rdNum) { const pm = ymd(MS! - 1); REV_FROM = serialOf(pm[0], pm[1], 1); }
  I.mtr.forEach(function (m) {
    const A = m.date; if (isNum(A)) mtrMax = mtrMax === null ? A : Math.max(mtrMax, A);
    if (!isNum(A) || !rdNum) return; // any line in the MTR sheet = delivered, Ready or Done (Beda 05-12 18:43)
    const part = mtrMap[lc(trimS(m.item))]; if (part === undefined || blank(part)) return;
    const soi = trimS(m.soi), boms = soiBoms[lc(soi)], mb = msnBom(m.msn, boms), key = soi + '|' + str(part) + '|' + mb.bom;
    if (A <= RD) addTo(mtrTo, key, m.qty);
    if (A < RD) addTo(mtrBefore, key, m.qty);
    if (A < TRACK_START) addTo(mtrPre, key, m.qty);
    if (A < MS!) addTo(mtrPreM, key, m.qty);
    if (A <= RD && A >= REV_FROM! && boms && mb.flag && isNum(m.qty)) mtrRev.push({ d: A, soi: soi, msn: trimS(m.msn), part: str(part), q: m.qty, mtr: trimS(m.mtrNo), flag: mb.flag, bom: mb.bom, boms: boms });
  });
  // the supply of one cut (to the report day / before it / before tracking) on the TX Delivery rows: by BoM first, then
  // the lines with no BoM over the SOI's MOs in order; over (optional) collects what did not fit
  function mtrFill(map: Sums, f: MtrField, over?: Sums) {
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
  mtrFill(mtrPre, 'mtrPreTracking', overPre); mtrFill(mtrPreM, 'mtrBeforeMonth'); mtrFill(mtrBefore, 'mtrBeforeDay'); mtrFill(mtrTo, 'mtrToDay', overTo);
  // supplied since tracking started and needed by no MO of the plan (older over-supply is history, it stays out)
  const mtrOver = Object.keys(overTo).map(function (k) { const p = k.split('|'); return { aa: p[0] + '|' + p[1], bom: p[2], q: overTo[k] - (overPre[k] || 0) }; }).filter(function (x) { return x.q > 0; });
  // Allocation per FG|stage|part, orders oldest first. A Log row that names an MO goes to that MO; what the MO does not need
  // goes to the other MOs of its BoM. A row that names a BoM goes to the MOs of that BoM. Neither ever lands on another
  // BoM (Beda 07-12 13:01): what is left stays 'not placed' for review. Only rows with the FG alone are spread over all
  // open orders of the FG, oldest first. Each MO is capped at what it still needs (J).
  function pinSum(pm: SomeCuts, cuts: CutKey[], k: string) { return cuts.reduce(function (t, c) { return t + sumIf(pm[c]!, k); }, 0); }
  function bomKey(c: OrderStage) { return c.order.bom ? lc(str(c.fg) + '|' + c.order.bom) : ''; }
  // Paper BoM corrections (Lists AJ:AM: Paper BoM, Component, Counted on MO, Decided; Beda's cards 07-12 13:26): what the
  // papers recorded under a BoM beyond what the MOs of that BoM need belongs to the MO(s) listed there (the paper wrote
  // the wrong BoM). Only the listed pairs: 'no crossing to another BoM' stays the rule for everything else.
  const ROUTE: Record<string, Route> = {};
  for (const l of lists) {
    const rb = l.routeBom, rm = l.routeMo; if (blank(rb) || blank(rm)) continue;
    const rk = lc(trimS(str(rb))) + '|' + lc(trimS(str(l.routeFg)));
    (ROUTE[rk] = ROUTE[rk] || { mo: {}, why: str(l.routeWhy) }).mo[lc(trimS(str(rm)))] = 1;
  }
  function routeOf(bk: string, part: Cell): Route | null { return bk ? ROUTE[bk.slice(bk.indexOf('|') + 1) + '|' + lc(str(part))] : null; } // bk: a bomKey
  function moNo(c: OrderStage) { return lc(trimS(str(col(c.order.row, PLAN[c.order.tab].mo)))); }
  function allocZ(list: OrderStage[], total: number, cuts: CutKey[], spill?: Sums | null, pmM?: SomeCuts, pmB?: SomeCuts, pmZ?: SomeCuts, capOf?: (c: OrderStage) => number) { // spill (optional): records the pinned qty that did not fit its own MO / BoM; capOf (optional): what an MO can still take
    const pinM_ = pmM || pinM, pinB_ = pmB || pinB, rem = list.map(capOf || function (c) { return c.needed; }), got = list.map(function () { return 0; });
    if (!list.length) return got;
    function give(j: number, amt: number) { const u = Math.min(amt, rem[j]); if (u <= 0) return 0; got[j] += u; rem[j] -= u; return u; }
    const sp = lc(str(list[0].stage) + '|' + str(list[0].part)), overB: Sums = {}; let free = total - pinSum(pmZ || pinZ, cuts, list[0].groupKey);
    list.forEach(function (c, j) {
      const p = pinSum(pinM_, cuts, lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part)); if (p <= 0) return;
      const over = p - give(j, p); if (over <= 0) return;
      if (spill) spill['MO:' + lc(c.moKey) + '|' + sp] = over;
      if (c.order.bom) overB[bomKey(c)] = (overB[bomKey(c)] || 0) + over; else free += over; // a line without BoMs (LV, MB): any MO of the FG
    });
    const leftB: Sums = {};
    list.forEach(function (c) {
      const bk = bomKey(c); if (!bk || bk in leftB) return;
      let amt = pinSum(pinB_, cuts, bk + '|' + str(c.stage) + '|' + str(c.part)) + (overB[bk] || 0);
      list.forEach(function (d, j) { if (amt > 0 && bomKey(d) === bk) amt -= give(j, amt); });
      leftB[bk] = amt;
    });
    Object.keys(leftB).forEach(function (bk) { // after every BoM took its own: a corrected paper BoM gives its rest to the listed MO(s)
      let amt = leftB[bk]; const rt = routeOf(bk, list[0].part);
      if (rt) list.forEach(function (d, j) { if (amt > 0 && rt!.mo[moNo(d)]) amt -= give(j, amt); });
      if (spill && amt > 0) spill['BOM:' + bk + '|' + sp] = amt;
    });
    free = Math.max(free, 0);
    list.forEach(function (c, j) { free -= give(j, free); });
    return got;
  }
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
      const bP = bpAt(['b']), bQ = bpAt(['b', 'd']), bR = bpAt(['b', 'o']), bA = bpAt(['a']), bPM = bpAt(['m']);
      list.forEach(function (c, j) { c.bendPapers = { pcsDayStart: c.openingTyped + bP[j], pcsDayShift: c.openingTyped + bQ[j], pcsDayEnd: c.openingTyped + bR[j], pcsToDate: c.openingTyped + bA[j], pcsMonthStart: c.openingTyped + bPM[j] }; });
    }
  });
  // Placed on MO (Beda 05-12 19:05): the MO(s) each Log row's qty landed on, in allocZ's order (MO pin, BoM pin,
  // then oldest MO first), rows by date, Day before Night. Column E stays the user's pin; this is output only.
  const placedRow: (Placed | null)[] = log.map(function () { return null; }); // per Log row: { o: MO labels, m: qty per MO, un: qty not placed, ko: [[order, qty]] }
  const pendO: (Order | null)[] = log.map(function () { return null; }); // per part Log row whose unit is not complete yet: the order the next unit goes to (Details)
  (function () {
    const got = placedRow, byZe: Record<string, Effect[]> = {};
    function moLbl(c: OrderStage) { const t = c.order.tab, m = str(col(c.order.row, PLAN[t].mo)); return m || ('SOI ' + str(col(c.order.row, PLAN[t].soi))); }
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
        if (e.row !== undefined && !e.mirrored) { const wk = lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part); (wholeU[wk] = wholeU[wk] || []).push([slotE(e), u]); } }); } // whole-component rows: units made with all their parts (nkCut)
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
      if (c) pendO[i] = c.order;
      return c ? moLbl(c) + ' · unit not complete yet' : 'unit not complete yet';
    }
    log.forEach(function (r, i) {
      const x = logX[i], g = got[i]; let t = '';
      if (isOk(i) && isNum(r.qty)) {
        if (x.step) t = x.shot ? 'shot blasting · not on the plan' : 'weld step · not on the plan';
        else if (logIJ[i][0].indexOf(PCS_ONLY) === 0) t = 'pieces only · not on the plan';
        else if (!g && x.countedByCut) t = 'TX bending = cutting: production counts by the cutting paper; on the plan it counts only where it shows more than the cutting papers';
        else if (g) t = g.labels.map(function (l) { return l + ' ×' + fmtInt(g!.qtyBy[l]) + (x.partNos.length ? ' units' : (x.pcsPerUnit ? ' units (' + x.pcsPerUnit + ' pcs each)' : '')); }).join(' · ') + (g.notPlaced > 0 ? (g.labels.length ? ' · ' : '') + fmtInt(g.notPlaced) + (g.rows ? ' units' : '') + ' not placed' : '') + (x.countedByCut ? ' · ' + fmtInt(x.countedByCut) + ' counted by the cutting paper (TX bending = cutting)' : '');
        else if (x.partNos.length && !x.map) t = 'not counted: no parts map';
        else if (x.partNos.length || x.pcsPerUnit) t = nextMO(i);
        else t = 'not placed';
      }
      logIJ[i].push(t);
    });
  })();
  // Why a Log row's qty is on no MO: [qty not placed, text], or null when all of it is placed. One wording for the Check
  // column and the review list (Delayed MOs tab). Rows on finished orders stay flagged the same way (Beda 07-12 13:06).
  function notPlacedWhy(i: number): [number, string] | null {
    const r = log[i], x = logX[i], g = placedRow[i], un = g ? g.notPlaced : 0; if (!(un > 0)) return null;
    const list = byZ[lc(str(r.fg) + '|' + str(x.stage) + '|' + str(r.part))] || [];
    if (!list.length) return [un, 'not placed: no MO of this FG has ' + str(r.part) + ' ' + lc(str(x.stage))];
    const own = x.pinMO ? list.filter(function (c) { return lc(c.moKey) === x.pinMO; }) : (x.pinBOM ? list.filter(function (c) { return bomKey(c) === x.pinBOM; }) : list);
    const bk = x.pinBOM || (own.length ? bomKey(own[0]) : ''), mine = x.pinMO && bk ? list.filter(function (c) { return bomKey(c) === bk; }) : own;
    const closed = mine.length && mine.every(function (c) { return c.needed <= 0; });
    const who = x.pinMO ? 'its MO' + (bk ? ' and the MOs of its BoM' : '') : (x.bom ? 'the MOs of ' + x.bom : 'the open MOs of this FG');
    return [un, fmtInt(un) + (g!.rows ? ' units' : ' of ' + fmtInt(r.qty)) + ' not placed: ' + (!mine.length ? 'no MO of ' + (x.bom || 'this BoM') + ' has this part'
      : who + (closed ? ' were already finished' : ' need less'))];
  }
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
    c.pcsDayStart = c.opening + c.placedBefore; c.pcsDayShift = c.opening + c.placedDayShift; c.pcsDayEnd = c.opening + c.placedDay; c.pcsToDate = c.opening + c.placedAll;
    c.pcsDayShiftUnits = c.pcsDayShiftRec = c.opening + c.placedDayShiftUnits; c.pcsDayEndUnits = c.pcsDayEndRec = c.opening + c.placedDayUnits; c.pcsMonthStart = c.opening + (c.placedBeforeMonth || 0); // QF / RF: by record (RULE 4), see the roll-back
    c.todayDayShift = c.placedDayShiftUnits - c.placedBefore; c.todayNightShift = c.placedDayUnits - c.placedDayShiftUnits; c.todayPieces = c.placedDayUnits - c.placedBefore; // report day = the day's own units (Beda 06-12)
    if (c.bendPapers) { // a TX Bending row: never less than its bending papers show (D152); Cutting follows in the roll-back
      (['pcsDayStart', 'pcsDayShift', 'pcsDayEnd', 'pcsToDate', 'pcsMonthStart'] satisfies (keyof BendFloor)[]).forEach(function (f) { c[f] = Math.max(c[f], c.bendPapers![f]); });
      c.pcsDayShiftUnits = Math.max(c.pcsDayShiftUnits, c.bendPapers.pcsDayShift); c.pcsDayEndUnits = Math.max(c.pcsDayEndUnits, c.bendPapers.pcsDayEnd);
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
    if (c.mtrKey === '') { c.setsSupplied = c.setsSuppliedBefore = ''; return; }
    c.setsSupplied = blank(c.perUnit) ? '' : floor(N(c.mtrToDay) / N(c.perUnit)); c.setsSuppliedBefore = blank(c.perUnit) ? '' : floor(N(c.mtrBeforeDay) / N(c.perUnit));
    // TODAY Delivery per MO = MTR supplied on the report day (Beda 05-12 18:34); MTR has no shift: whole day in every shift view
    const dl = Math.max(0, N(c.mtrToDay) - N(c.mtrBeforeDay)); if (dl > 0) { c.todayDayShift = Math.max(c.todayDayShift, dl); c.todayNightShift = Math.max(c.todayNightShift, dl); c.todayPieces = Math.max(c.todayPieces, dl); }
  });
  // Beda 05-12 14:17: recording lagged, so (1) supplied per MTR = delivered (TX), and (2) a later stage done means every earlier
  // stage of that part is done: the MTR and a later stage are a FLOOR under what the Log says, never added to it.
  // ONE function for every 'pieces done' field (audit 07-12 13:26; Beda 12:17: one function per metric): the opening, the
  // start of the report day, the end of its day shift, its end and to date are all rolled back the same way, so
  //   Done at the day's start + Finished on the day = Done at the day's end, and a day starts where the day before ended.
  // RULE 4 (Beda's card 07-12 13:56): the production of a day counts by RECORD only. QF / RF = the day's Log on top of
  // what was known at its start (the MTR to the day BEFORE as floor): X1 / Y1 = the sets after the day shift / at the end
  // of the day by record. A unit known complete only because the MTR of that day shows it supplied is not production of
  // the day: it is 'supplied, no painting record' (Y0 - Y1) and stays in Done. So, per MO, line and scope:
  //   Done at the day's start + Finished by record + Supplied without record = Done at the day's end.
  // Today's pieces (S, T, U) stay as recorded.
  const DONE_F: DoneField[] = ['pcsOpening', 'pcsDayStart', 'pcsDayShift', 'pcsDayEnd', 'pcsToDate', 'pcsDayShiftUnits', 'pcsDayEndUnits', 'pcsDayShiftRec', 'pcsDayEndRec', 'pcsMonthStart', 'pcsDayStartPreMtr', 'pcsDayEndPreMtr', 'mtrOnlyOpening', 'mtrOnlyDayEnd'];
  function at3(c: OrderStage): Trio { return [c.pcsOpening, c.pcsDayStart, c.pcsDayEnd]; } // pieces done at the opening, the day's start, its end
  function lift3(c: OrderStage, was: Trio): Trio { const now = at3(c); return [now[0] - was[0], now[1] - was[1], now[2] - was[2]]; } // what a rule added to them
  function setsOf(c: OrderStage) { // whole units of each 'pieces done' field
    const vu = blank(c.perUnit) ? null : N(c.perUnit); function st(v: number) { return vu === null ? '' : floor(v / vu); }
    c.setsOpening = st(Math.min(c.pcsOpening, c.pcsDayStart)); c.setsDayStart = st(c.pcsDayStart); c.setsDayShift = st(c.pcsDayShift); c.setsDayEnd = st(c.pcsDayEnd); c.setsDayStartUnits = c.setsDayStart; c.setsDayShiftUnits = st(c.pcsDayShiftUnits); c.setsDayEndUnits = st(c.pcsDayEndUnits); c.setsDayShiftRec = st(c.pcsDayShiftRec); c.setsDayEndRec = st(c.pcsDayEndRec); c.setsMonthStart = st(c.pcsMonthStart);
    c.setsDayEndPreMtr = st(c.pcsDayEndPreMtr); c.setsMtrOnlyOpening = st(c.mtrOnlyOpening); c.setsMtrOnlyDayEnd = st(c.mtrOnlyDayEnd);
  }
  Object.keys(rollGrp).forEach(function (k) {
    const m = {} as Record<DoneField, number>; DONE_F.forEach(function (f) { m[f] = 0; });
    rollGrp[k].forEach(function (c) { // last stage first
      if (c.mtrKey !== '' && isNum(c.mtrToDay)) { (['pcsDayStart', 'pcsDayShiftRec', 'pcsDayEndRec'] satisfies DoneField[]).forEach(function (f) { c[f] = Math.max(c[f], N(c.mtrBeforeDay)); }); (['pcsDayShift', 'pcsDayEnd', 'pcsToDate', 'pcsDayShiftUnits', 'pcsDayEndUnits'] satisfies DoneField[]).forEach(function (f) { c[f] = Math.max(c[f], N(c.mtrToDay)); }); c.pcsMonthStart = Math.max(c.pcsMonthStart, N(c.mtrBeforeMonth));
        (['pcsDayStartPreMtr', 'pcsDayEndPreMtr', 'mtrOnlyOpening'] satisfies DoneField[]).forEach(function (f) { c[f] = Math.max(c[f], N(c.mtrPreTracking)); }); c.mtrOnlyDayEnd = Math.max(c.mtrOnlyDayEnd, N(c.mtrToDay)); }
      DONE_F.forEach(function (f) { c[f] = Math.max(c[f], Math.min(m[f], c.qty)); m[f] = Math.max(m[f], c[f]); });
      setsOf(c);
      c.flooredTrio = at3(c); c.flooredPreMtrTrio = [c.pcsOpening, c.pcsDayStartPreMtr, c.pcsDayEndPreMtr]; // after the floors: with the MTR to date / with the MTR before tracking only
    });
  });
  // TX fins (Beda 07-12 13:01, card 'tank painted = its fins are welded'): Fins welding of an MO = max(recorded, Tank
  // painted), also when the Fins cell of the plan was never filled. The same roll-back idea (a later stage done means the
  // earlier one is done, 05-12 14:17) across Tank -> Fins. Nobody records fins, so the day's own sets (W0, X0, Y0) and the
  // month's start follow the tank as well, else a unit with a blank Fins cell would never count as finished on a day.
  (function () {
    const tankP: Record<string, OrderStage> = {}; calc.forEach(function (c) { if (c.order.tab === 'TX' && eq(c.stage, 'Painting') && eq(c.part, 'Tank')) tankP[lc(c.moKey)] = c; });
    calc.forEach(function (c) {
      const t = c.order.tab === 'TX' && eq(c.stage, 'Welding') && eq(c.part, 'Fins') ? tankP[lc(c.moKey)] : null; if (!t) return;
      const was = at3(c);
      DONE_F.forEach(function (f) { c[f] = Math.max(c[f], Math.min(t![f], c.qty)); });
      setsOf(c);
      c.finsLift = lift3(c, was); // what the tank added to the fins (Paper gaps)
    });
  })();
  txTwins(function (b, c) { // done to date: never less bent than cut (D105, D148)
    const was = at3(b);
    DONE_F.forEach(function (f) { b[f] = Math.max(b[f], c[f]); });
    setsOf(b);
    b.bendLift = lift3(b, was); // what cutting added to bending after the floors (Paper gaps)
  });
  const calcByKey: Record<string, OrderStage[]> = {}; calc.forEach(function (c) { (calcByKey[lc(c.moKey)] = calcByKey[lc(c.moKey)] || []).push(c); });
  function txFinish(p: Cell) { return eq(p, 'Core') || eq(p, 'Fins') ? 'Welding' : (eq(p, 'Mono Frame') || eq(p, 'Drain Valve') ? '' : 'Painting'); }
  // A component counts at a stage only when its plan has that stage and the stage is not past its finishing stage
  // (Core Frame ends at Welding: nothing of it is recorded in Painting). Delivery always counts: the MTR supplies it.
  const combos: Record<string, 1> = {}; calc.forEach(function (c) { if (!blank(c.line)) combos[lc(c.line + '|' + c.stage + '|' + c.part)] = 1; });
  function stageOn(l: Cell, s: Cell, p: Cell) { return !!combos[lc(l + '|' + s + '|' + p)] && !(eq(l, 'TX') && eq(s, 'Painting') && txFinish(p) === 'Welding'); }
  function txDone(key: Cell, f: SetField) { // MIN over the MO's components at their finishing stage; blanks ignored; none -> 0
    let m: number | null = null; (calcByKey[lc(key)] || []).forEach(function (c) { const v = c[f]; if (eq(c.stage, txFinish(c.part)) && isNum(v)) m = m === null ? v : Math.min(m, v); });
    return m === null ? 0 : m;
  }
  // MO achievement (Beda 07-12 09:28, D115): the AVERAGE of its components' achievement. A component's achievement
  // (Beda 10-12 03:58, D221) = the average of its making stages, each = units done at it / MO qty, capped at 100%, every
  // stage the same weight: Cutting, Bending, Welding, Painting up to the part's finishing stage (TX: Cutting and Bending
  // are one step, bending being the cutting figure; Core Frame and Fins end at Welding). Delivery is not a making stage;
  // a stage the part never passes or a part the model lacks has no Calc row (filtered above). Was: the finishing stage only.
  const ACH_STAGES = ['Cutting', 'Bending', 'Welding', 'Painting'];
  function compAch(o: Order) {
    const parts: Record<string, { t: number; n: number }> = {};
    (calcByKey[lc(o.key)] || []).forEach(function (c) {
      if (!isNum(c.setsDayEnd)) return;
      let at = -1; for (let i = 0; i < ACH_STAGES.length; i++) if (eq(c.stage, ACH_STAGES[i])) at = i;
      if (at < 0) return;
      if (o.tab === 'TX') {
        const fin = txFinish(c.part);
        if (!fin || at === 1 || at > ACH_STAGES.indexOf(fin)) return; // no making stage / bending = cutting / past its end
      }
      const k = lc(str(c.part)), p = parts[k] || (parts[k] = { t: 0, n: 0 });
      p.t += Math.min(1, c.setsDayEnd / o.plannedQty); p.n++;
    });
    let t = 0, n = 0;
    for (const k in parts) { t += parts[k].t / parts[k].n; n++; }
    return n ? t / n : Math.min(1, o.done / o.plannedQty);
  }
  function minifs(key: Cell, stage: string, f: SetField) { // MINIFS(Calc!f, A=key, F=stage); blanks ignored; none -> 0
    let m: number | null = null; (calcByKey[lc(key)] || []).forEach(function (c) { const v = c[f]; if (eq(c.stage, stage) && isNum(v) && stageOn(c.line, stage, c.part)) m = m === null ? v : Math.min(m, v); });
    return m === null ? 0 : m;
  }

  // ---------- plan done cells + TX status + totals ----------
  const planOut = {} as Record<Line, PlanOut>;
  (['TX', 'MB', 'LV'] satisfies Line[]).forEach(function (tab) {
    const P = PLAN[tab], rows = inp.plans[tab], grid: Grid = [];
    for (let r = 3; r < P.lastData; r++) grid.push(padRow((rows[r] || []).slice(P.doneFrom, P.doneTo + 1), P.doneTo - P.doneFrom + 1));
    planOut[tab] = { grid: grid, status: [], tot: null, sum: [] };
  });
  naCells.forEach(function (x) { const P = PLAN[x[0].tab], g = planOut[x[0].tab].grid[x[0].rowIdx - 3], ci = x[1] - P.doneFrom; if (g && ci >= 0 && ci < g.length) g[ci] = '-'; });
  calc.forEach(function (c) {
    if (!isNum(c.planCol)) return;
    const P = PLAN[c.order.tab], g = planOut[c.order.tab].grid[c.order.rowIdx - 3], ci = c.planCol - P.doneFrom;
    if (!g || ci < 0 || ci >= g.length) return;
    if (g[ci] === '-' || g[ci] === 'OSP') return; // typed "not needed" marker wins
    const hideAlways = c.order.tab !== 'TX' && eq(c.stage, 'Delivery');
    g[ci] = (c.pcsToDate === 0 && (hideAlways || blank(c.openingCell))) ? '' : c.pcsToDate;
  });
  const txStatus: Record<number, string> = {};
  (function () {
    const P = PLAN.TX, rows = inp.plans.TX, g = planOut.TX.grid;
    for (let r = 3; r < P.lastData; r++) {
      const row = rows[r] || [], O = col(row, P.qty);
      let st = '';
      if (!blank(O)) {
        const cells = P.statusCells.map(function (ci) { return g[r - 3][ci - P.doneFrom]; });
        let ge = 0, na = 0, pos = 0;
        cells.forEach(function (v) {
          if (isNum(v) && isNum(O) && v >= O) ge++;
          if (v === '-' || v === 'OSP') na++;
        });
        pos = g[r - 3].filter(function (v) { return isNum(v) && v > 0; }).length; // started = anything done at any stage (audit 07-12: an MO with its Core cut showed 'Not Started')
        st = ge >= cells.length - na ? 'Finished' : (pos === 0 ? 'Not Started' : 'In Progress');
      }
      planOut.TX.status.push([st]);
      txStatus[r] = st;
    }
  })();
  (['MB', 'LV'] satisfies Line[]).forEach(function (tab) {
    const P = PLAN[tab], rows = inp.plans[tab]; if (P.totRow < 0) return;
    const tot: number[] = [];
    for (let ci = P.totFrom; ci <= P.totTo; ci++) {
      let s = 0;
      for (let r = 3; r < P.lastData; r++) {
        const v = ci >= P.doneFrom ? planOut[tab].grid[r - 3][ci - P.doneFrom] : col(rows[r], ci);
        if (isNum(v)) s += v;
      }
      tot.push(s);
    }
    planOut[tab].tot = tot;
  });

  // ---------- orders block (Calc AK:BR) ----------
  const fgt = fgTransfers(inp.fgt), mof = moFollowUps(inp.mof);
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
    function mk(f: SetField) { return o.tab === 'TX' ? txDone(o.key, f) : minifs(o.key, 'Painting', f); }
    o.doneAtOpening = mk('setsOpening'); o.doneAtDayStart = mk('setsDayStart'); o.done = mk('setsDayEnd'); o.doneThisMonth = mk('setsDayEndUnits') - mk('setsMonthStart'); o.finishedDayShift = mk('setsDayShiftRec') - mk('setsDayStartUnits'); o.finishedNightShift = mk('setsDayEndRec') - mk('setsDayShiftRec'); o.finishedOnDay = o.finishedDayShift + o.finishedNightShift; o.suppliedNoRecord = mk('setsDayEndUnits') - mk('setsDayEndRec'); o.doneBySupplyOnly = Math.max(0, o.done - mk('setsDayEndPreMtr')); o.openingOverSupply = [Math.max(0, o.doneAtOpening - mk('setsMtrOnlyOpening')), Math.max(0, o.doneAtOpening - mk('setsMtrOnlyDayEnd'))]; // AW0 opening, AWs start of the report day, AW its end; AX / AY = finished by record in its day / night shift; AZm = supplied that day with no record (RULE 4). Paper gaps only: AZc = units in Done at the day's end that the papers since tracking do not show (the MTR to date made them complete); AZo = opening units the MTR supply alone does not confirm [before tracking, through the report day]
    o.area = P.area;
    if (o.tab === 'TX') { o.deliveredOnDay = minifs(o.key, 'Delivery', 'setsSupplied') - minifs(o.key, 'Delivery', 'setsSuppliedBefore'); o.deliveredToDate = minifs(o.key, 'Delivery', 'setsSupplied'); }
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
  // ---------- Weekly plan (Beda 07-12 11:22, D122): delay is read from the weekly sheet IN FORCE on the report day only (the
  // newest sheet whose week starts on or before it; WEEK 49 now). An MO is delayed only by that sheet: a balance it carries
  // from an earlier week (late already; due = its last oven day in the earlier sheets), or an oven day of that sheet that
  // passed with the component not delivered (paint done = delivery day). An MO that is not in that sheet is never delayed.
  // Expected = its last oven day in that sheet. Monthly plan wins.
  const WCOMP: Record<string, string> = { CF: 'Core', TC: 'Top Cover', TN: 'Tank', CB: 'Cable Box' };
  function moKey(x: Cell) { return lc(str(x)).replace(/[\s ]/g, ''); }
  // a balance remark: '13 CF & 32 TN BLNCE FRM WEEK-47' -> { CF: 13, TN: 32 }; a number holds for the components after it;
  // no component named = all four; q = the row's quantity when the remark gives no number. Not a balance remark -> null.
  function balParse(t: Cell, q: number): { comp: Record<string, number>; from: string } | null {
    let s = str(t).toUpperCase(); if (!/BAL|BLNC|FRO?M\s*(WEEK|WK)/.test(s)) return null;
    const wk = /(?:WEEK|WK)\s*-?\s*([\d\-]+)/.exec(s);
    s = s.replace(/(WEEK|WK)\s*-?\s*[\d\-]+/g, ' ');
    let out: Record<string, number> = {}, n: number | null = null, any = false, m: RegExpExecArray | null;
    const re = /(\d+)|CF|TN|TC|CB|\bF\b/g;
    while ((m = re.exec(s))) { if (m[1]) n = +m[1]; else { out[m[0] === 'F' ? 'CF' : m[0]] = n !== null ? n : q; any = true; } }
    if (!any) out = { CF: q, TC: q, TN: q, CB: q };
    return { comp: out, from: wk ? 'W' + wk[1].replace(/-+$/, '') : '' };
  }
  const wkFirst: Record<number, number> = {};
  let wkMax: number | null = null, wkCur: number | null = null, wkCurStart: number | null = null;
  I.weekly.forEach(function (r) {
    const w = r.week, d = r.day; if (!isNum(w)) return;
    if (wkMax === null || w > wkMax) wkMax = w;
    if (isNum(d) && (wkFirst[w] === undefined || d < wkFirst[w])) wkFirst[w] = d;
  });
  Object.keys(wkFirst).forEach(function (k) { // a week starts on Saturday
    const w = +k, st = wkFirst[w] - (ymd(wkFirst[w])[3] + 1) % 7;
    if ((!rdNum || st <= RD) && (wkCur === null || st > wkCurStart! || (st === wkCurStart && w > wkCur))) { wkCur = w; wkCurStart = st; }
  });
  const wkBy: Record<string, WeekMO> = {}, wkIn: Record<string, Cell[]> = {}, wkPrev: Record<string, number> = {};
  I.weekly.forEach(function (r) {
    const w = r.week, mo = moKey(r.mo), d = r.day, c = str(r.component).toUpperCase(); if (!isNum(w) || mo === '' || wkCur === null) return;
    if (w !== wkCur && wkFirst[w] !== undefined && wkFirst[w] < wkCurStart!) { // the earlier sheets only date a balance
      if (isNum(d) && WCOMP[c]) { [mo + '|' + c, mo].forEach(function (k) { if (wkPrev[k] === undefined || d > wkPrev[k]) wkPrev[k] = d; }); }
      return;
    }
    if (w !== wkCur) return;
    wkIn[mo] = [r.mo, r.soi, r.bom, r.qty];
    const m: WeekMO = (wkBy[mo] = wkBy[mo] || { comp: {}, lastDay: null, mo: r.mo, soi: r.soi, bom: r.bom, lastQty: 0 });
    function wc(cc: string) { return (m.comp[cc] = m.comp[cc] || { due: null, bal: false, balDue: null, days: [] }); }
    if (isNum(d) && WCOMP[c]) {
      const x = wc(c);
      if (x.due === null || d > x.due) x.due = d;
      x.days.push([d, num0(r.qty)]);
      if (m.lastDay === null || d > m.lastDay) m.lastDay = d;
      m.lastQty += num0(r.qty);
    } else if (!isNum(d)) {
      const bp = balParse(r.remark, num0(r.qty));
      // a balance row that names its component in the Comp column: that component only, also with no remark
      if (WCOMP[c] && (!bp || !/CF|TN|TC|CB|\bF\b/.test(str(r.remark).toUpperCase().replace(/(WEEK|WK)\s*-?\s*[\d\-]+/g, ' ')))) { wc(c).bal = true; return; }
      if (bp) Object.keys(bp.comp).forEach(function (cc) { wc(cc).bal = true; });
    }
  });
  Object.keys(wkBy).forEach(function (mo) { // a balance was due in the earlier week it comes from
    const m = wkBy[mo];
    Object.keys(m.comp).forEach(function (c) {
      const x = m.comp[c]; if (!x.bal) return;
      let pd = wkPrev[mo + '|' + c]; if (pd === undefined) pd = wkPrev[mo]; if (pd === undefined) pd = wkCurStart! - 1;
      x.balDue = pd; if (x.due === null) x.due = pd; // a component with oven days in this sheet keeps its last one as Expected
    });
  });
  const wkUsed: Record<string, 1> = {};
  orders.forEach(function (o) {
    o.week = null; if (o.tab !== 'TX') return;
    const m = wkBy[moKey(o.mo)]; if (!m) return;
    wkUsed[moKey(o.mo)] = 1;
    let due: number|null = null, lateDue: number|null = null, short = false;
    Object.keys(m.comp).forEach(function (c) {
      const x = m.comp[c]; if (x.due === null) return;
      if (due === null || x.due > due) due = x.due;
      let rd = 0, dl = 0, rp = 0, pt = 0; // required / done at Delivery, at Painting (fallback when Delivery is not in the MO)
      (calcByKey[lc(o.key)] || []).forEach(function (k) {
        if (!eq(k.part, WCOMP[c])) return;
        if (eq(k.stage, 'Delivery')) { rd += k.qty; dl += k.pcsDayEnd; } else if (eq(k.stage, 'Painting')) { rp += k.qty; pt += k.pcsDayEnd; }
      });
      // late = something of it was due before the report day (the balance, or an oven day that passed) and what is still
      // to supply is more than the quantity of the oven days still to come in this sheet
      const req = rd || rp; let ahead = 0, since = x.bal ? x.balDue : null;
      x.days.forEach(function (dq) { if (rdNum && dq[0] >= RD) ahead += dq[1]; else if (since === null || dq[0] < since) since = dq[0]; });
      if (!rdNum && since === null) since = x.due;
      if (req > 0 && since !== null && (!rdNum || since < RD) && req - Math.max(dl, pt) > ahead) { short = true; if (lateDue === null || since < lateDue) lateDue = since; }
    });
    if (lateDue !== null) due = lateDue; // late since the first component that missed its day
    o.week = { due: due, w0: wkCur, last: wkCur, lastDay: m.lastDay, short: short };
    if (due !== null) o.dueDate = due;
  });
  const wkMissing: WeekMissing[] = []; // MOs in the newest weekly sheet that are not in the monthly plan: listed, not counted
  const txMO: Record<string, 1> = {}; orders.forEach(function (o) { if (o.tab === 'TX') txMO[moKey(o.mo)] = 1; });
  Object.keys(wkIn).forEach(function (k) { if (!txMO[k]) { const x = wkIn[k]; wkMissing.push({ mo: x[0], soi: x[1], bom: x[2], last: wkCur, lastQty: x[3] }); } });
  const moSeen: Record<string, 1> = {}; // the same MO written on two plan rows (carried to the next month) is delayed once, on its first row (Beda 07-12 11:28)
  orders.forEach(function (o) {
    let bd = 0, fgtToday = false, mofToday = false;
    const mk0 = blank(o.mo) ? '' : o.tab + '|' + moKey(o.mo), dupMO = mk0 !== '' && moSeen[mk0] === 1; // set below, only when this row is Delayed
    fgt.forEach(function (r, i) {
      if (!eq(r.moKey, o.moKey) || o.moKey === '') return;
      const A = r.date;
      if (rdNum && isNum(A) && A <= RD && fgtOut[i][2] === '✓') bd += num0(r.qty);
      if (rdNum && isNum(A) && A === RD) fgtToday = true;
    });
    o.fgTransferred = bd; o.fgToTransfer = Math.max(0, o.plannedQty - bd);
    function latest(ci: 'delayReason' | 'action' | 'expectedDelivery') {
      let best: [number, Cell] | null = null;
      mof.forEach(function (r, i) {
        const A = r.date;
        if (o.moKey === '' || !eq(r.moKey, o.moKey) || !(rdNum && isNum(A) && A <= RD) || blank(r[ci]) || mofOut[i][1] !== '✓') return;
        if (best === null || A >= best[0]) best = [A, r[ci]]; // same date: the later row wins
      });
      return best === null ? '' : best[1];
    }
    o.delayReason = o.moKey === '' ? '' : latest('delayReason'); o.recoveryAction = o.moKey === '' ? '' : latest('action'); o.expectedTyped = o.moKey === '' ? '' : latest('expectedDelivery');
    mof.forEach(function (r) { const A = r.date; if (o.moKey !== '' && eq(r.moKey, o.moKey) && rdNum && isNum(A) && A === RD) mofToday = true; });
    // Delayed only when the weekly plan says so (Beda 07-12 09:24 / 11:22): TX = the weekly sheet in force (above); an MO that is
    // not in it is never delayed; LV / MB = their plan's month (end of month).
    const late = o.tab === 'TX' ? !!(o.week && rdNum && isNum(o.week.due) && RD > o.week.due && o.week.short) : (isNum(o.dueDate) && rdNum && RD > o.dueDate && o.done < o.plannedQty);
    const doneAll = o.tab === 'TX' ? minifs(o.key, 'Delivery', 'setsDayEnd') >= o.plannedQty : o.done >= o.plannedQty; // Beda 05-12 14:17: supplied (TX) / fully made (LV, MB) = finished
    o.status = o.plannedQty === 0 ? '' : ((o.fgToTransfer === 0 || doneAll) ? 'Completed' : ((late && !dupMO && o.planStatus !== 'Finished') ? 'Delayed' : 'In Progress'));
    if (o.status === 'Delayed' && mk0 !== '') moSeen[mk0] = 1;
    const bg = o.plannedQty === 0 ? '' : compAch(o);
    o.achievement = bg;
    o.achievementWeight = bg === '' ? 0 : bg * o.plannedQty; // for a line's achievement (qty-weighted average of its MOs)
    o.achievementGap = bg === '' ? '' : 1 - bg;
    o.remaining = Math.max(0, o.plannedQty - o.done);
    o.activeOnDay = o.finishedOnDay > 0 || (isNum(o.deliveredOnDay) && o.deliveredOnDay > 0) || fgtToday || mofToday;
    o.showOpen = o.plannedQty > 0 && (o.activeOnDay || (o.status !== 'Completed' && o.planStatus !== 'Finished'));
  });
  orders.forEach(function (o) {
    if (o.status !== 'Delayed') { o.expectedDelivery = ''; return; }
    if (isNum(o.expectedTyped)) { o.expectedDelivery = o.expectedTyped; return; }
    if (o.week && isNum(o.week.lastDay) && rdNum && o.week.lastDay >= RD) { o.expectedDelivery = o.week.lastDay; return; } // newest weekly sheet
    let q = 0; orders.forEach(function (p) { if (eq(p.lineLabel, o.lineLabel) && p.rank <= o.rank && !eq(p.status, 'Completed')) q += p.remaining; });
    const t = target(o.lineLabel);
    o.expectedDelivery = (t === null || !isNum(t) || t === 0 || !rdNum) ? '' : workdayIntl(RD, ceil(q / t), weekend);
  });
  // ---------- Details (Beda 08-12 13:08 + card 13:39, D160) ----------
  // One block per plan row (TX, MB, LV), to date (field AI, as the plan tabs): the MO, its FG as one code, each component +
  // stage of the plan (plan, done, left), the parts of a stage recorded by Parts # (pieces per unit, needed, done, left; the
  // loose pieces given as on the Pieces tab, pcsGot) and every Log row on it: placed on it, a part row whose unit is not
  // complete yet and goes to it, or a row that names the MO and counts nowhere. The plan tabs' MO and done cells and the
  // MO cells of the report tabs link to these rows (detLink); TX Bending = Cutting: its parts are listed under Cutting.
  const DET_R0 = 4;
  function detailsTab() {
    const W = 12, out: Grid = [], at: Record<string, number> = {}, ix: Record<string, { i: number; q: string | number }[]> = {};
    let last: number | null = null, fK = ''; // fK: hidden column M = MO key (the Excel Search and the MO card read them)
    function push(r: Cell[], c?: Cell) { out.push(padRow(r, W).concat([fK, c === undefined ? '' : c])); }
    function canC(v: Cell) { const s = lc(trimS(str(v))); return s === 'core frame' ? 'core' : s; }
    function addL(o: Order, i: number, q: string | number) { const k = o.key, a = (ix[k] = ix[k] || []); if (!a.some(function (x) { return x.i === i; })) a.push({ i: i, q: q }); }
    log.forEach(function (r, i) {
      if (!isNum(r.qty)) return;
      if (isNum(r.date) && (last === null || r.date > last)) last = r.date;
      const g = placedRow[i], on = g && g.byOrder && g.byOrder.length;
      if (on) g!.byOrder!.forEach(function (x) { addL(x[0], i, x[1]); });
      if (pendO[i]) addL(pendO[i], i, 'unit not complete yet');
      if (!on && !pendO[i] && logX[i].order) addL(logX[i].order, i, '');
    });
    const cs: Record<string, OrderStage[]> = {}; calc.forEach(function (c) { (cs[c.order.key] = cs[c.order.key] || []).push(c); });
    const got = pcsGot(1e12, 'pcsToDate'); let nMO = 0;
    function cellOf(c: OrderStage): Cell { const P = PLAN[c.order.tab], g = planOut[c.order.tab].grid[c.order.rowIdx - 3]; return g ? g[(c.planCol as number) - P.doneFrom] : ''; }
    [['TX', 'TRANSFORMERS'], ['MB', 'METER BOXES'], ['LV', 'LV PANELS / USS']].forEach(function (ln) {
      const os = orders.filter(function (o) { return o.tab === ln[0] && cs[o.key]; }); if (!os.length) return;
      fK = '';
      if (out.length) push(['E']);
      push(['S', ln[1] + '  ·  ' + fmtInt(os.length) + ' MOs']);
      os.forEach(function (o) {
        nMO++; at[lc(o.key)] = DET_R0 + out.length; fK = lc(o.key);
        const mon = isNum(o.planMonth) ? monthLabel(o.planMonth) : str(o.planMonth);
        push(['M', o.mo || ('SOI ' + str(o.soi)), blank(o.soi) ? '' : 'SOI ' + str(o.soi), fgBom(o), mon, 'Plan qty ' + fmtInt(o.plannedQty), str(o.status), str(o.product)]); // H: kVA · rating (TX) / product (D202: the MO popup)
        push(['H', 'Component', 'Stage', 'Plan', 'Done', 'Left', 'Part #', 'Part  ·  KEY = makes the unit', 'Pcs / unit', 'Needed pcs', 'Done pcs', 'Left pcs']);
        const list = cs[o.key].filter(function (c) { const v = cellOf(c); return isNum(c.planCol) && isNum(c.qty) && v !== '-' && v !== 'OSP'; }), cOrd: string[] = [];
        list.forEach(function (c) { if (cOrd.indexOf(str(c.part)) < 0) cOrd.push(str(c.part)); });
        list.sort(function (a, b) { return cOrd.indexOf(str(a.part)) - cOrd.indexOf(str(b.part)) || STAGE_ORDER.indexOf(str(a.stage)) - STAGE_ORDER.indexOf(str(b.stage)); });
        const full: Record<string, boolean> = {}; cOrd.forEach(function (g) { const cg = list.filter(function (c) { return eq(c.part, g); }); full[lc(g)] = cg.length > 1 && cg.every(function (c) { return N(c.pcsToDate) >= c.qty && c.qty === cg[0].qty; }); });
        list.forEach(function (c) {
          const k = lc(o.key + '|' + str(c.part)), one = full[lc(str(c.part))];
          if (one && k in at) { at[lc(o.key + '|' + str(c.part) + '|' + str(c.stage))] = at[k]; return; } // a component done at every stage: one row
          if (!(k in at)) at[k] = DET_R0 + out.length;
          at[lc(o.key + '|' + str(c.part) + '|' + str(c.stage))] = DET_R0 + out.length;
          if (one) { push(['C', str(c.part), 'All stages done', c.qty, c.qty, 0], canC(c.part)); return; }
          const done = N(c.pcsToDate), units = Math.min(done, c.qty);
          push(['C', str(c.part), str(c.stage), c.qty, done, Math.max(c.qty - done, 0)], canC(c.part));
          if (o.tab === 'TX' && eq(c.stage, 'Bending')) return; // TX Bending = Cutting (D148): the parts are under Cutting
          const g = got[lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part)];
          const map = g ? g.map : (o.tab === 'TX' && eq(c.stage, 'Cutting') && units < c.qty ? pmap[lc(str(col(o.row, PLAN.TX.bom)) + '|' + str(c.part))] : null);
          if (!map) return;
          Object.keys(map).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
            const p = map[n].pcs, need = c.qty * p, d = pcsDone(c, map, n, units, g ? g.loose[n] : 0, 1e12);
            push(['D', '', '', '', '', '', g && g.conv ? '' : n, g && g.conv ? str(c.part) : (map[n].name || legName[lc(str(c.part) + '|' + n)] || '') + keyMark(map, n), p, need, d, need - d], canC(c.part));
          });
        });
        const ls = (ix[o.key] || []).slice().sort(function (a, b) {
          const x = log[a.i], y = log[b.i]; return (N(x.date) - N(y.date)) || ((eq(x.shift, 'Night') ? 1 : 0) - (eq(y.shift, 'Night') ? 1 : 0)) || a.i - b.i;
        });
        if (ls.length) {
          push(['L', 'Date', 'Shift', 'Stage', 'Machine', 'Component', 'Parts #', 'Qty on paper', 'On this MO', 'Log row']); // no paper notes on the report (Beda 09-12 05:04)
          ls.forEach(function (x) {
            const r = log[x.i];
            push(['R', isNum(r.date) ? fmtDMY(r.date) : str(r.date), str(r.shift), r.press ? 'Pressing' : str(r.stage), str(r.machine), str(r.part), str(r.partsNo), r.qty,
              x.q === '' ? str(logIJ[x.i][2] || '') : x.q, x.i + 2], canC(r.part));
          });
        } else push(['N', 'No Log row on this MO yet']);
      });
    });
    const top = 'To date' + (last !== null ? ' (last record ' + fmtDMY(last) + ')' : '') + '   ·   ' + fmtInt(nMO) + ' MOs on the plans   ·   tap an MO or a number on a plan or report tab to come here';
    return { rows: out, at: at, top: top };
  }
  const detOut = detailsTab();
  function detRow(o: Order, g?: Cell, f?: Cell): number | undefined { return detOut.at[lc(o.key + (g === undefined ? '' : '|' + str(g) + (f === undefined ? '' : '|' + str(f))))]; }
  function detF(row: number, v: Cell) { // a link to a Details row; a number stays a number
    const t = isNum(v) ? String(v) : '"' + str(v).replace(/"/g, '""').replace(/\n/g, '"&CHAR(10)&"') + '"';
    const tag = detOut.rows[row - 4] && detOut.rows[row - 4][0];
    return '=HYPERLINK("' + linkAt(DET_GID, row, blockEnd(detOut.rows, row, tag === 'M' ? ['M', 'S'] : ['C', 'M', 'S', 'N', 'L', 'H'])) + '",' + t + ')'; // an MO: its whole page; a component: its lines
  }
  function detLink(o: Order | null | undefined, v: Cell, g?: Cell, f?: Cell): Cell { const r = o && !blank(v) ? detRow(o, g, f) : null; return r && typeof v === 'string' && v.indexOf('=') !== 0 ? detF(r, v) : v; } // report tabs: text links only (rsLinkText_)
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
  // every MO's figures, one row each (the old Orders grid): Change history's moved MOs read it (lib/tracking/recordingLog.ts)
  const ordersGrid: Grid = orders.map(function (o) {
    return [o.key, o.lineLabel, o.project, o.soi, o.mo, o.moKey, o.product, o.fgCode, o.plannedQty, o.planMonth, o.dueDate, o.planStatus, o.done, o.finishedDayShift, o.finishedNightShift, o.finishedOnDay, o.area, o.deliveredOnDay, o.deliveredToDate, o.fgTransferred, o.fgToTransfer, o.status, o.achievement, o.achievementGap, o.remaining, o.rank, o.delayReason, o.recoveryAction, o.expectedTyped, o.expectedDelivery, o.activeOnDay, o.showOpen, o.looseParts, o.loosePieces];
  });

  // ---------- aggregates used by reports ----------
  function onLine(o: Order, ls: Cell[]) { return ls.some(function (l) { return eq(o.lineLabel, l); }); }
  // MSCOPE: the Dashboard month view counts only the MOs planned in that month (Beda 07-12 11:12, D120); null = every MO
  let MSCOPE: MonthScope | null = null;
  function inScope(o: Order) { return !MSCOPE || MSCOPE.keys[lc(o.key)] === 1; }
  function so(f: keyof Order, ls: Cell[], pred?: (o: Order) => boolean) { let s = 0; orders.forEach(function (o) { const v = o[f]; if (onLine(o, ls) && inScope(o) && (!pred || pred(o)) && isNum(v)) s += v; }); return s; }
  function co(ls: Cell[], pred: (o: Order) => boolean) { let n = 0; orders.forEach(function (o) { if (onLine(o, ls) && inScope(o) && pred(o)) n++; }); return n; }
  // cp / hasLS run thousands of times per report: sums are indexed once per field (calc is final by here; same "=" rules as eq)
  function ek(x: Cell) { return isNum(x) ? 'n' + x : 't' + lc(str(x)); }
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
  function tgtOrBlank(l: Cell) { const t = target(l); return t === null ? '' : t; }
  // One shade per group, alternating (Beda 07-12 12:30: the rows of one project / MO read as one block): every second group
  // carries its row tags in lower case. Tag tests are case-blind in the sheet and in the file ('P' = 'p'); only the band
  // colour rule reads the case. starts(row): true = a new group, false = same group, undefined = not a list row.
  function bandRows<T extends Cell[]>(rows: T[], starts: (r: T) => boolean | undefined) {
    let band = 0;
    rows.forEach(function (r) { const g = starts(r); if (g === undefined) return; if (g) band++; if (band % 2 === 0) r[0] = str(r[0]).toLowerCase(); });
    return rows;
  }
  function bandPQ(r: Cell[]) { return r[0] === 'P' ? true : (r[0] === 'Q' ? false : undefined); } // P = a group's first row, Q = its next rows

  // ---------- Daily Report ----------
  const drTop = { F2: 0, J2: '' };
  if (rdNum) {
    log.forEach(function (r, i) { if (eq(r.date, RD) && logIJ[i][0].charAt(0) === '⚠') drTop.F2++; });
    fgt.forEach(function (r, i) { if (eq(r.date, RD) && fgtOut[i][2].charAt(0) === '⚠') drTop.F2++; });
    mof.forEach(function (r, i) { if (eq(r.date, RD) && mofOut[i][1].charAt(0) === '⚠') drTop.F2++; });
  }
  drTop.J2 = inp.mtrError ? 'Not linked yet' : 'Linked · last MTR ' + fmtDMY(mtrMax === null ? 0 : mtrMax);
  const summary: Cell[][] = [];
  ['TX', 'USS', 'PSS', 'MB'].forEach(function (l) {
    const ls = [l];
    const G = so('plannedQty', ls), H = so('done', ls), I = G === 0 ? '' : Math.min(1, so('achievementWeight', ls) / G);
    const K = so('finishedDayShift', ls), L = so('finishedNightShift', ls), Nt = tgtOrBlank(l);
    summary.push([co(ls, function (o) { return o.plannedQty > 0 && o.status !== 'Completed'; }), co(ls, function (o) { return o.status === 'Completed'; }),
      co(ls, function (o) { return o.status === 'In Progress'; }), co(ls, function (o) { return o.status === 'Delayed'; }), G, H, I, I === '' ? '' : 1 - I,
      K, L, K + L, Nt, N(Nt) === 0 ? '' : (K + L) / N(Nt), so('deliveredOnDay', ls), so('deliveredToDate', ls)]);
  });
  const tot = [0, 1, 2, 3, 4, 5].map(function (i) { return summary.reduce(function (s, r) { return s + N(r[i]); }, 0); });
  const Ti = tot[4] === 0 ? '' : Math.min(1, tot[5] / tot[4]);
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
  const SHT = SHF ? '  ·  ' + SHF.toUpperCase() + ' SHIFT' : '';
  function qSh(q: number[]) { return SHI.reduce(function (a, i) { return a + (q[i] || 0); }, 0); } // pieces of the chosen shift(s)
  // Part-level pieces of the day that made no whole unit go, as '+ N pcs', on the first MO of their bucket (Beda 06-12)
  function ppMO(x: PartsProgress): Order | undefined { // the MO a part-level bucket's loose pieces go on: its pinned MO, else the first MO that still needs this stage of the part (oldest first, like the allocation)
    const cand = x.key ? orders.filter(function (m) { return lc(m.key) === x.key; })
      : orders.filter(function (m) { return eq(m.fgCode, x.fg) && (blank(x.model) || m.tab !== 'TX' || eq(trimS(col(m.row, PLAN.TX.bom)), x.model)); });
    return cand.filter(function (m) {
      return (calcByKey[lc(m.key)] || []).some(function (c) { return eq(c.stage, x.stage) && eq(c.part, x.part) && isNum(c.qty) && c.pcsDayEnd < c.qty; });
    })[0] || cand[0];
  }
  let pieceMO: Record<string, true> | null = null, pieceLeft: Record<string, PartsProgress['left']> = {}; // MOs with loose pieces of the day; their pieces per MO | stage | part
  function piecesOn(o: Order): boolean;
  function piecesOn(o: Order, s: Cell, p: Cell): PartsProgress['left'] | undefined;
  function piecesOn(o: Order, s?: Cell, p?: Cell): boolean | PartsProgress['left'] | undefined {
    if (!pieceMO) {
      const mos: Record<string, true> = (pieceMO = {}), left: Record<string, PartsProgress['left']> = (pieceLeft = {});
      partsProgress().forEach(function (x) {
        if (!qSh(x.q) || !x.leftPcs) return;
        const m = ppMO(x);
        if (m) { const pk = lc(m.key + '|' + x.stage + '|' + x.part); left[pk] = (left[pk] || []).concat(x.left); mos[lc(m.key)] = true; }
      });
    }
    return s === undefined ? pieceMO[lc(o.key)] === true : pieceLeft[lc(o.key + '|' + s + '|' + p)];
  }
  function workedToday(o: Order) { return o.activeOnDay === true || o.loosePieces > 0 || piecesOn(o); }
  function cell(o: Order, s: Cell, p: Cell, f: CalcNum) { // pieces of one MO / stage / part; '-' when the MO does not need it
    const rows = (calcByKey[lc(o.key)] || []).filter(function (c) { return eq(c.stage, s) && eq(c.part, p); });
    if (!rows.length) return '-';
    const v = rows.reduce(function (a, c) { return a + c[f]; }, 0);
    return v === 0 ? '' : v;
  }
  function moHead(o: Order): [number, number, Cell] { // Required, sets done to date, achievement (Beda 05-12 11:27: only these three)
    return [o.plannedQty, o.done, pctTxt(o.achievement)];
  }
  function fgBom(o: Order) { return fgBomS(o.fgCode, o.tab === 'TX' ? col(o.row, PLAN.TX.bom) : ''); }
  function fgBomS(fgCell: Cell, bomCell: Cell) { // one code: FG-12007 + BOM 12007E17M15 -> FG-12007E17M15 (Beda 05-12; every report tab, Beda 16:23)
    const fg = str(fgCell), bom = trimS(bomCell);
    if (blank(bom) || eq(bom, fg)) return fg;
    const m = fg.match(/^(.*?)(\d+)$/);
    return m && bom.indexOf(m[2]) === 0 ? m[1] + bom : fg + '  ·  ' + bom;
  }
  function pctTxt(x: Cell) { return isNum(x) ? Math.round(x * 100) + '%' : x; } // text, so the column needs no % format (attendance shares it)
  const HEAD6 = ['Required', 'Done', 'Achieved'];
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
        const t = stages.map(function (s, i): Cell {
          const v = cell(o, s, p, TF); if (isNum(v)) tot[i] += v;
          const lp = piecesOn(o, s, p);
          return lp ? pcsLink(pcsCell(v, lp), ls[0], s, p, o.key) : v;
        });
        const d = stages.map(function (s) { return cell(o, s, p, 'pcsDayEnd'); });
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
  function attSection(title: string, area: string) {
    const depts: Cell[] = []; lists.forEach(function (l) { if (!blank(l.dept) && eq(l.deptArea, area)) depts.push(l.dept); });
    const out: Grid = [['S', title + SHT], ['H', 'Department', 'Total', 'Present', 'Absent', 'Vacation', 'Rental', 'Overtime', 'Leadman']];
    const tot = [0, 0, 0, 0, 0, 0, 0];
    depts.forEach(function (d) {
      const v = [0, 0, 0, 0, 0, 0]; // present, absent, vacation, rental, overtime, leadman
      I.att.forEach(function (r) {
        if (!rdNum || !eq(r.date, RD) || !eq(r.dept, d) || (SHF && !eq(r.shift, SHF))) return;
        ATT_HEADS.forEach(function (h, j) { v[j] += num0(r[h]); });
      });
      const row = [v[0] + v[1] + v[2]].concat(v);
      row.forEach(function (x, j) { tot[j] += x; });
      out.push((['A', d] as Cell[]).concat(row));
    });
    out.push((['Z', 'Total'] as Cell[]).concat(tot));
    return out;
  }
  function mtrTab() { // own report tab (Beda 05-12 16:56): first row of a project P, other rows Q, total Z
    const sec = mtrSection();
    let rows: Grid = sec.slice(1).map(function (r) { return r[0] === 'A' ? ([r[1] ? 'P' : 'Q'] as Cell[]).concat(r.slice(1)) : r; });
    // summary cards on top (Beda 05-12 18:46): total pieces, MTRs, then pieces per product; 2 rows x 9 cards over B:J (K1 label, K2 value; Beda 07-12 13:34: one card per column, all the same width)
    const byP: Sums = {}, nameP: Record<string, string> = {}, ms: Record<string, 1> = {};
    let tq = 0;
    if (rdNum) I.mtr.forEach(function (m) {
      const q7 = m.qty; if (!eq(m.date, RD) || !isNum(q7)) return;
      const nm = trimS(m.item), k = lc(nm); if (!k) return;
      if (!nameP[k]) nameP[k] = nm.toLowerCase().replace(/(^|[\s&\/-])([a-z])/g, function (x: string, a: string, b: string) { return a + b.toUpperCase(); });
      byP[k] = (byP[k] || 0) + q7; tq += q7; ms[str(m.mtrNo)] = 1;
    });
    let cards: Cell[][] = ([['Pieces supplied', tq], ['MTRs', Object.keys(ms).length]] as Cell[][]).concat(stableSort(Object.keys(byP).map(function (k) { const j = ['core frame', 'top cover', 'tank', 'cable box', 'mono box', 'arrester bracket', 'fins'].indexOf(k); return [nameP[k], byP[k], j < 0 ? 99 : j] as Cell[]; }), [[2, true], [1, false], [0, true]]).map(function (x) { return x.slice(0, 2); }));
    if (cards.length > 18) { const oth = cards.slice(17).reduce(function (a, c) { return a + N(c[1]); }, 0); cards = cards.slice(0, 17).concat([['Other', oth]]); }
    const K: Grid = [];
    [0, 9].forEach(function (o) { const c = cards.slice(o, o + 9); K.push((['K1'] as Cell[]).concat(c.map(function (x) { return x[0]; })), (['K2'] as Cell[]).concat(c.map(function (x) { return x[1]; })), ['E']); });
    let soiPrev: string; // weekly plan vs supplied: one shade per project
    const zs = rows.filter(function (r) { return r[0] === 'Z' && /projects/.test(str(r[1])); }), z = zs[zs.length - 1]; // the total of the supplied list
    rows = K.concat(bandRows(mtrPlanVsSupplied(), function (r) { if (r[0] !== 'G') return undefined; const k = r[1] + '|' + r[2] + '|' + r[3], nw = k !== soiPrev; soiPrev = k; return nw; }), bandRows(rows, bandPQ), SHOW_REVIEW ? mtrReview() : []);
    return { top: z ? z.slice(1, 5).join('   ·   ') + ' pieces supplied' : 'MTR sheet not linked yet', rows: rows };
  }
  // Weekly plan vs supplied (Beda 06-12 13:36, rebuilt 07-12 11:23, D123): the weekly sheet in force on the report day (W49),
  // from its Saturday to the report day, per project + component: due by the day = the balance it carries from earlier
  // weeks + its oven days up to the report day (oven day = the day the component is supplied), against the MTR lines of
  // the same days. Only plan components count (MTR products mapped in Lists Z:AA); accessories stay in the supplied list
  // below. A line on several projects ('S1 & S2') fills them in order. Supplied but not in the sheet = 'Not in W49'.
  function mtrPlanVsSupplied() {
    const WC = WCOMP, CN = SOI_NAME, WG: Record<string, 1> = { core: 1, 'top cover': 1, tank: 1, 'cable box': 1 };
    if (!rdNum) return [] as Grid;
    if (wkCur === null) return [['S', 'WEEKLY PLAN vs SUPPLIED   ·   no weekly sheet for this day'], ['E']];
    // RULE 3: one row per project + BoM + component, and a supply line counts on the row of its model (MSN)
    const plan: Record<string, WeekSlot> = {}, keys: string[] = [], bySG: Record<string, WeekSlot[]> = {}, wkBoms: Record<string, string[]> = {};
    function slot(r: WeeklyPlanLine, g: string): WeekSlot {
      const soi = trimS(r.soi), po = findMO(r.mo), bom = po && po.bom ? po.bom : trimS(r.bom); // the monthly plan's BoM wins over the weekly sheet's (source priority, Beda 05-12), as in mtrFill
      const k = lc(soi + '|' + g + '|' + bom); let x = plan[k];
      if (!x) {
        x = plan[k] = { soi: soi, g: g, mo: [], bom: [bom], q: 0, later: 0, got: 0, days: [], bal: [] }; keys.push(k);
        (bySG[lc(soi + '|' + g)] = bySG[lc(soi + '|' + g)] || []).push(x);
        const wb = (wkBoms[lc(soi)] = wkBoms[lc(soi)] || []); if (wb.indexOf(lc(bom)) < 0) wb.push(lc(bom));
      }
      if (x.mo.indexOf(str(r.mo)) < 0) x.mo.push(str(r.mo));
      return x;
    }
    function slotsOf(soi: string, g: Cell, msn: Cell): WeekSlot[] { // the rows a supply line of this project may fill: its model's row, else the project's rows in order
      const all = bySG[lc(soi + '|' + g)] || [], mb = msnBom(msn, soiBoms[lc(soi)] || wkBoms[lc(soi)]); // the same BoM the plan cells count the line on
      return mb.bom ? all.filter(function (x) { return lc(x.bom[0]) === mb.bom; }) : all;
    }
    I.weekly.forEach(function (r) {
      if (r.week !== wkCur || !trimS(r.soi)) return;
      const c = str(r.component).toUpperCase(), d = r.day, q = num0(r.qty);
      if (isNum(d) && WC[c]) {
        const x = slot(r, WC[c]);
        if (d <= RD) x.q += q; else x.later += q;
        if (x.days.indexOf(d) < 0) x.days.push(d);
      } else if (!isNum(d)) {
        const bp = balParse(r.remark, q); if (!bp) return;
        Object.keys(bp.comp).forEach(function (cc) { const y = slot(r, WC[cc]); y.q += bp.comp[cc]; if (bp.from && y.bal.indexOf(bp.from) < 0) y.bal.push(bp.from); });
      }
    });
    const extra: Record<string, { soi: string; g: string; bom: string; q: number }> = {}, ekeys: string[] = [];
    I.mtr.forEach(function (m) {
      const md = m.date, q7 = m.qty; if (!isNum(md) || md < wkCurStart! || md > RD || !isNum(q7)) return;
      const g = mtrMap[lc(trimS(m.item))]; if (g === undefined || blank(g) || !WG[lc(str(g))]) return; // the weekly plan has CF / TC / TN / CB only
      let left = q7;
      const soi0 = trimS(m.soi);
      let xs: WeekSlot[] = []; (bySG[lc(soi0 + '|' + g)] ? [soi0] : soi0.split(/\s*[&,\/]\s*/)).forEach(function (z) { xs = xs.concat(slotsOf(trimS(z), g, m.msn)); });
      xs.forEach(function (x) { if (left <= 0) return; const t = Math.min(left, Math.max(0, x.q - x.got)); x.got += t; left -= t; });
      if (left > 0) { // over what is due by the day, or not in the sheet: on the first project that has it, else as written
        const x0 = xs[0];
        if (x0) { x0.got += left; return; }
        const k = lc(soi0 + '|' + g); if (!extra[k]) { extra[k] = { soi: soi0, g: str(g), bom: trimS(m.msn), q: 0 }; ekeys.push(k); } extra[k].q += left;
      }
    });
    // One row per MO (Beda 09-12 05:06, card: 'a row per MO, the products as columns'): SOI | MO | BOM | supplied / due per
    // product (Core Frame, Top Cover, Tank, Cable Box) | gap | status | days due in the week; MOs behind first (largest gap)
    const WGC = ['Core', 'Top Cover', 'Tank', 'Cable Box'], mos: Record<string, WeekMORow> = {}, mkeys: string[] = [];
    keys.forEach(function (k) {
      const x = plan[k]; if (!(x.q > 0 || x.got > 0)) return;
      const mk = lc(x.soi + '|' + x.bom[0]);
      let m = mos[mk];
      if (!m) { m = mos[mk] = { soi: x.soi, mo: [], bom: x.bom[0], c: {}, q: 0, got: 0, days: [], bal: [] }; mkeys.push(mk); }
      x.mo.forEach(function (v) { if (m.mo.indexOf(v) < 0) m.mo.push(v); });
      const c = m.c[x.g] = m.c[x.g] || { q: 0, got: 0 }; c.q += x.q; c.got += x.got; m.q += x.q; m.got += x.got;
      x.days.forEach(function (d) { if (m.days.indexOf(d) < 0) m.days.push(d); }); x.bal.forEach(function (b) { if (m.bal.indexOf(b) < 0) m.bal.push(b); });
    });
    ekeys.forEach(function (k) {
      const x = extra[k], mk = lc(x.soi + '|' + x.bom + '|x');
      let m = mos[mk];
      if (!m) { m = mos[mk] = { soi: x.soi, mo: [], bom: x.bom, c: {}, q: 0, got: 0, days: [], bal: [], extra: true }; mkeys.push(mk); }
      const c = m.c[x.g] = m.c[x.g] || { q: 0, got: 0 }; c.got += x.q; m.got += x.q;
    });
    const tc: Record<string, { q: number; got: number }> = {}, rowsG: [Cell[], number, string, string][] = [];
    let tp = 0, ts = 0, tg = 0, nBehind = 0;
    mkeys.forEach(function (mk) {
      const m = mos[mk], short = m.extra ? false : WGC.some(function (g) { const c = m.c[g]; return c && c.got < c.q; });
      const st = m.extra ? 'Not in W' + wkCur : m.q === 0 ? 'Early' : !m.got ? 'Not supplied' : short ? 'Short' : m.got > m.q ? 'More than planned' : 'On plan';
      if (st === 'Not supplied' || st === 'Short') nBehind++;
      // gap: what the MO still misses (a product supplied over its due does not cover another one), else what is over
      const miss = WGC.reduce(function (t, g) { const c = m.c[g]; return t + (c ? Math.max(0, c.q - c.got) : 0); }, 0), gap = miss ? -miss : m.got - m.q;
      tp += m.q; ts += m.got; tg += gap;
      const cells = WGC.map(function (g) { const c = m.c[g]; if (!c) return ''; const t = tc[g] = tc[g] || { q: 0, got: 0 }; t.q += c.q; t.got += c.got; return fmtInt(c.got) + ' / ' + fmtInt(c.q); });
      const inw = (m.bal.length ? ['Balance from ' + m.bal.join(', ')] : []).concat(m.days.length ? [m.days.sort(function (p: number, q: number) { return p - q; }).map(function (d: number) { return DWD[ymd(d)[3]] + ' ' + pad2(ymd(d)[2]); }).join(', ')] : []).join('  ·  ');
      rowsG.push([(['G', m.soi, m.mo[0] ? m.mo[0] + (m.mo.length > 1 ? '  +' + (m.mo.length - 1) : '') : '', m.bom] as Cell[]).concat(cells, [gap, st, inw]), gap, m.soi, m.bom]);
    });
    const out: Grid = [['S', 'WEEK ' + wkCur + ' PLAN vs SUPPLIED   ·   ' + fmtDM(wkCurStart!) + ' to ' + fmtDM(RD) + '   ·   ' + fmtInt(mkeys.length) + ' MOs   ·   ' + fmtInt(nBehind) + ' behind   ·   due ' + fmtInt(tp) + '   ·   supplied ' + fmtInt(ts) + '   ·   gap ' + fmtInt(tg)],
      (['H', 'SOI (project)', 'MO', 'BOM'] as Cell[]).concat(WGC.map(function (g) { return (CN[g] || g) + '  (supplied / due)'; }), ['Gap', 'Status', 'Due in W' + wkCur])];
    stableSort(rowsG, [[1, true], [2, true], [3, true]]).forEach(function (a) { out.push(a[0]); });
    out.push((['Z', 'Total', '', ''] as Cell[]).concat(WGC.map(function (g) { const t = tc[g]; return t ? fmtInt(t.got) + ' / ' + fmtInt(t.q) : ''; }), [tg, '', '']));
    out.push(['E']);
    return out;
  }
  // RULE 3 review block (same idea as FOR REVIEW on the Delayed MOs tab): the supply lines to the report day whose model
  // (MSN) is not a BoM of their project, newest first, and the supply over what the MOs of a model need
  const SHOW_REVIEW = false; // Beda 08-12 06:02 (D149): the FOR REVIEW tables (MTR tab, Delayed MOs tab) are not shown on the report; the Log columns keep each row's 'not placed'
  const MTR_REV_MAX = 60, MTR_NAME: Record<string, string> = { Core: 'Core Frame' }; // product names as on the MTR tab's tiles
  function mtrReview() {
    const lines = stableSort(mtrRev.map(function (x) { return [x, x.d, x.soi] as const; }), [[1, false], [2, true]]).map(function (a) { return a[0]; });
    const over = mtrOver.map(function (x): Cell[] { const p = x.aa.split('|'); return ['R', p[0], '', MTR_NAME[p[1]] || p[1], x.q, '', x.bom ? bomName[x.bom] || x.bom : '', 'not counted', '', 'no MO in the plan needs it']; });
    if (!lines.length && !over.length) return [] as Grid;
    // short texts: in the Excel file a title cannot spill over its neighbours (xlFit_), so the counts come first
    const out: Grid = [['E'], ['S', 'FOR REVIEW  ·  MODEL ON MTR'],
      ['N', lines.length + ' line' + (lines.length === 1 ? '' : 's') + '  ·  ' + over.length + ' over need   ·   MTR lines ' + fmtDM(REV_FROM!) + ' to ' + fmtDM(RD) + ' whose model (MSN) is not a BoM of their project, and supply since ' + fmtDM(TRACK_START) + ' that no MO in the plan needs'],
      ['H', 'SOI (project)', 'MTR #', 'Product', 'Qty', 'Date', 'MSN on the line', 'Counted on', '', 'Why']];
    lines.slice(0, MTR_REV_MAX).forEach(function (x) {
      out.push(['R', x.soi, x.mtr, MTR_NAME[x.part] || x.part, x.q, fmtDMY(x.d), x.msn, x.bom ? bomName[x.bom] || x.bom : 'project MOs in order', '',
        x.flag === 'typo' ? 'MSN one character off' : (x.bom ? 'MSN not in plan · only BoM' : (x.msn ? 'MSN not in plan · MO order' : 'no MSN on the line · MO order'))]);
    });
    if (lines.length > MTR_REV_MAX) out.push(['N', '… ' + (lines.length - MTR_REV_MAX) + ' older lines']);
    return out.concat(over);
  }
  function mtrSection() { // MTRs supplied to Industrial Area 2 on the report date, by project (SOI), every detail of the MTR sheet (Beda 05-12)
    const out: Grid = [['S', 'SUPPLIED TO INDUSTRIAL AREA 2'],
      // MTR status: the MTR sheet's 'Ready' is shown as 'Closed' (Beda 07-12 05:45)
      ['H', 'SOI (project)', 'MTR #', 'Product', 'Qty', 'MTR status', 'MSN / design', 'MO', 'Product code', 'Supplied before']];
    let rows: Grid = [], q = 0;
    const mtrs: Record<string, 1> = {}, soiMO: Record<string, string> = {}, soiQty: Sums = {}; // MO from the TX plan when the MTR sheet leaves it blank
    orders.forEach(function (o) { if (o.tab === 'TX' && !blank(o.soi)) { soiMO[lc(trimS(o.soi))] = o.mo; soiQty[lc(trimS(o.soi))] = (soiQty[lc(trimS(o.soi))] || 0) + N(o.plannedQty); } });
    // Beda 05-12 20:52: say when the same project + product was already supplied on an earlier day (date x qty, newest first);
    // 'in full' when those earlier lines already reach the project's planned qty
    const before: Record<string, { t: number; d: Record<number, number> }> = {};
    if (rdNum) I.mtr.forEach(function (m) {
      const d0 = m.date, q7 = m.qty; if (!isNum(d0) || d0 >= RD || !isNum(q7)) return;
      const k = lc(trimS(m.soi) + '|' + trimS(m.item)), b = (before[k] = before[k] || { t: 0, d: {} });
      b.t += q7; b.d[d0] = (b.d[d0] || 0) + q7;
    });
    function beforeTxt(soi: Cell, prod: Cell) {
      const b = before[lc(soi + '|' + prod)]; if (!b) return '';
      const ds = Object.keys(b.d).map(Number).sort(function (a, c) { return c - a; }), qn = soiQty[lc(soi)];
      const t = ds.slice(0, 3).map(function (d) { return fmtDM(d) + ' ×' + fmtInt(b.d[d]); }).join(', ') + (ds.length > 3 ? ' …' : '');
      return (qn && mtrMap[lc(prod)] && b.t >= qn ? 'In full before: ' : '') + t; // only products that are one per unit (plan components)
    }
    if (rdNum) I.mtr.forEach(function (m) {
      if (!eq(m.date, RD)) return;
      rows.push([trimS(m.soi), trimS(m.mtrNo), trimS(m.item), m.qty, /^ready$/i.test(trimS(m.status)) ? 'Closed' : trimS(m.status), trimS(m.msn), blank(m.mo) ? (soiMO[lc(trimS(m.soi))] || '') : trimS(m.mo), trimS(m.partCode), beforeTxt(trimS(m.soi), trimS(m.item))]);
      q += num0(m.qty); mtrs[str(m.mtrNo)] = 1;
    });
    rows = stableSort(rows, [[0, true], [1, true]]);
    let prev: Cell | null = null;
    rows.forEach(function (r) { out.push((['A', r[0] === prev ? '' : r[0]] as Cell[]).concat(r.slice(1))); prev = r[0]; });
    if (inp.mtrError) out.push(['N', 'MTR sheet not linked yet']);
    else { // no note lines (Beda 05-12 16:08): an empty day just shows a zero total
      const soi: Record<string, 1> = {}; rows.forEach(function (r) { soi[lc(r[0])] = 1; });
      out.push(['Z', 'Total  ·  ' + Object.keys(soi).length + ' projects', Object.keys(mtrs).length + ' MTRs', rows.length + ' lines', q]);
    }
    return out;
  }
  function deptSection() { // TX: what each department finished on the report day, whole components, vs the daily target per item
    const items = ['Core', 'Top Cover', 'Tank', 'Cable Box', 'Mono Box', 'Arrester Bracket', 'Fins'], tg = tgtOrBlank('TX');
    const out: Grid = [['S', 'TRANSFORMERS  ·  DEPARTMENTS' + SHT],
      (['H', 'Department'] as Cell[]).concat(items.map(function (p) { return p === 'Core' ? 'Core Frame' : p; }), ['Target / day', 'Achieved'])];
    const mtrDay: Sums = {}; // Delivery = what the MTR sheet shows supplied to Area 2 on the report date (Beda 05-12)
    if (rdNum) I.mtr.forEach(function (m) { const pt = mtrMap[lc(trimS(m.item))], q7 = m.qty; if (eq(m.date, RD) && !blank(pt) && pt !== undefined && isNum(q7)) mtrDay[lc(pt)] = (mtrDay[lc(pt)] || 0) + q7; });
    const shotQ: Sums = {}; // shot blasting: whole components (pieces when Parts # given) on the report day; no plan column
    log.forEach(function (r, i) {
      if (!logX[i].shot || !isOk(i) || !rdNum || r.date !== RD || !isNum(r.qty) || !eq(logIJ[i][1], 'TX') || (SHF && !eq(r.shift, SHF))) return;
      const k = lc(str(r.part)) + (logX[i].partNos.length ? '|p' : '|u'); shotQ[k] = (shotQ[k] || 0) + N(r.qty) * Math.max(logX[i].partNos.length, 1);
    });
    STAGES.slice(0, 3).concat([SHOT], STAGES.slice(3)).forEach(function (s) {
      let done = 0, need = 0;
      const v = items.map(function (p): Cell {
        if (s === SHOT) {
          if (!combos[lc('TX|Welding|' + p)] || p === 'Fins') return '-';
          const u = shotQ[lc(p) + '|u'] || 0, pc = shotQ[lc(p) + '|p'] || 0; done += Math.min(u, N(tg) || u); need += N(tg);
          return srcDept(['TX'], s, p, p === 'Core' ? 'Core Frame' : p, pc ? pcsCell(u, [{ q: pc, nm: '' }]) : u, true);
        }
        if (!combos[lc('TX|' + s + '|' + p)]) return '-';
        const q = s === 'Delivery' ? (mtrDay[lc(p)] || 0) : lineShift('TX', s, p, SHF || '*'); done += Math.min(q, N(tg) || q); need += N(tg);
        if (s === 'Delivery') { return srcDelivery(p, p === 'Core' ? 'Core Frame' : p, q); }
        let lefts: PartsProgress['left'] = []; partsProgress().forEach(function (x) { if (x.line === 'TX' && qSh(x.q) > 0 && eq(x.stage, s) && eq(x.part, p)) lefts = lefts.concat(x.left); });
        return srcDept(['TX'], s, p, p === 'Core' ? 'Core Frame' : p, pcsCell(q, lefts)); // units + pieces that made no whole unit; the cell links to its records (D202)
      });
      out.push((['K', s] as Cell[]).concat(v, [tg, need ? pctTxt(done / need) : '']));
    });
    return out;
  }
  // Meter box / LV (USS, PSS): the same department table (Beda 07-12 07:41), stages Cutting..Painting, vs the line's daily target
  function lineDeptSection(title: string, ls: string[], items: string[], stages: string[], tl: string) {
    // tag 'L': items in C..J (blank slots padded), Target in K, Achieved in L (the colours read $K)
    const tg = tgtOrBlank(tl), pad: string[] = []; for (let k = items.length; k < 8; k++) pad.push('');
    const out: Grid = [['S', title + SHT], (['H', 'Department'] as Cell[]).concat(items, pad, ['Target / day', 'Achieved'])];
    stages.forEach(function (s) {
      let done = 0, need = 0;
      const rs = s === 'Pressing' ? 'Bending' : s; // MB press = the Bending slot of BODY / BOTT
      const v = items.map(function (p): Cell {
        if (tl === 'MB' && (s === 'Pressing' ? !MB_PRESS[lc(p)] : (s === 'Bending' && MB_PRESS[lc(p)]))) return '-';
        const on = ls.filter(function (l) { return combos[lc(l + '|' + rs + '|' + p)]; }); if (!on.length) return '-';
        let q = 0, lefts: PartsProgress['left'] = [];
        on.forEach(function (l) { q += lineShift(l, rs, p, SHF || '*'); });
        partsProgress().forEach(function (x) { if (ls.some(function (l) { return eq(x.line, l); }) && qSh(x.q) > 0 && eq(x.stage, rs) && eq(x.part, p)) lefts = lefts.concat(x.left); });
        done += Math.min(q, N(tg) || q); need += N(tg);
        const cv = tl === 'MB' && MB_CUT_PCS[lc(p)]; // hinge covers / glass holders: the pieces as on the shift papers (Beda 07-12 11:04, D119); target counts boxes
        if (cv) { let pc = 0; log.forEach(function (r, i) {
          if (isOk(i) && rdNum && r.date === RD && isNum(r.qty) && !logX[i].step && eq(logX[i].stage, rs) && eq(r.part, p) && eq(logIJ[i][1], 'MB') && (!SHF || eq(r.shift, SHF))) pc += N(r.qty);
        }); return srcDept(ls, rs, p, p, pc ? fmtInt(pc) + ' pcs' : 0); }
        return srcDept(ls, rs, p, p, pcsCell(q, lefts));
      });
      out.push((['L', s] as Cell[]).concat(v, pad, [tg, need ? pctTxt(done / need) : '']));
    });
    return out;
  }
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
  function stack(secs: Rows[]) { // seps: column separators per section {r0 (0-based body row of its group header), n rows, cols}
    let b: Grid = [];
    const sp: { r0: number; n: number; cols: number[] }[] = [];
    secs.forEach(function (sec) { if (sec.seps) sp.push({ r0: b.length + 1, n: sec.length - 1, cols: sec.seps }); b = b.concat(sec); });
    const w = b.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
    return { body: b.map(function (r) { return padRow(r, w); }), seps: sp };
  }
  // Daily Report = the production tables; the per-MO item tables (TR, meter box, LV / USS) have their own tab 'MO Items' (Beda 07-12 07:26)
  // order (Beda 07-12 07:41): TX production + its attendance, then USS and meter box production + their attendance
  // each attendance table beside its production table (Beda 07-12 07:43). The meter-box welding steps are not here
  // (Beda 07-12 14:41): they stay recorded in the Log and show as their own groups on Machine Logs only.
  const drB = stack([side(deptSection(), attSection('ATTENDANCE  ·  TR', 'TR')), E,
    side(lineDeptSection('LV PANELS  ·  DEPARTMENTS', ['USS', 'PSS'], LVP, STAGES4, 'USS').concat(E,
      lineDeptSection('METER BOXES  ·  DEPARTMENTS', ['MB'], MBP, ['Cutting', 'Pressing'].concat(STAGES4.slice(1)), 'MB')), attSection('ATTENDANCE  ·  LV / MB', 'LV'))]);
  const moB = stack([partSection('TRANSFORMERS  (TR)' + SHT, ['TX'], TXORD, STAGES, { 'Core': 'Core Frame' }), E,
    partSection('METER BOXES  (SMB / DMB)' + SHT, ['MB'], MBP, STAGES4), E,
    partSection('LV PANELS  (USS / PSS)' + SHT, ['USS', 'PSS'], LVP, STAGES4)]);
  const body = drB.body;

  // ---------- Machine Logs (mgmt report 05-12; parts 05-12 15:01): what each machine made, by shift, down to the part # ----------
  function moOf(i: number) { const x = logX[i]; return x.order ? str(col(x.order.row, PLAN[x.order.tab].mo)) : ''; }
  function fgbOf(i: number) { const x = logX[i], E = log[i].fg, b = x.bom || (x.order && x.order.bom) || (x.model && !eq(x.model, E) ? x.model : ''); return fgBomS(E, b); }
  // Machine Logs keeps cutting, bending, punching / press, fin machine and the meter-box welding stations; it leaves out
  // painting, delivery and TX / LV welding, which are recorded as whole components (Beda 05-12 16:53).
  function pieceWork(r: LogRow, i: number) {
    const st = str(r.stage);
    if (eq(st, 'Painting') || eq(st, 'Delivery')) return false;
    if (eq(st, 'Welding')) return eq(logIJ[i][1], 'MB') || !blank(r.machine);
    return true;
  }
  const mcG: Record<string, Record<string, Record<string, McRow>>> = {}, mcStages = ['Cutting', 'Pressing'].concat(STAGE_ORDER.slice(1)), mcMach: Record<string, 1> = {}, mcTot = [0, 0];
  log.forEach(function (r, i) {
    if (!isOk(i) || !rdNum || r.date !== RD || !isNum(r.qty)) return;
    let st = str(r.stage); const m = blank(r.machine) ? '(no machine)' : str(r.machine), night = eq(r.shift, 'Night') ? 1 : 0;
    if (SHF && (night ? 'Night' : 'Day') !== SHF) return; // report shift filter (Beda 16:23: every report tab)
    if (eq(st, 'Bending') && eq(logIJ[i][1], 'MB') && MB_PRESS[lc(str(r.part))]) st = 'Pressing';
    if (!pieceWork(r, i)) return; // Machine Logs = only work done by the piece on a machine / station (Beda 05-12 16:53)
    const pl = logX[i].partNos.length ? partsLabel(r.part, logX[i].partNos) : (logIJ[i][0].indexOf(PCS_ONLY) === 0 ? 'pieces' : 'whole');
    if (mcStages.indexOf(st) < 0) mcStages.push(st);
    const g = (mcG[st] = mcG[st] || {}), mm = (g[m] = g[m] || {}), k = [logIJ[i][1], fgbOf(i), moOf(i), str(r.part), pl].join('|');
    const x: McRow = (mm[k] = mm[k] || { line: logIJ[i][1], fg: fgbOf(i), ref: moOf(i), part: r.part, pl: pl, q: [0, 0], note: [] });
    const pc = N(r.qty) * Math.max(logX[i].partNos.length, 1); x.q[night] += pc; mcTot[night] += pc; mcMach[m] = 1; // pieces: 10 x parts 1-5 = 50
    let nt = str(r.note); if (logIJ[i][0] !== '✓') nt = (nt ? nt + ' · ' : '') + logIJ[i][0].slice(4);
    if (nt && x.note.indexOf(nt) < 0) x.note.push(nt);
  });
  let mc: Grid = [];
  function byName(a: string, b: string) { return a < b ? -1 : a > b ? 1 : 0; }
  mcStages.forEach(function (st) {
    const g = mcG[st]; if (!g) return;
    const ms = Object.keys(g).sort(byName), sd = [0, 0], blk: Grid = [];
    ms.forEach(function (m) {
      const ks = Object.keys(g[m]).sort(function (a, b) {
        const la = LINE_ORDER.indexOf(a.split('|')[0]), lb = LINE_ORDER.indexOf(b.split('|')[0]); return (la - lb) || byName(a, b);
      }), md = [0, 0];
      ks.forEach(function (k, j) {
        const x = g[m][k]; md[0] += x.q[0]; md[1] += x.q[1];
        blk.push([j === 0 ? 'P' : 'Q', j === 0 ? m : '', x.line, x.fg, x.ref, x.part, x.pl, x.q[0] || '', x.q[1] || '', x.q[0] + x.q[1], '']); // no paper notes on the report (Beda 09-12 05:04)
      });
      if (ks.length > 1) blk.push(['M', '', '', '', '', '', m + '  total', md[0], md[1], md[0] + md[1], '']);
      sd[0] += md[0]; sd[1] += md[1];
    });
    mc.push(['S', str(st).toUpperCase() + '   ·   ' + ms.length + ' machine' + (ms.length === 1 ? '' : 's') + '   ·   ' + (sd[0] + sd[1]) + ' pcs' + SHT]);
    mc.push(['H', 'Machine', 'Line', 'FG / BOM', 'MO', 'Component', 'Parts #  (whole = all parts)', 'Day', 'Night', 'Total', '']);
    let fgPrev: string; // one shade per machine + FG / BOM + MO
    mc = mc.concat(bandRows(blk, function (r) { if (r[0] !== 'P' && r[0] !== 'Q') return undefined; const k = r[3] + '|' + r[4], nw = r[0] === 'P' || k !== fgPrev; fgPrev = k; return nw; }));
    mc.push(['Z', 'Total ' + lc(str(st)), '', '', '', '', '', sd[0], sd[1], sd[0] + sd[1], '']);
    mc.push(['E']);
  });
  if (!mc.length) mc.push(['N', 'No machine output recorded on this date' + (SHF ? ' (' + lc(SHF) + ' shift)' : '')], ['E']);
  // (COMPONENTS CUT BY PARTS removed here too, as from the Daily Report: Beda 05-12 15:58 + 16:23)
  // NOT PLACED / ENTRIES WITH ISSUES left the tab (Beda 05-12 16:53: machine output only); the Log Check column shows both.
  const mcTop = Object.keys(mcMach).length + ' machines / stations worked' + (SHF !== 'Night' ? '   ·   Day ' + mcTot[0] + ' pcs' : '') + (SHF !== 'Day' ? '   ·   Night ' + mcTot[1] + ' pcs' : '');

  // The lines the Delayed MOs list covers: the blocks of the old management report (Tank, USS / PSS, Meter Box; Feeder
  // Pillar dropped, Beda 06-12 13:33). SOI_NAME: the product names of the weekly plan vs supplied table.
  const DELAY_LINES = ['TX', 'USS', 'PSS', 'MB'], SOI_NAME: Record<string, string> = { Core: 'Core Frame', 'Arrester Bracket': 'Arrester' };
  // Two views (Beda 06-12 14:02): 'all' = the plan as it stands on the report day, every open MO (+ the ones done this month),
  // items = where each stands; 'day' = only the MOs worked on the report day, what each item made that day per stage.
  // The SOI tab's day picker offers 'All days' (plan view) above the recorded days. Status at col K, items from col L.
  // Delayed MOs (Beda 06-12 13:36): the dashboard's delayed list as its own report sheet, every delayed MO, with the expected
  // delivery (typed in MO Follow-up, else computed), the delay reason (fixed list) and the action to recover. Reason and
  // action are typed on this tab (Code.gs saves them to MO Follow-up); col Q = the MO key for that.
  function delayedTab() {
    const del = stableSort(orders.filter(function (o) { return o.status === 'Delayed' && DELAY_LINES.some(function (l) { return eq(l, trimS(o.lineLabel)); }); }).map(function (o) { return [o, isNum(o.dueDate) ? o.dueDate : 9e9, -N(o.remaining)] as const; }), [[1, true], [2, true]]).map(function (x) { return x[0]; });
    const out: Grid = [['H', 'MO', 'SOI', 'Line', 'Planned', 'Done', 'Left', 'Due', 'Days late', 'Achieved', 'Product  ·  FG / BOM', 'Why late', 'Still open', 'Expected delivery', 'Delay reason', 'Action to recover', '']];
    del.forEach(function (o) {
      const w = openOf(o);
      out.push(['D', detLink(o, o.mo), o.soi, o.lineLabel, o.plannedQty, o.done, o.remaining, isNum(o.dueDate) ? fmtDMY(o.dueDate) : '', isNum(o.dueDate) && rdNum ? RD - o.dueDate : '', pctTxt(o.achievement), str(o.product) + '  ·  ' + fgBom(o),
        w[0], w[1], isNum(o.expectedDelivery) ? fmtDMY(o.expectedDelivery) : '', str(o.delayReason), str(o.recoveryAction), o.moKey]);
    });
    if (!del.length) out.push(['N', 'No delayed MOs']);
    // For review (Beda 07-12 13:01 + 13:06): Log qty that is counted on no MO, up to the report day. It stays in the Log and
    // in the department output of its day; here it waits for a correction of the row or of the plan.
    const rev: Grid = [];
    log.forEach(function (r, i) {
      const d0 = r.date, q6 = r.qty;
      if (!isOk(i) || logX[i].step || !isNum(q6) || !isNum(d0) || (rdNum && d0 > RD)) return;
      const w = notPlacedWhy(i), pr = placedRow[i], sh = pr && pr.rows; if (!w || (sh && sh[0] !== i)) return; // units of part rows: one line
      rev.push(['V', fmtDMY(d0), str(r.shift), '', sh ? '' : q6, sh ? '' : q6 - w[0], sh ? fmtInt(w[0]) + (w[0] === 1 ? ' unit' : ' units') : w[0], str(logX[i].stage), '', '',
        [str(r.fg), logX[i].bom, str(r.part)].filter(String).join('  ·  '),
        (sh ? (sh.length > 1 ? 'Log rows ' : 'Log row ') + sh.map(function (j: number) { return j + 2; }).join(', ') : 'Log row ' + (i + 2)) + (blank(r.machine) ? '' : '  ·  ' + str(r.machine)) + (blank(r.mo) ? '' : '  ·  MO ' + str(r.mo)),
        w[1].replace(/^.* not placed: /, '') + (sh ? '  ·  units made from part rows' : '')]); // the long text sits in the wide column (M)
    });
    if (SHOW_REVIEW && rev.length) {
      out.push(['E'], ['T', 'FOR REVIEW  ·  ' + rev.length + ' Log entries with qty counted on no MO  ·  the qty is over what the MOs of its BoM need, or those MOs were already finished  ·  it still counts in the department output of its day'],
        ['H', 'Date', 'Shift', '', 'Recorded', 'Counted', 'Not counted', 'Stage', '', '', 'FG  ·  BoM  ·  Part', 'Where in the Log', 'Why', '', '', '', '']);
      rev.forEach(function (r) { out.push(r); });
    }
    return { n: del.length, rows: out.map(function (r) { return padRow(r, 17); }), top: del.length + ' delayed MOs' + (SHOW_REVIEW && rev.length ? '   ·   ' + rev.length + ' Log entries for review under the list' : '') };
  }

  // ---------- Dashboard (visual, Beda 05-12 17:06 + 17:08): cards, by-department, charts, component heatmaps ----------
  // Fixed layout (rows / columns below match vdash/build_dash.py, which draws the formats and the charts).
  // dash.blocks = [row, col, values] written as they are.
  // The numbers are gathered first (raw, plain JSON: the month view adds days up, ENG.monthDash), then laid out by buildDash.
  const LN3: [string, string[]][] = [['Transformers', ['TX']], ['LV panels', ['USS', 'PSS']], ['Meter boxes', ['MB']]];
  function noOrd(ls: Cell[]) { return so('plannedQty', ls) === 0; }
  function tgtL(ls: Cell[]) { let t = 0, any = false; ls.forEach(function (l) { if (!noOrd([l])) { const v = tgtOrBlank(l); if (N(v)) { t += N(v); any = true; } } }); return any ? t : ''; }
  const mkF: keyof Order = SHF === 'Day' ? 'finishedDayShift' : (SHF === 'Night' ? 'finishedNightShift' : 'finishedOnDay');
  const raw = { v: VER, shf: SHF, rd: rdNum ? RD : null, wk: wkCur, lines: [] } as Partial<DashRaw> as DashRaw;
  // 1. each plan where it stands now; made on the report day
  function planLines() { return LN3.map(function (x): LineFigures {
    const ls = x[1];
    return { none: noOrd(ls), req: so('plannedQty', ls), dn: so('done', ls), st: so('doneAtDayStart', ls), op: so('doneAtOpening', ls), sup: SHF === 'Night' ? 0 : so('suppliedNoRecord', ls), supA: so('suppliedNoRecord', ls), // sup: the MTR has no shift, shown with the day shift; supA: whole day (tie-out)
      ach: so('achievementWeight', ls), left: so('remaining', ls), mk: so(mkF, ls), mkD: so('finishedDayShift', ls), mkN: so('finishedNightShift', ls), tg: tgtL(ls),
      nMO: co(ls, function (o) { return o.plannedQty > 0; }), open: co(ls, function (o) { return o.plannedQty > 0 && o.status !== 'Completed'; }),
      del: co(ls, function (o) { return o.status === 'Delayed'; }), done: co(ls, function (o) { return o.status === 'Completed'; }), prog: co(ls, function (o) { return o.status === 'In Progress'; }) };
  }); }
  raw.lines = planLines();
  // 2. the report day: what was recorded in the Log, the MTR sheet and Attendance
  const pcs: Record<string, number> = {}, pcsSh: Record<string, [number, number]> = {}, att: Record<string, [number, number]> = { TR: [0, 0], LV: [0, 0] }, deptArea: Record<string, string> = {};
  let logToday = 0, logIssues = 0, wSteps = 0, mtrQ = 0, mtrN = 0;
  ['Cutting', 'Bending', 'Welding', 'Painting'].forEach(function (s) { pcs[s] = 0; pcsSh[s] = [0, 0]; });
  log.forEach(function (r, i) {
    if (!rdNum || !eq(r.date, RD) || !isOk(i) || !isNum(r.qty)) return;
    const st = str(r.stage), ws = isWStep(st), s = ws ? 'Welding' : st, q = N(r.qty) * Math.max(logX[i].partNos.length, 1);
    if (!pcs.hasOwnProperty(s)) return;
    const tx = logIJ[i][1] === 'TX'; if (tx && s === 'Bending') return; // TX bending = cutting (D148): its pieces come from the cutting rows
    const early = ws && ws !== 'Grinding'; // earlier meter-box weld steps: not finished welds (tile and chart alike)
    (tx && s === 'Cutting' ? ['Cutting', 'Bending'] : [s]).forEach(function (s2) {
      if (!early) pcsSh[s2][eq(r.shift, 'Night') ? 1 : 0] += q; // both shifts, for the Day vs Night chart
      if (SHF && !eq(r.shift, SHF)) return;
      if (early) wSteps += q; else pcs[s2] += q;
    });
  });
  log.forEach(function (r, i) {
    if (!rdNum || !eq(r.date, RD) || (SHF && !eq(r.shift, SHF))) return;
    if (isOk(i)) logToday++; if (logIJ[i][0].charAt(0) === '⚠') logIssues++;
  });
  I.mtr.forEach(function (m) { const q7 = m.qty; if (rdNum && eq(m.date, RD) && isNum(q7)) { mtrQ += q7; mtrN++; } });
  lists.forEach(function (l) { if (!blank(l.dept)) deptArea[lc(str(l.dept))] = str(l.deptArea); });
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
  // done to date per stage: complete units that reached the stage / planned. Row over B:P in the tile groups
  // (3, 3, 2, 3, 3 columns): % on the group's first cell, 'units / planned' on its last.
  function planDone() { return LN3.map(function (x) {
    const ls = x[1], none = noOrd(ls), req = so('plannedQty', ls), row: Cell[] = [x[0]];
    STAGES.forEach(function (s, k) {
      const off = none || (s === 'Delivery' && ls[0] !== 'TX') || !ls.some(function (l) { return hasLS(l, s); });
      const v = off ? 0 : orders.filter(function (o) { return onLine(o, ls) && inScope(o); }).reduce(function (a, o) { return a + minifs(o.key, s, 'setsDayEnd'); }, 0);
      const cell: Cell[] = [off ? '—' : (req ? Math.min(1, v / req) : ''), off ? '' : fmtInt(v) + ' / ' + fmtInt(req)];
      row.push(cell[0]); if (DONE_W[k] === 3) row.push(''); row.push(cell[1]);
    });
    return row;
  }); }
  raw.dDone = planDone();
  // 4. component progress (rows 63-76): pieces done up to the report day / pieces required, per component x stage. The same
  // MO cells as MO Items 'DONE TO DATE' (field R), so an earlier day shows where things stood on that day (audit 07-12 15:25;
  // it read AI = to the newest Log day whatever the day picked). heatLog: the all-MOs cells, for the consistency check.
  const heatLog: Grid = [];
  function heat(items: [string, string, string][], stages: string[]): Grid {
    return items.map(function (it) {
      return ([it[0]] as Cell[]).concat(stages.map(function (s): Cell {
        if ((it[1] !== 'TX' && s === 'Delivery') || noOrd([it[1]])) return '—';
        const I = cp('qty', it[1], s, it[2]), v = I === 0 ? '—' : Math.min(1, cp('pcsDayEnd', it[1], s, it[2]) / I);
        if (!MSCOPE) heatLog.push([it[0], it[1], s, it[2], v]);
        return v;
      }));
    });
  }
  // Beda 05-12 20:11: each delayed MO gets a second line: why it is late (first stage still open) + what is not finished yet
  const SVERB: Record<string, string> = { Cutting: 'Cut', Bending: 'Bend', Welding: 'Weld', Painting: 'Paint', Delivery: 'Deliver' };
  function openOf(o: Order): [string, string] {
    const rows = calcByKey[lc(o.key)] || [], comp: Record<string, { si: number; q: number }> = {};
    let any = false;
    rows.forEach(function (c) {
      const p = str(c.part); if (eq(p, 'Mono Frame') || eq(p, 'Drain Valve') || STAGES.indexOf(str(c.stage)) < 0) return;
      if (o.tab !== 'TX' && eq(c.stage, 'Delivery')) return;
      if (o.tab === 'TX' && (eq(p, 'Core') || eq(p, 'Fins')) && STAGES.indexOf(str(c.stage)) > 2) return; // Core Frame + Fins end at welding
      if (!isNum(c.qty) || c.qty <= 0) return;
      const d = isNum(c.pcsDayEnd) ? c.pcsDayEnd : 0; if (d > 0) any = true; // up to the report day, like the MO's Done
      if (d >= c.qty) return;
      const si = STAGES.indexOf(str(c.stage)); if (!comp[p] || si < comp[p].si) comp[p] = { si: si, q: c.qty - d };
    });
    const parts = Object.keys(comp); if (!parts.length) return ['', ''];
    const first = Math.min.apply(null, parts.map(function (p) { return comp[p].si; }));
    const why = !any ? 'Not started' : (STAGES[first] === 'Delivery' ? 'Not delivered' : STAGES[first] + ' not finished');
    const order = o.tab === 'TX' ? TXP : (o.tab === 'MB' ? MBP : LVP);
    const txt = STAGES.map(function (st, si) {
      const ps = order.filter(function (p) { return comp[p] && comp[p].si === si; });
      return ps.length ? SVERB[st] + ': ' + ps.map(function (p) { return (o.tab === 'TX' && p === 'Core' ? 'Core Frame' : p) + ' ' + fmtInt(comp[p].q); }).join(', ') : '';
    }).filter(String).join('   |   ');
    return [why, txt];
  }
  function planFixed() { const fx: DashBlock[] = []; // blocks that show where things stand (to date): the month view has its own (its MOs)
  fx.push([63, 2, heat(TXP.filter(function (p) { return p !== 'Mono Frame' && p !== 'Drain Valve'; }).map(function (p): [string, string, string] { return [p === 'Core' ? 'Core Frame' : p, 'TX', p]; }), STAGES)]);
  fx.push([63, 10, heat(MBP.map(function (p): [string, string, string] { return [p, 'MB', p]; }), STAGES4).map(function (r) { return ([r[0], ''] as Cell[]).concat(r.slice(1)); })]); // name over J:K
  const lvItems: [string, string, string][] = []; ['USS', 'PSS'].forEach(function (l) { if (!noOrd([l])) LVP.forEach(function (p) { lvItems.push([l + '  ·  ' + p, l, p]); }); });
  fx.push([73, 2, dashPad(heat(lvItems, STAGES4), 4, 5)]);
  // 5. delayed MOs (rows 78-90), oldest due date first
  let del = orders.filter(function (o) { return o.status === 'Delayed' && inScope(o); });
  del = stableSort(del.map(function (o) { return [o, isNum(o.dueDate) ? o.dueDate : 9e9, -N(o.remaining)] as const; }), [[1, true], [2, true]]).map(function (x) { return x[0]; });
  // every delayed MO is listed (Beda 07-12 11:28), DASH_DEL at most (the sheet is formatted that far); the rest: Delayed MOs tab
  fx.push([78, 2, [['DELAYED MOs  ·  ' + del.length + (del.length > DASH_DEL ? '  ·  the ' + DASH_DEL + ' oldest here, all in the Delayed MOs tab' : (del.length ? '  ·  all listed, oldest due first' : ''))]]]);
  const delRows: Grid = [];
  del.slice(0, DASH_DEL).forEach(function (o) {
    delRows.push([o.mo, o.soi, '', o.lineLabel, o.plannedQty, o.done, o.remaining, isNum(o.dueDate) ? fmtDM(o.dueDate) : '', isNum(o.dueDate) && rdNum ? RD - o.dueDate : '', isNum(o.achievement) ? o.achievement : '', str(o.product) + '  ·  ' + fgBom(o)]);
    const w = openOf(o); delRows.push([w[0], w[1], '', '', '', '', '', '', '', '', '']);
  });
  if (!del.length) delRows.push(['No delayed MOs', '', '', '', '', '', '', '', '', '', '']);
  fx.push([80, 2, dashPad(delRows, Math.max(20, delRows.length), 12).map(function (r: Row) { return r.slice(0, 11); })]);
  // 7. chart data (hidden columns S:V): MOs by status, plan progress
  fx.push([31, 19, LN3.map(function (x) { return ([x[0]] as Cell[]).concat(['Completed', 'In Progress', 'Delayed'].map(function (st) { return co(x[1], function (o) { return o.status === st; }); })); })]);
  fx.push([36, 19, LN3.map(function (x) { return [x[0], so('done', x[1]), so('remaining', x[1])]; })]);
  return fx; }
  raw.fixed = planFixed();
  // the same plan blocks for the MOs of each plan month (o.AT: 'Dec-2026' / a date), for the Dashboard month view
  raw.byMon = {};
  const monKeys: Record<string, Record<string, 1>> = {};
  orders.forEach(function (o) { const mv = isNum(o.planMonth) ? o.planMonth : monthValue(o.planMonth); if (mv === null || !(o.plannedQty > 0)) return; const lb = monthLabel(mv); (monKeys[lb] = monKeys[lb] || {})[lc(o.key)] = 1; });
  Object.keys(monKeys).forEach(function (lb) {
    MSCOPE = { label: lb, keys: monKeys[lb] };
    try { raw.byMon[lb] = { lines: planLines(), dDone: planDone(), fixed: planFixed() }; } finally { MSCOPE = null; }
  });
  const dash = buildDash(raw, null);

  // Plan progress per MO row: Plan qty | Done | Remaining | Achievement, after the hidden Key column (TX: Beda 05-12 17:18;
  // MB + LV the same: Beda 07-12 12:46). sumTot = the TOT row of MB / LV: the totals, Achievement weighted by qty (= the
  // Dashboard tile of the line).
  (['TX', 'MB', 'LV'] satisfies Line[]).forEach(function (tab) {
    const P = PLAN[tab], byR: Record<number, Order> = {}, sum: Grid = (planOut[tab].sum = []), t = [0, 0, 0, 0];
    orders.forEach(function (o) { if (o.tab === tab) byR[o.rowIdx] = o; });
    for (let r = 3; r < P.lastData; r++) {
      const o = byR[r], on = o && o.plannedQty > 0; sum.push(on ? [o.plannedQty, o.done, o.remaining, o.achievement] : ['', '', '', '']);
      if (on) { t[0] += o.plannedQty; t[1] += o.done; t[2] += o.remaining; t[3] += o.achievementWeight; }
    }
    planOut[tab].sumTot = [t[0], t[1], t[2], t[0] ? Math.min(1, t[3] / t[0]) : ''];
  });
  // MB / LV Plan sub-items (Beda 05-12 21:37): under the plan, one block per MO with every sub-item (part) and where it stands:
  // done per stage, left per stage, and the first stage still open. Values = the plan cells (done to date, units).
  (['MB', 'LV'] satisfies Line[]).forEach(function (tab) {
    const P = PLAN[tab], out: Grid = [], parts = tab === 'MB' ? MBP : LVP, VERB: Record<string, string> = { Cutting: 'cut', Bending: 'bend', Welding: 'weld', Painting: 'paint' };
    if (P.totRow < 0) { planOut[tab].sub = { start: 0, rows: [] }; return; }
    out.push(['T', 'SUB-ITEMS PER MO']);
    orders.filter(function (o) { return o.tab === tab && o.plannedQty > 0; }).sort(function (a, b) { return a.rowIdx - b.rowIdx; }).forEach(function (o) {
      const rows = calcByKey[lc(o.key)] || [], by: Record<string, OrderStage> = {};
      rows.forEach(function (c) { if (STAGES4.indexOf(str(c.stage)) >= 0) by[lc(str(c.part)) + '|' + str(c.stage)] = c; });
      out.push(['M', str(o.mo) + '   ·   ' + str(o.soi), '', str(col(o.row, P.fg)) + '   ·   Qty ' + fmtInt(o.plannedQty) + '   ·   ' + (o.remaining > 0 ? fmtInt(o.done) + ' done  ·  ' + fmtInt(o.remaining) + ' left' : 'Finished')]);
      const bp = tab === 'MB' ? 'Bend / Press' : 'Bend';
      out.push(['H', 'Sub-item', 'Required', 'Now at', 'Cut', bp, 'Weld', 'Paint', 'Left: Cut', bp, 'Weld', 'Paint']);
      parts.forEach(function (p) {
        const cs = STAGES4.map(function (st) { return by[lc(p) + '|' + st]; }); if (!cs.some(function (c) { return c && isNum(c.qty) && c.qty > 0; })) return;
        const req = Math.max.apply(null, cs.map(function (c) { return c && isNum(c.qty) ? c.qty : 0; }));
        const done = cs.map(function (c) { return c && isNum(c.pcsToDate) ? c.pcsToDate : 0; }), left = cs.map(function (c, j) { return c && isNum(c.qty) ? Math.max(0, c.qty - done[j]) : 0; });
        let j0 = -1; left.forEach(function (l, j) { if (j0 < 0 && l > 0) j0 = j; });
        const now = j0 < 0 ? 'Finished' : (done.every(function (d) { return d === 0; }) ? 'Not started  ·  ' + fmtInt(left[0]) + ' to cut' : STAGES4[j0] + '  ·  ' + fmtInt(left[j0]) + ' to ' + VERB[STAGES4[j0]]);
        out.push((['R', p, req, now] as Cell[]).concat(done, left));
      });
      out.push(['E']);
    });
    planOut[tab].sub = { start: P.totRow + 3, rows: out }; // 0-based TOT row + 3 = two rows under TOT (1-based)
  });
  // MB / LV Plan Done | Remaining (cols J:K) computed from the stage cells (were static values from the old sheet; Beda 05-12 19:56)
  (['MB', 'LV'] satisfies Line[]).forEach(function (tab) {
    const P = PLAN[tab], byR: Record<number, Order> = {}, dk: Grid = (planOut[tab].dk = []); if (P.totRow < 0) return;
    orders.forEach(function (o) { if (o.tab === tab) byR[o.rowIdx] = o; });
    for (let r = 3; r < P.lastData; r++) { const o = byR[r]; dk.push(o && o.plannedQty > 0 ? [o.done, o.remaining] : ['', '']); }
    const t = planOut[tab].tot; if (t && t.length > 2) { t[1] = 0; t[2] = 0; dk.forEach(function (d) { const a = d[0], b = d[1]; if (isNum(a)) t[1] += a; if (isNum(b)) t[2] += b; }); }
  });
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
    const txParts2: Record<string, 1> = {}; calc.forEach(function (c) { if (c.order.tab === 'TX' && (eq(c.stage, 'Cutting') || eq(c.stage, 'Bending'))) txParts2[str(c.part)] = 1; });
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
  // ---------- Paper gaps (Rescue plan v1, S3; Beda's cards 07-12 17:21, 17:23 and 17:31) ----------
  // What the report day's numbers rest on beyond the papers, per department, so each supervisor corrects his own paper:
  //   1. papers expected (Lists AO:AR: department x line, day / night) against the Log rows of the day, with the attendance
  //      of the department beside them (present with nothing recorded, production with no attendance sheet);
  //   2. TX units supplied to Area 2 (MTR) whose painting record is missing (o.AZm on the day, o.AZc still open);
  //   3. an MO component recorded at a stage below what a later stage records;
  //   4. how much each rule that infers (D148, D131, D136, D127, D141) added, on the day and since tracking started;
  //   5. TX opening units the MTR supply alone does not confirm yet (o.AZo; passive tracking).
  // Output only, whole day (no shift filter): nothing here feeds a plan, a tile or another tab.
  function deptOf(r: LogRow, line: Cell) { // the Attendance department a Log row belongs to (the same reading as tools/inbox/att_carry.py, D127)
    const st = lc(trimS(r.stage)), m = lc(trimS(r.machine)), tx = line === 'TX';
    if (st === 'cutting') return m.indexOf('bodor') >= 0 ? 'Laser Cutting TX' : (m.indexOf('gf') === 0 ? 'Laser Cutting LV/MB' : (m || !tx ? 'Punching LV/MB' : 'Laser Cutting TX'));
    if (st === 'bending') return r.press || m.indexOf('press') >= 0 ? 'Robot Press Machine' : (tx ? 'Bending TX' : 'Bending LV/MB');
    if (st === 'welding') return m.indexOf('fin') >= 0 || lc(trimS(r.part)).indexOf('fin') === 0 ? 'Fin Folding' : (tx ? 'Welding TX' : 'Welding USS/LV');
    if (isWStep(r.stage)) return 'Welding USS/LV';
    if (st === lc(SHOT)) return SHOT;
    if (st === 'painting') return tx ? 'Transformer Painting' : 'USS/MB Painting';
    return '';
  }
  function stageDept(c: OrderStage) { // the department that records an MO component at a stage
    const tx = c.order.tab === 'TX';
    if (eq(c.stage, 'Cutting')) return tx ? 'Laser Cutting TX' : 'Laser Cutting / Punching LV/MB';
    if (eq(c.stage, 'Bending')) return tx ? 'Bending TX' : (c.order.tab === 'MB' && MB_PRESS[lc(str(c.part))] ? 'Robot Press Machine' : 'Bending LV/MB');
    if (eq(c.stage, 'Welding')) return tx ? (eq(c.part, 'Fins') ? 'Fin Folding' : 'Welding TX') : 'Welding USS/LV';
    return tx ? 'Transformer Painting' : 'USS/MB Painting';
  }
  function gapsTab() {
    const W = 12, out: Grid = [], gx: GapsRaw = { expected: 0, toClose: 0, noPaper: [], attNoProd: [], prodNoAtt: [], sup: 0, supOpen: 0, below: [0, 0, 0], rules: {}, opUnits0: 0, opMOs0: 0, opUnits: 0, opMOs: 0 };
    if (!rdNum || RD < TRACK_START || SHF) { // a whole-day view: kept only for the whole-day run (rsPartsFor_ drops it under a shift filter)
      return { top: '', rows: [padRow(['N', SHF ? 'Whole day only' : (rdNum ? 'Recording starts on ' + fmtDMY(TRACK_START) + ': no papers are expected before it' : 'Pick a report day')], W)], raw: gx, off: true };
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
    for (const ls of lists) {
      const d = trimS(ls.paperDept); if (!d) continue;
      exp.push({ d: d, l: trimS(ls.paperLine), on: [eq(ls.paperDay, 'Yes'), eq(ls.paperNight, 'Yes')] }); nLine[lc(d)] = (nLine[lc(d)] || 0) + 1;
    }
    log.forEach(function (r, i) {
      if (r.date !== RD || !isNum(r.qty)) return;
      const s = shIdx(r.shift); if (s < 0) return;
      const dp = deptOf(r, logIJ[i][1]); if (!dp) return;
      const k = lc(dp + '|' + logIJ[i][1]); (got[k] = got[k] || [0, 0, dp, str(logIJ[i][1])])[s as 0 | 1]++; (gotD[lc(dp)] = gotD[lc(dp)] || [0, 0])[s]++;
    });
    I.att.forEach(function (r) {
      const s = shIdx(r.shift), m = /carried from (\d\d-\d\d-\d{4})/.exec(str(r.note)), dt = r.date; if (!isNum(dt) || s < 0 || blank(r.dept) || dt < TRACK_START || dt > RD) return;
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
      const kd = lc(e.d), first = !seen[kd], a = att[kd] || [null, null], cells: string[] = [], attc: Cell[] = [], issues: string[] = [];
      (seen[kd] = seen[kd] || {})[lc(e.l)] = 1;
      [0, 1].forEach(function (s) {
        const as = a[s], nd = (gotD[kd] || [0, 0])[s], n = nLine[kd] === 1 ? nd : (got[lc(e.d + '|' + e.l)] || [0, 0])[s as 0 | 1], worked = !!as && !as.from && as.p > 0;
        let missing = false, t: string;
        // a day off (Lists W): a paper is expected only from a department that worked (real attendance) and recorded nothing,
        // once per department: on its first line that hands a paper in that shift
        const firstOn = e.on[s] && !onSeen[kd + '|' + s]; if (e.on[s]) onSeen[kd + '|' + s] = 1;
        const due = e.on[s] && (!offDay || (worked && !nd && firstOn));
        if (n) t = recv(n) + (e.on[s] ? '' : '  ·  not on the list');
        else if (isZero(e.d, e.l, s)) t = 'Zero paper';
        else if (!e.on[s]) t = '—';
        else if (!due) t = 'Day off';
        else { t = 'NOT RECEIVED'; missing = true; gx.noPaper.push({ dept: e.d, line: e.l, shift: SHN[s] }); issues.push(SHN[s] + ' paper not received' + (worked && !nd ? ' (' + as!.p + ' present)' : '')); }
        if (due || (e.on[s] && n)) gx.expected++;
        cells.push(t);
        if (!first) { attc.push(''); return; }
        attc.push(as ? (as.from ? 'Carried  ·  ' + as.p : as.p + ' present') : '—');
        const z = exp.some(function (x) { return lc(x.d) === kd && isZero(x.d, x.l, s); });
        if (worked && !nd && !z) { gx.attNoProd.push({ dept: e.d, shift: SHN[s], present: as!.p }); if (!missing) issues.push(SHN[s] + ': ' + as!.p + ' present, nothing recorded'); }
        if (nd && (!as || as.from)) { gx.prodNoAtt.push({ dept: e.d, shift: SHN[s], from: as ? as.from : '' }); issues.push(SHN[s] + ': production recorded, no attendance sheet' + (as ? ' (carried from ' + as.from + ')' : '')); }
      });
      pRows.push([issues.length ? 'W' : 'D', e.d, e.l, cells[0], cells[1], attc[0], attc[1], '', '', '', '', issues.join('   ·   ')]);
    });
    gx.attNoProd.forEach(function (x) { // the same department + shift also has a paper not received (on any of its lines): one gap, not two
      x.noPaper = gx.noPaper.some(function (p) { return p.dept === x.dept && p.shift === x.shift; }); if (x.noPaper) both++;
    });
    Object.keys(got).sort().forEach(function (k) { // rows of a line the list does not expect from that department (a department with one line takes them all)
      const g = got[k], kd = lc(g[2]); if (nLine[kd] === 1 || (seen[kd] && seen[kd][lc(g[3])])) return;
      pRows.push(['D', g[2], g[3] || 'no FG', g[0] ? recv(g[0]) : '—', g[1] ? recv(g[1]) : '—', '', '', '', '', '', '', g[3] ? 'this line is not on the expected list of the department' : 'rows with no FG: their line is not known']);
    });
    // 2. TX supplied with no painting record
    const tx = orders.filter(function (o) { return o.tab === 'TX' && o.plannedQty > 0; }), cRows: Grid = [];
    stableSort(tx.filter(function (o) { return N(o.suppliedNoRecord) > 0 || N(o.doneBySupplyOnly) > 0; }).map(function (o) { return [o, -N(o.suppliedNoRecord), -N(o.doneBySupplyOnly)] as const; }), [[1, true], [2, true]]).forEach(function (x) {
      const o = x[0], miss: string[] = [];
      (calcByKey[lc(o.key)] || []).forEach(function (c) { if (eq(c.stage, txFinish(c.part)) && c.pcsDayEnd - c.pcsDayEndPreMtr > 0) miss.push(str(c.part) + ' ' + fmtInt(c.pcsDayEnd - c.pcsDayEndPreMtr) + (eq(c.stage, 'Painting') ? '' : ' (' + lc(str(c.stage)) + ')')); });
      gx.sup += N(o.suppliedNoRecord); gx.supOpen += N(o.doneBySupplyOnly);
      cRows.push(['C', 'Transformer Painting', o.mo, o.soi, o.plannedQty, o.done, N(o.suppliedNoRecord), N(o.doneBySupplyOnly), '', '', '', fgBom(o) + (miss.length ? '   ·   no record: ' + miss.join(', ') : '')]);
    });
    // 3. a stage recorded below a later stage (by record only, the MTR as it stood before tracking)
    let bRows: Grid = [];
    Object.keys(rollGrp).forEach(function (k) {
      let later: OrderStage | null = null; // the later stage with the most recorded
      rollGrp[k].forEach(function (c) { // last stage first
        if (c.mtrKey !== '') return;
        const f = fill2([0, 1, 2].map(function (t) { return c.flooredPreMtrTrio[t] - c.recordedTrio[t]; })), nw = f[0], open = f[1];
        if (open > 0) {
          gx.below[0]++; gx.below[1] += open; gx.below[2] += nw;
          bRows.push(['B', stageDept(c), c.order.mo, c.order.lineLabel, str(c.part), str(c.stage), c.recordedTrio[2], later ? str(later.stage) : '', later ? Math.min(later.recordedTrio[2], c.qty) : '', nw, open, fgBom(c.order)]);
        }
        if (!later || c.recordedTrio[2] > later.recordedTrio[2]) later = c;
      });
    });
    bRows = stableSort(bRows, [[1, true], [10, false], [2, true], [4, true]]); // by department, the largest first
    // 4. the rules that infer
    const cut = [0, 0], fins = [0, 0], mtrF = [0, 0];
    function addFill(acc: number[], f: number[]) { const v = fill2(f); acc[0] += v[0]; acc[1] += v[1]; }
    Object.keys(cutAsBent).forEach(function (z) { // per FG + component: components cut that no bending paper shows yet
      const g = cutAsBent[z];
      addFill(cut, [S0, S1, S2].map(function (s) {
        function cum(l: [number, number][]) { return l.reduce(function (t, x) { return t + (x[0] <= s ? x[1] : 0); }, 0); }
        function sets(l: Bucket[]) { return l.reduce(function (t: number, b: Bucket) { return t + bucketState(b, s).sets; }, 0); }
        return pos(cum(g.c) + sets(g.cb) - cum(g.b) - sets(g.bb));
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
    push(['E']); push(['S', 'TRANSFORMERS  ·  SUPPLIED TO AREA 2 WITH NO PAINTING RECORD  ·  ' + n1(gx.sup, 'unit', 'units') + ' on this day  ·  ' + fmtInt(gx.supOpen) + ' still open ' + since]);
    push(['H', 'Department', 'MO', 'SOI', 'Planned', 'Done', 'On this day', 'Still open', '', '', '', 'FG  ·  BoM  ·  components with no record']);
    if (cRows.length) cRows.forEach(push); else push(['N', 'Every supplied unit has its painting record']);
    push(['E']); push(['S', 'RECORDED BELOW A LATER STAGE  ·  ' + fmtInt(gx.below[2]) + ' pcs new on this day  ·  ' + fmtInt(gx.below[1]) + ' pcs open ' + since]);
    push(['H', 'Department', 'MO', 'Line', 'Component', 'Stage', 'Recorded', 'Later stage', 'Recorded there', 'New on this day', 'Open', 'FG  ·  BoM']);
    if (bRows.length) bRows.forEach(push); else push(['N', 'No stage is recorded below a later one']);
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
    return { rows: out, raw: gx, top: day + '   ·   ' + (nFix ? n1(nFix, 'paper gap', 'paper gaps') + ' to close' : 'no paper gap') + '   ·   ' + n1(gx.sup, 'TX unit', 'TX units') + ' supplied with no painting record on this day, ' + fmtInt(gx.supOpen) + ' still open' };
  }
  // ---------- Pieces (Beda 08-12 09:39, D153): the MOs with pieces made that do not make a whole unit yet ----------
  // Per MO + component + stage recorded by Parts #: each part of the component (Parts Map of the model), pieces per unit,
  // pieces the MO needs (MO qty x pieces per unit), done to the end of the report day and left. Done = the MO's units
  // complete at that stage (R, as on the plan tabs: opening, Log, floors) x pieces per unit + the loose pieces of the
  // part-level papers: pieces beyond the whole units, per part, given to the MOs of the paper's scope oldest first (its MO,
  // then the other MOs of its BoM; its BoM's MOs, then a paper BoM correction's MOs; any MO of the FG), each up to what it
  // still needs. TX Bending = Cutting (D148): shown once. D159 (Beda 08-12 13:05 + 13:06): pieces no open MO needs are not
  // listed, and the stage column gives the plan qty of the BoM instead (its MOs of the same plan month).
  // The loose pieces of the part-level papers through slot END (pieces beyond whole units, per part), given to the MOs of the
  // paper's scope oldest first, each up to what it still needs beyond its units at field F (R = the report day, AI = to date):
  // { 'plan key|stage|component': { c, map, conv, loose: { part: pcs } } }. The Pieces tab (R) and the Details tab (AI) read it.
  function pcsList(b: Bucket) { // the MOs a bucket's pieces go on, in the order allocZ places in: the MO, its BoM's MOs (an MO with no BoM: any MO of the FG), the paper BoM correction's MOs
    const all = (byZ[lc(str(b.fg) + '|' + str(b.stage) + '|' + str(b.part))] || []).slice().sort(function (a, c) { return a.seq - c.seq; }), list: OrderStage[] = [];
    function addL(f: (c: OrderStage) => boolean) { all.forEach(function (c) { if (f(c) && list.indexOf(c) < 0) list.push(c); }); }
    let bkey = b.pinBOM;
    if (b.pinMO) { addL(function (c) { return lc(c.moKey) === b.pinMO; }); const own = list[0]; bkey = own ? bomKey(own) : ''; if (own && !bkey) addL(function () { return true; }); }
    if (bkey) { addL(function (c) { return bomKey(c) === bkey; }); const rt = routeOf(bkey, b.part); if (rt) addL(function (c) { return rt!.mo[moNo(c)] === 1; }); }
    if (!b.pinMO && !b.pinBOM) addL(function () { return true; });
    return list;
  }
  // NOT KEY parts (Parts Map col L = No, D200): a unit is complete without them, so 'units x pcs' would count pieces never cut (Beda 09-12 09:14,
  // D204). Done = the MO's opening units and whole-component units (nkFull) x pcs + the pieces really cut: a bucket's pieces of the part go
  // oldest MO first (pcsList), each MO up to what its other units need. Units recorded as a whole component (and the opening) count with all parts.
  // Pieces + Details tabs, Sources 'to make whole units'.

  function nkCut(END: number) {
    if (nkMemo[END]) return nkMemo[END];
    const used: Sums = {};
    pBucketList.forEach(function (bk) {
      const b = pBuckets[bk]; if (b.mirror || b.conv || bk.indexOf('NM|') === 0) return;
      const ks = Object.keys(b.map); if (!ks.some(function (n) { return b.map[n].key; })) return;
      const cum = cumThrough(b, END);
      let list: OrderStage[] | null = null;
      ks.forEach(function (n) {
        if (b.map[n].key) return;
        let q = cum[n] || 0; const p = b.map[n].pcs; list = list || pcsList(b);
        list.forEach(function (c) {
          if (q <= 0) return;
          const k = lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part) + '|' + n, u = used[k] || 0, t = Math.min(q, Math.max(c.qty - nkFull(c, END), 0) * p - u); if (t <= 0) return;
          used[k] = u + t; q -= t;
        });
      });
    });
    return nkMemo[END] = used;
  }
  function nkFull(c: OrderStage, END: number) { // units of an MO + component made with all their parts: the opening + whole-component Log rows through END
    return N(c.opening) + (wholeU[lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part)] || []).reduce(function (t, x) { return t + (x[0] <= END ? x[1] : 0); }, 0);
  }
  function isNK(map: PartsMap, n: number) { return !map[n].key && Object.keys(map).some(function (k) { return map[k].key; }); } // = keyMark's 'not key'
  function pcsDone(c: OrderStage, map: PartsMap, n: number, units: number, loose: number, END: number) { // pieces done of part n on an MO + component (Pieces / Details tabs)
    const p = map[n].pcs, need = c.qty * p;
    if (isNK(map, n)) return Math.min(nkFull(c, END) * p + (nkCut(END)[lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part) + '|' + n] || 0), need);
    return Math.min(units * p + (loose || 0), need);
  }
  function pcsGot(END: number, F: CalcNum) {
    const got: Record<string, PcsGot> = {};
    pBucketList.forEach(function (bk) {
      const b = pBuckets[bk]; if (b.mirror || bk.indexOf('NM|') === 0) return;
      const st = bucketState(b, END), cum = cumThrough(b, END), loose: Record<string, number> = {};
      let any = 0;
      Object.keys(b.map).forEach(function (n) { const q = (cum[n] || 0) - st.sets * b.map[n].pcs; if (q > 0) { loose[n] = q; any += q; } });
      if (!any) return;
      const list = pcsList(b);
      Object.keys(loose).forEach(function (n) {
        let q = loose[n]; const p = b.map[n].pcs;
        list.forEach(function (c) {
          if (q <= 0) return;
          const k = lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part) + (b.conv ? '|cv' : ''), was = got[k] ? got[k].loose[n] || 0 : 0, t = Math.min(q, Math.max(c.qty - c[F], 0) * p - was); if (t <= 0) return;
          const g = (got[k] = got[k] || { c: c, map: {}, conv: b.conv, loose: {}, bks: [] }); Object.keys(b.map).forEach(function (m) { if (!g.map[m]) g.map[m] = b.map[m]; }); // papers of one MO under several maps: every part they name
          g.loose[n] = was + t; q -= t; if (g.bks.indexOf(bk) < 0) g.bks.push(bk); // the buckets behind it (Sources: missing parts link here)
        });
      });
    });
    return got;
  }
  function piecesTab() {
    if (pcsMemo) return pcsMemo;
    const W = 12, out: Grid = [], px = { mos: 0, loose: 0, left: 0 }, at: Record<string, number> = {}; // at: 'line|stage|part' and 'MO key|stage|part' -> the row on the tab (links)
    let fK = '*', fN = ''; // hidden columns M / N = MO key ('*' = always shown) / line|stage|component (kept for the Search tab)
    function push(r: Cell[]) { out.push(padRow(r, W).concat([fK, fN])); }
    function mark(k: Cell) { if (!(lc(k) in at)) at[lc(k)] = PCS_R0 + out.length; }
    if (!rdNum) return (pcsMemo = { top: '', rows: [padRow(['N', 'Pick a report day'], W)], raw: px, at: at });
    const END = RD * 2 + 1, got = pcsGot(END, 'pcsDayEnd');
    function moLb(c: OrderStage) { const m = str(col(c.order.row, PLAN[c.order.tab].mo)); return m || ('SOI ' + str(col(c.order.row, PLAN[c.order.tab].soi))); }
    const LN: [Line, string][] = [['TX', 'TRANSFORMERS'], ['MB', 'METER BOXES'], ['LV', 'LV PANELS / USS']];
    LN.forEach(function (ln) {
      const gs = Object.keys(got).map(function (k) { return got[k]; }).filter(function (g) { return g.c.order.tab === ln[0]; });
      if (!gs.length) return;
      gs.sort(function (a, c) { return a.c.seq - c.c.seq || STAGE_ORDER.indexOf(str(a.c.stage)) - STAGE_ORDER.indexOf(str(c.c.stage)) || (str(a.c.part) < str(c.c.part) ? -1 : 1); });
      const mos: Record<string, 1> = {}; gs.forEach(function (g) { mos[lc(g.c.moKey)] = 1; }); const nMo = Object.keys(mos).length; px.mos += nMo;
      fK = '*'; fN = '';
      if (out.length) push(['E']);
      mark(ln[0]);
      push(['S', ln[1] + '  ·  ' + fmtInt(nMo) + ' MO' + (nMo === 1 ? '' : 's') + ' with pieces that do not make a whole unit yet']);
      push(['H', 'MO', 'FG  ·  BoM', 'Component', 'Plan (this BoM)', 'Part #', 'Part  ·  KEY = makes the unit', 'Pcs / unit', 'Needed', 'Done', 'Left', 'Loose pcs']);
      gs.forEach(function (g) {
        const c = g.c, ns = Object.keys(g.map).map(Number).sort(function (a, x) { return a - x; }), units = Math.min(c.pcsDayEnd, c.qty), rows: Grid = [], T = [0, 0, 0]; let lz = 0;
        const bk = bomKey(c), mon = str(c.order.planMonth); let planU = 0; // the monthly plan's qty of this BoM: its MOs of the same plan month (no BoM: every MO of the FG; MB / LV: the whole plan)
        (byZ[lc(c.groupKey)] || []).forEach(function (d) { if (bomKey(d) === bk && str(d.order.planMonth) === mon) planU += d.qty || 0; });
        ns.forEach(function (n) {
          const p = g.map[n].pcs, need = c.qty * p, l = g.loose[n] || 0, done = pcsDone(c, g.map, n, units, l, END); lz += l;
          T[0] += need; T[1] += done; T[2] += need - done;
          rows.push(['D', '', '', '', fmtInt(planU * p) + ' pcs', g.conv ? '' : n, g.conv ? str(c.part) : (g.map[n].name || legName[lc(str(c.part) + '|' + n)] || '') + keyMark(g.map, n), p, need, done, need - done, l || '']);
        });
        px.loose += lz; px.left += T[2];
        const tx = c.order.tab === 'TX' && eq(c.stage, 'Cutting'); // TX Bending = Cutting: no stage word; other stages next to the component
        mark(ln[0] + '|' + str(c.stage) + '|' + str(c.part)); mark(c.moKey + '|' + str(c.stage) + '|' + str(c.part)); fK = lc(c.moKey); fN = lc(ln[0] + '|' + str(c.stage) + '|' + str(c.part));
        push(['M', detLink(c.order, moLb(c)), str(c.fg) + (c.order.bom ? '  ·  ' + c.order.bom : ''), str(c.part) + (tx ? '' : '  ·  ' + str(c.stage)), fmtInt(planU) + ' unit' + (planU === 1 ? '' : 's') + (mon ? '  ·  ' + mon : ''), '', 'Units: ' + fmtInt(c.qty) + ' ordered  ·  ' + fmtInt(units) + ' complete  ·  ' + fmtInt(c.qty - units) + ' left', '', T[0], T[1], T[2], lz]);
        rows.forEach(push);
      });
    });
    if (!out.length) push(['N', 'No MO has pieces that do not make a whole unit at the end of this day']);
    const day = DWD[ymd(RD)[3]] + ' ' + fmtDMY(RD);
    pcsGotR = got; return pcsMemo = { rows: out, raw: px, at: at, top: 'End of ' + day + '   ·   ' + fmtInt(px.mos) + ' MO' + (px.mos === 1 ? '' : 's') + ' with loose pieces   ·   ' + fmtInt(px.loose) + ' pcs loose   ·   ' + fmtInt(px.left) + ' pcs still to make on these MOs' };
  }
  const piecesOut = piecesTab();
  const gapsOut = gapsTab();
  const dlOut = delayedTab();
  return {
    gaps: gapsOut, pcs: piecesOut, det: detOut, planLinks: planLinks,
    check: selfCheck(dlOut),
    logIJ: logIJ,
    plans: planOut, orders: ordersGrid,
    dr: { top: drTop, summary: summary.map(function (r) { return r.slice(0, 7); }), body: body, seps: drB.seps, mo: moB }, // Beda 05-12 11:24: summary shows only up to Achievement
    mc: { top: mcTop, rows: mc.map(function (r) { return padRow(r, 11); }) },
    // this run's plan sizes (totRow, lastData), a copy: the next run sets the shared layout's again
    dash: dash, mtr: mtrTab(), PLAN: { TX: { ...PLAN.TX }, MB: { ...PLAN.MB }, LV: { ...PLAN.LV } }, src: srcView(),
    dl: dlOut
  };
}
// ---------- Report days + report book (Beda 05-12 16:03) ----------
// logDays: the recorded days (Log dates, not after today), newest first = the Daily Report date drop-down.
// ---------- Dashboard layout (fixed rows / columns: vdash/build_dash.py draws the formats and the charts) ----------
// raw = the numbers of one report day (computeAll) or of a month (monthRaw_); M = null (a day) or { label, n } (a month:
// its name and the number of days worked, Beda 07-12 07:47). dash.blocks = [row, col, values] written as they are.
const LN3N = ['Transformers', 'LV panels', 'Meter boxes'];
const DONE_W = [3, 3, 2, 3, 3]; // Dashboard columns per stage group over C:P (the tiles use the same groups)
const ACH_NOTE = 'average progress of all components, every stage counted'; // the same words wherever Achievement shows (partly done parts count)
const DASH_DEL = 60; // delayed MOs the Dashboard lists (2 rows each, rows 80..199)
function dashPad(rows: Grid, n: number, w: number): Grid { rows = rows.slice(0, n); while (rows.length < n) rows.push(new Array(w).join('.').split('.').map(function () { return ''; })); return rows; }
function buildDash(raw: DashRaw, M: DashMonth | null): Dash {
  const SHF = raw.shf, dB: DashBlock[] = [], n = M ? Math.max(1, M.n) : 1;
  function pc(x: unknown) { return isNum(x) ? Math.round(x * 100) + '%' : ''; }
  function fi(x: Cell) { return isNum(x) ? fmtInt(x) : x; }
  function tiles(row: number, t: Cell[][], w?: number[]) { // tiles from C: label / value / hint; w = columns per tile (default 2 each)
    const a: Grid = [[], [], []];
    t.forEach(function (x, k) { for (let j = 0; j < 3; j++) { a[j].push(x[j]); for (let c = 1; c < (w ? w[k] : 2); c++) a[j].push(''); } });
    dB.push([row, 3, a]);
  }
  // Five plan tiles per line over C:P, day view and month view alike (Beda 07-12 12:16: 'Made today' / 'Today vs target'
  // removed too; 11:41: their month twins): Planned C:E, Done F:H, Remaining I:J, Achievement K:M, Delayed MOs N:P.
  const PLAN_TILES = [3, 3, 2, 3, 3];
  raw.lines.forEach(function (L, i: number) {
    const r = 5 + i * 4;
    if (L.none) { tiles(r, ['Planned', 'Done', 'Remaining', 'Achievement', 'Delayed MOs'].map(function (lb) { return [lb, '—', M ? 'no MOs in this plan month' : 'no open orders']; }), PLAN_TILES); return; }
    tiles(r, [
      ['Planned', L.req, 'units  ·  ' + L.nMO + ' MOs  ·  ' + L.open + ' open'],
      ['Done', L.dn, 'all components finished  ·  to date'],
      ['Remaining', L.left, 'Planned − Done'],
      ['Achievement', pc(L.req ? N('ach' in L ? L.ach : L.dn) / L.req : 0), ACH_NOTE], // Beda 07-12 11:42: say how it is counted (was a bar)
      ['Delayed MOs', L.del, (i === 0 ? (raw.wk ? 'late vs W' + raw.wk : 'late vs weekly plan') : 'late vs plan month') + '  ·  ' + L.prog + ' not late  ·  ' + L.done + ' finished']
    ], PLAN_TILES);
  });
  const when = M ? M.label : (isNum(raw.rd) ? DWD[ymd(raw.rd)[3]] + ' ' + fmtDMY(raw.rd) : '');
  function pcsTxt(s: string) { return SHF ? SHF + ' shift' : 'Day ' + fi(raw.pcsSh[s][0]) + '  ·  Night ' + fi(raw.pcsSh[s][1]); }
  const att = raw.att, wk = M ? 'avg / day  ·  ' : '';
  const per = M ? (M.of || M.label) + ' (' + n + ' day' + (n === 1 ? '' : 's') + ')' : when;
  const days = M && isNum(M.from) && isNum(M.to) && M.from !== M.to ? fmtDM(M.from) + ' to ' + fmtDM(M.to) + ' (' + n + ' days)' : per;
  dB.push([17, 2, [[(M ? 'THE MONTH  ·  ' : 'THE REPORT DAY  ·  ') + when + '  ·  ' + (SHF ? SHF.toUpperCase() + ' SHIFT' : 'DAY + NIGHT')]]]);
  dB.push([18, 2, [[M ? 'MONTH' : 'REPORT DAY'], [M ? M.label : (isNum(raw.rd) ? DWD[ymd(raw.rd)[3]] + ' ' + fmtDM(raw.rd) : '')], [(M ? n + ' days  ·  ' : '') + (SHF ? SHF + ' shift' : 'Day + Night')]]]);
  tiles(18, [
    ['Machines / stations', raw.mach.length, raw.logN + ' log entries' + (raw.logIss ? '  ·  ' + raw.logIss + ' with issues' : '  ·  no issues')],
    ['Pieces cut', raw.pcs.Cutting, pcsTxt('Cutting')],
    ['Pieces bent', raw.pcs.Bending, pcsTxt('Bending')],
    ['Pieces welded', raw.pcs.Welding, raw.wSteps ? '+ ' + fi(raw.wSteps) + ' in MB weld steps' : pcsTxt('Welding')],
    ['Pieces painted', raw.pcs.Painting, pcsTxt('Painting')],
    ['Supplied to Area 2', raw.mtrQ, raw.mtrN + ' MTR lines  ·  ' + (M ? days : 'whole day')],
    ['Workers present', att.TR[0] + att.LV[0], wk + 'TR ' + att.TR[0] + '  ·  LV/MB ' + att.LV[0] + '  ·  absent ' + (att.TR[1] + att.LV[1])]
  ]);
  // section titles say period, unit and scope (Beda 07-12 11:29: no figure may be unclear)
  const scope = M ? 'MOs planned in ' + M.label : 'all plan MOs', upTo = isNum(raw.rd) ? '  ·  up to ' + DWD[ymd(raw.rd)[3]] + ' ' + fmtDMY(raw.rd) : '';
  // each chart has its caption in the cells above it (rows 30 and 45: B, G, L), so it can say the period and the MOs it
  // counts (a chart title cannot follow the pickers)
  function cap3(a: string[]) { return [a[0], '', '', '', '', a[1], '', '', '', '', a[2]]; }
  dB.push([30, 2, [cap3(LN3N.map(function (nm) { return nm + '  ·  units finished by record ' + days + (SHF ? '  ·  ' + SHF + ' shift' : '') + '  ·  ' + (M ? 'MOs planned in ' + M.label : 'all MOs') + '  ·  vs target'; }))]]);
  dB.push([45, 2, [cap3(['Number of MOs by status  ·  ' + scope, 'Units done vs remaining  ·  ' + scope, 'Pieces recorded per stage  ·  ' + per + '  ·  Day vs Night'])]]);
  dB.push([4, 2, [['PLAN STATUS  ·  ' + scope + '  ·  units' + upTo]]]);
  dB.push([22, 2, [['DONE PER STAGE  ·  ' + scope + '  ·  complete units ÷ planned' + upTo]]]);
  dB.push([25, 2, raw.dDone]);
  dB.push([29, 2, [['OUTPUT VS TARGET  ·  ' + per + (SHF ? '  ·  ' + SHF + ' shift' : '') + '  ·  complete units']]]);
  dB.push([61, 2, [['COMPONENT PROGRESS  ·  ' + scope + '  ·  units done ÷ units required' + upTo]]]);
  raw.fixed.forEach(function (b) { dB.push(b); });
  // chart data (hidden S:U). Output vs target: one small table per line, in UNITS against the line's own target
  // (Lists R:S targets: 23 transformers, 4 LV panels, 300 meter boxes a day since D201; x the days worked in a month) (Beda 07-12 12:43: was one % axis)
  raw.lines.forEach(function (L, i: number) { // Finished = the line's units of the MOs in scope (Beda 07-12 13:30: the month view counts the month's MOs only)
    const mk = L.none ? '' : L.mk, tg = N(raw.tgt[i]) * n, lb = N(raw.tgt[i]) ? 'Target  ·  ' + (n > 1 ? n + ' days × ' + fmtInt(raw.tgt[i]) : fmtInt(raw.tgt[i]) + ' a day') : 'Target';
    const rows: Grid = [['', 'Finished by record', 'Target', ''], ['Finished by record' + (isNum(mk) && tg ? '  ·  ' + fmtInt(mk) + ' of ' + fmtInt(tg) : ''), isNum(mk) ? mk : 0, '', ''], [lb, '', tg || 0, '']];
    // TX: the units known complete only from the MTR supply (RULE 4) are NOT a bar on the Dashboard (Beda 08-12 06:00, D149):
    // they stay in Done and are listed on Paper gaps. The fourth row is written empty so the old bar's cells are cleared.
    if (i === 0) rows.push(['', '', '', '']);
    dB.push([46 + i * 5, 19, rows]); // rows 46-49, 51-53, 56-58: an empty row between the tables, else a chart's range grows into the next table when the file's cells are written
  });
  dB.push([41, 19, ['Cutting', 'Bending', 'Welding', 'Painting'].map(function (s) { return [s, raw.pcsSh[s][0], raw.pcsSh[s][1]]; })]);
  return { top: (M ? (M.of ? 'Plan month ' + M.label + '   ·   output of ' + M.of + ', ' : 'Month ' + M.label + '   ·   ') + n + ' days worked' : (isNum(raw.rd) ? 'Report day ' + DWD[ymd(raw.rd)[3]] + ' ' + fmtDMY(raw.rd) : '')) + (SHF ? '   ·   ' + SHF + ' shift' : '   ·   day + night'),
    blocks: dB, raw: raw };
}
// A month = its days added up (made, pieces, MTR, log entries); machines = all that worked in the month; workers = the
// average day; where things stand (plans, to date, delayed MOs) = the last day. raws: one per recorded day, oldest first.
function monthRaw_(raws: DashRaw[], label: string): DashRaw {
  const last = raws[raws.length - 1], m: DashRaw = JSON.parse(JSON.stringify(last)), mach: Record<string, 1> = {};
  let aDays = 0;
  function add(get: (r: DashRaw) => unknown, set: (t: number) => void) { let t = 0; raws.forEach(function (r) { t += N(get(r)); }); set(t); }
  const mon = label && last.byMon ? last.byMon[label] : null; // Beda 07-12 11:12 (D120): the month view = only the MOs planned in that month
  if (mon) { m.lines = JSON.parse(JSON.stringify(mon.lines)); m.dDone = mon.dDone; m.fixed = mon.fixed; }
  function lineOf(r: DashRaw, i: number): Partial<LineFigures> { return mon && r.byMon ? (r.byMon[label] ? r.byMon[label].lines[i] : {}) : r.lines[i]; } // a day stored before D120 has no byMon
  m.lines.forEach(function (L, i) { (['mk', 'mkD', 'mkN', 'sup'] satisfies (keyof LineFigures)[]).forEach(function (k) { add(function (r) { return lineOf(r, i)[k]; }, function (t) { L[k] = t; }); }); });
  (['logN', 'logIss', 'wSteps', 'mtrQ', 'mtrN'] satisfies (keyof DashRaw)[]).forEach(function (k) { add(function (r) { return r[k]; }, function (t) { m[k] = t; }); });
  Object.keys(m.pcs).forEach(function (s) {
    add(function (r) { return r.pcs[s]; }, function (t) { m.pcs[s] = t; });
    [0, 1].forEach(function (k) { add(function (r) { return r.pcsSh[s][k]; }, function (t) { m.pcsSh[s][k] = t; }); });
  });
  raws.forEach(function (r) { r.mach.forEach(function (x) { mach[x] = 1; }); if (r.att.TR[0] + r.att.LV[0] > 0) aDays++; });
  m.mach = Object.keys(mach);
  (['TR', 'LV'] as const).forEach(function (a) { [0, 1].forEach(function (k) { let t = 0; raws.forEach(function (r) { t += r.att[a][k]; }); m.att[a][k] = aDays ? Math.round(t / aDays) : 0; }); });
  return m;
}
// raws: [{ rd, raw }] of the recorded days of one month (one shift), any order; label 'Dec-2026'
function monthDash(raws: DayRaw[], label: string): Dash | null {
  const rs = raws.slice().sort(function (a, b) { return a.rd - b.rd; }).map(function (x) { return x.raw; });
  if (!rs.length) return null;
  const lastRd = rs[rs.length - 1].rd, n = rs.filter(function (r) { return r.logN > 0; }).length, cal = isNum(lastRd) ? monthLabel(lastRd) : label;
  return buildDash(monthRaw_(rs, label), { label: label, n: n, of: cal !== label ? cal : '', from: rs[0].rd, to: rs[rs.length - 1].rd }); // of: the plan month has no days of its own
}
// The day chain (same rows as selfCheck): over the recorded days given ([{ rd, raw }], one shift, any order), every day
// starts where the day before ended, per line, for all MOs and for each plan month. Only days next to each other are
// compared: a supply on a day with no Log in between moves the start of the next recorded day.
function chainCheck(raws: DayRaw[]) {
  const rs = raws.slice().sort(function (a, b) { return a.rd - b.rd; }), bad: string[] = [];
  let n = 0;
  for (let k = 1; k < rs.length; k++) {
    if (rs[k].rd - rs[k - 1].rd !== 1) continue;
    const a = rs[k - 1].raw, b = rs[k].raw;
    ([['all MOs', a.lines, b.lines]] as [string, LineFigures[], LineFigures[]][]).concat(Object.keys(b.byMon || {}).filter(function (lb) { return a.byMon && a.byMon[lb]; }).map(function (lb): [string, LineFigures[], LineFigures[]] { return [lb, a.byMon[lb].lines, b.byMon[lb].lines]; }))
      .forEach(function (sc) { sc[2].forEach(function (L, i: number) {
        n++;
        if (L.st !== sc[1][i].dn) bad.push(fmtDM(rs[k].rd) + ' line ' + (i + 1) + ' ' + sc[0] + ': starts ' + L.st + ', the day before ended ' + sc[1][i].dn);
      }); });
  }
  return [checkRow('Day chain', bad, 'Done at start of a day = Done at the end of the day before (' + n + ' line-days)')];
}
// One row of the consistency check: [check, 'OK' | 'FAIL', what is compared + what is off]. The Rules tab splits the text at '   ·   '.
function checkRow(name: string, bad: string[], what: string): Cell[] { return [name, bad.length ? 'FAIL' : 'OK', what + (bad.length ? '   ·   ' + bad.length + ' off: ' + bad.slice(0, 5).join(', ') : '')]; }
// the plan months of a day's dashboard numbers ('Nov-2026', 'Dec-2026'), newest first: the Dashboard month picker lists them
function planMonths(raw: Pick<DashRaw, 'byMon'> | null | undefined) { return monthsSort(Object.keys(raw && raw.byMon || {})); }

function logDays(inp: { log?: Grid }, today?: number, max?: number) {
  const seen: Record<number, 1> = {};
  (inp.log || []).forEach(function (r) { const d = r[LOG_COLS.date]; if (typeof d === 'number' && d > 0 && (!today || d <= today)) seen[Math.floor(d)] = 1; });
  return Object.keys(seen).map(Number).sort(function (a, b) { return b - a; }).slice(0, max || 1e9);
}

export { computeAll, logDays, monthDash, planMonths, chainCheck, VER, PCS_GID, DET_GID, SRC_GID };
