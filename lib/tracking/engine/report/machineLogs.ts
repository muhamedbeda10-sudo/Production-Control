// The Machine Logs tab: what each machine made on the report day, by shift, down to the part # (mgmt report 05-12; H5 S2).
import { paperPieces } from "../../../domain/rules/partNumbers";
import { N, blank, col, eq, isNum, lc, str, type Cell, type Grid } from "../values";
import { LINE_ORDER, PLAN, STAGE_ORDER } from "../layout";
import { onPress } from "../stages";
import type { Routing } from "../../../domain/rules/routing";
import { bandRows, byName, fgBomS } from "./format";
import type { McRow, Shift, LogRow, ReportDay, LogView } from "../types";
import type { MachineCell } from "../result";

export interface MachineLogsReportDeps extends ReportDay, LogView {
  routing: Routing;
  PCS_ONLY: string;
  SHF: Shift;
  SHT: string;
  isOk: (i: number) => boolean;
  partsLabel: (part: Cell, nos: number[]) => string;
  pieceWork: (r: LogRow, i: number) => boolean;
}

export function machineLogsReport(ctx: MachineLogsReportDeps) {
  const { PCS_ONLY, RD, SHF, SHT, isOk, log, logIJ, logX, partsLabel, pieceWork, rdNum, routing } = ctx;
  // ---------- Machine Logs (mgmt report 05-12; parts 05-12 15:01): what each machine made, by shift, down to the part # ----------
  function moOf(i: number) { const x = logX[i]; return x.order ? str(col(x.order.row, PLAN[x.order.tab].mo)) : ''; }
  function fgbOf(i: number) { const x = logX[i], E = log[i].fg, b = x.bom || (x.order && x.order.bom) || (x.model && !eq(x.model, E) ? x.model : ''); return fgBomS(E, b); }
  const mcG: Record<string, Record<string, Record<string, McRow>>> = {}, mcStages = ['Cutting', 'Pressing'].concat(STAGE_ORDER.slice(1)), mcMach: Record<string, 1> = {}, mcTot = [0, 0];
  log.forEach(function (r, i) {
    if (!isOk(i) || !rdNum || r.date !== RD || !isNum(r.qty)) return;
    let st = str(r.stage); const m = blank(r.machine) ? '(no machine)' : str(r.machine), night = eq(r.shift, 'Night') ? 1 : 0;
    if (SHF && (night ? 'Night' : 'Day') !== SHF) return; // report shift filter (Beda 16:23: every report tab)
    if (eq(st, 'Bending') && eq(logIJ[i][1], 'MB') && routing.pressed('MB', r.part) && onPress(r)) st = 'Pressing'; // as the Daily Report's Pressing: what the press made, not its parts bent on a press brake
    if (!pieceWork(r, i)) return; // Machine Logs = only work done by the piece on a machine / station (Beda 05-12 16:53)
    const pl = logX[i].partNos.length ? partsLabel(r.part, logX[i].partNos) : logX[i].programs ? 'program runs' : (logIJ[i][0].indexOf(PCS_ONLY) === 0 ? 'pieces' : 'whole');
    if (mcStages.indexOf(st) < 0) mcStages.push(st);
    const g = (mcG[st] = mcG[st] || {}), mm = (g[m] = g[m] || {}), k = [logIJ[i][1], fgbOf(i), moOf(i), str(r.part), pl].join('|');
    const x: McRow = (mm[k] = mm[k] || { line: logIJ[i][1], fg: fgbOf(i), ref: moOf(i), part: r.part, pl: pl, q: [0, 0], note: [], rows: [] });
    const pc = paperPieces(N(r.qty), logX[i].partNos); x.q[night] += pc; mcTot[night] += pc; mcMach[m] = 1; x.rows.push(i); // pieces: 10 x parts 1-5 = 50
    let nt = str(r.note); if (logIJ[i][0] !== '✓') nt = (nt ? nt + ' · ' : '') + logIJ[i][0].slice(4);
    if (nt && x.note.indexOf(nt) < 0) x.note.push(nt);
  });
  let mc: Grid = [];
  const cells: { cell: MachineCell; rows: number[] }[] = []; // the same rows by name and their Log rows, for the production report (#802)
  mcStages.forEach(function (st) {
    const g = mcG[st]; if (!g) return;
    const ms = Object.keys(g).sort(byName), sd = [0, 0], blk: Grid = [];
    ms.forEach(function (m) {
      const ks = Object.keys(g[m]).sort(function (a, b) {
        const la = LINE_ORDER.indexOf(a.split('|')[0]), lb = LINE_ORDER.indexOf(b.split('|')[0]); return (la - lb) || byName(a, b);
      }), md = [0, 0];
      ks.forEach(function (k, j) {
        const x = g[m][k]; md[0] += x.q[0]; md[1] += x.q[1];
        cells.push({ cell: { stage: st, machine: m, line: str(x.line), fgBom: x.fg, mo: x.ref, part: str(x.part), parts: x.pl, day: x.q[0], night: x.q[1], key: lc(st + '|' + m + '|' + k) }, rows: x.rows });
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
  return { mcMach, mcTop, mc, machineCells: cells };
}
