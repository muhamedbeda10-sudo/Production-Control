// The Dashboard laid out from a day's or a month's numbers (dashLayoutReport), a month added up from its days, the day chain
// check, the plan months of a day (H5 S2).
import { N, isNum, fmtInt, type Cell, type Grid } from "../values";
import { WEEKDAY_SHORT as DWD } from "../../../domain/rules/calendar";
import { fmtDM, fmtDMY, monthLabel, monthsSort, ymd } from "../dates";
import type { LineFigures, DashBlock, DashRaw, DashMonth, Dash, DayRaw } from "../types";
import { checkRow } from "../checks";

// ---------- Report days + report book (Beda 05-12 16:03) ----------
// logDays: the recorded days (Log dates, not after today), newest first = the Daily Report date drop-down.
// ---------- Dashboard layout (fixed rows / columns: vdash/build_dash.py draws the formats and the charts) ----------
// raw = the numbers of one report day (computeAll) or of a month (monthRaw_); M = null (a day) or { label, n } (a month:
// its name and the number of days worked, Beda 07-12 07:47). dash.blocks = [row, col, values] written as they are.
const LN3N = ['Transformers', 'LV panels', 'Meter boxes'];
const ACH_NOTE = 'average progress of all components, every stage counted'; // the same words wherever Achievement shows (partly done parts count)
export function dashLayoutReport(raw: DashRaw, M: DashMonth | null): Dash {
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
export function monthDash(raws: DayRaw[], label: string): Dash | null {
  const rs = raws.slice().sort(function (a, b) { return a.rd - b.rd; }).map(function (x) { return x.raw; });
  if (!rs.length) return null;
  const lastRd = rs[rs.length - 1].rd, n = rs.filter(function (r) { return r.logN > 0; }).length, cal = isNum(lastRd) ? monthLabel(lastRd) : label;
  return dashLayoutReport(monthRaw_(rs, label), { label: label, n: n, of: cal !== label ? cal : '', from: rs[0].rd, to: rs[rs.length - 1].rd }); // of: the plan month has no days of its own
}
// The day chain (same rows as consistencyChecks): over the recorded days given ([{ rd, raw }], one shift, any order), every day
// starts where the day before ended, per line, for all MOs and for each plan month. Only days next to each other are
// compared: a supply on a day with no Log in between moves the start of the next recorded day.
export function chainCheck(raws: DayRaw[]) {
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
// the plan months of a day's dashboard numbers ('Nov-2026', 'Dec-2026'), newest first: the Dashboard month picker lists them
export function planMonths(raw: Pick<DashRaw, 'byMon'> | null | undefined) { return monthsSort(Object.keys(raw && raw.byMon || {})); }
