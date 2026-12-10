// The Pieces tab: MOs with pieces that do not make a whole unit yet, and the links to their blocks (H5 S2; the grid goes to
// the Excel writer in S4).
import { col, eq, lc, padRow, str, fmtInt, type Cell, type Grid } from "../values";
import { WEEKDAY_SHORT as DWD } from "../../../domain/rules/calendar";
import { fmtDMY, ymd } from "../dates";
import { PLAN, STAGE_ORDER, type Line } from "../layout";
import { bomKey } from "../stages";
import { PCS_GID, blockEnd, linkAt } from "./links";
import { keyMark, lineGrp } from "./format";
import type { OrderStage, Order, PartsMap, CalcNum, PcsGot, PiecesView, ReportDay } from "../types";

export interface PiecesReportDeps extends ReportDay {
  PCS_R0: number;
  byZ: Record<string, OrderStage[]>;
  detLink: (o: Order | null | undefined, v: Cell, g?: Cell, f?: Cell) => Cell;
  legName: Record<string, string>;
  pcsDone: (c: OrderStage, map: PartsMap, n: number, units: number, loose: number, END: number) => number;
  pcsGot: (END: number, F: CalcNum) => Record<string, PcsGot>;
}

export function piecesReport(ctx: PiecesReportDeps) {
  const { PCS_R0, RD, byZ, detLink, legName, pcsDone, pcsGot, rdNum } = ctx;
  let pcsMemo: PiecesView | null = null, pcsGotR: Record<string, PcsGot> | null = null; // one Pieces tab per run, and the loose pieces it found (the Sources tab reads them)

  // A piece cell links to its rows on the Pieces tab (Beda 08-12 09:42, D153): the MO's rows (MO Items), else the line's
  // first MO with that component + stage, else the line's section. TX Bending = Cutting (D148): the Cutting rows.
  // The sheet takes the formula as it is (rsShow_); the Excel file turns it into a link to its own Pieces tab (rsFormula_).
  function pcsAt(r: number) { const pr = piecesTab().rows, t = pr[r - 4] && pr[r - 4][0]; return linkAt(PCS_GID, r, blockEnd(pr, r, t === 'S' ? ['S'] : ['M', 'S'])); } // an MO + component: its part lines; a line: its section
  function pcsLink(v: Cell, line: Cell, stage: Cell, part: Cell, moKey?: Cell) {
    if (typeof v !== 'string' || v.indexOf('pcs') < 0) return v;
    const at = piecesTab().at, ln = lineGrp(line), st = ln === 'TX' && eq(stage, 'Bending') ? 'Cutting' : str(stage);
    const r = (moKey && at[lc(moKey + '|' + st + '|' + str(part))]) || at[lc(ln + '|' + st + '|' + str(part))] || at[lc(ln)];
    return r ? '=HYPERLINK("' + pcsAt(r) + '","' + v.replace(/"/g, '""') + '")' : v;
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
  return { pcsAt, piecesTab, pcsLink, piecesGot: function () { piecesTab(); return pcsGotR; } };
}
