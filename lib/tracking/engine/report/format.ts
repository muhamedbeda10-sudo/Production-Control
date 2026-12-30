// Formatting helpers of the report grids (H5 S2; the grids themselves move to the Excel writer in S4).
import { isoDay } from "../dates";
import { lvBendingIsCutting } from "../../../domain/rules/lvBending";
import { blank, eq, fmtInt, lc, padRow, str, trimS, isNum, type Cell, type Grid } from "../values";
import type { Order, PartsMap, Rows } from "../types";
import { isNK } from "../stages";

export function keysOf(o: object | null | undefined) { return o ? Object.keys(o) : []; }
export function keyMark(map: PartsMap, n: number) { // Pieces + Details part lines: does this part make the unit? (Beda 09-12 07:42, D202; a map with no key part: every part counts, D098)
  return isNK(map, n) ? '  ·  not key' : '  ·  KEY';
}
// Report-day cell (Beda 06-12 04:04 + 04:15): '10 units + 16 pcs (8 × Part 1 Top plate, 8 × Part 3 Side plate)', or 'N pcs (...)'
// when no whole unit was made from the day's own parts; no fractions. lefts = [{q, nm}] of one or more buckets.
export function pcsCell(units: Cell, lefts: { q: number; nm: string }[]) {
  const by: Record<string, number> = {}, ord: string[] = [];
  lefts.forEach(function (x) { if (!(x.nm in by)) { by[x.nm] = 0; ord.push(x.nm); } by[x.nm] += x.q; });
  function pn(nm: string) { const m = /^Part (\d+)/.exec(nm); return m ? +m[1] : 1e9; }
  ord.sort(function (a, b) { return pn(a) - pn(b); });
  const tot = ord.reduce(function (t, nm) { return t + by[nm]; }, 0);
  if (!tot) return units;
  return (isNum(units) && units > 0 ? fmtInt(units) + ' units + ' : '') + fmtInt(tot) + ' pcs'; // counts only, no part names (Beda 06-12 04:35)
}
// The stage whose figure the report shows for a line's `stage`: Bending reads the Cutting on a line whose bending is its
// cutting in the report: TX (the engine's own rule, ADR 0018: its Bending is the Cutting copy already) and, on the report days
// before 29-12, USS (ADR 0104; its own papers since, ADR 0151). PSS and MB keep their own bending. `day` = the report day.
export function reportStageOf(line: Cell, stage: Cell, day: Cell): string {
  const asCut = eq(stage, 'Bending') && (eq(line, 'TX') || (eq(line, 'USS') && !(isNum(day) && !lvBendingIsCutting(isoDay(day)))));
  return asCut ? 'Cutting' : str(stage);
}
export function lineGrp(l: Cell) { return l === 'TX' || l === 'MB' ? l : 'LV'; } // a line's section on the Pieces tab
// ---------- aggregates used by reports ----------
export function onLine(o: Order, ls: Cell[]) { return ls.some(function (l) { return eq(o.lineLabel, l); }); }
// a key that keeps numbers and text apart, text case-blind (the sums behind cp / hasLS in core.ts)
export function ek(x: Cell) { return isNum(x) ? 'n' + x : 't' + lc(str(x)); }
// One shade per group, alternating (Beda 07-12 12:30: the rows of one project / MO read as one block): every second group
// carries its row tags in lower case. Tag tests are case-blind in the sheet and in the file ('P' = 'p'); only the band
// colour rule reads the case. starts(row): true = a new group, false = same group, undefined = not a list row.
export function bandRows<T extends Cell[]>(rows: T[], starts: (r: T) => boolean | undefined) {
  let band = 0;
  rows.forEach(function (r) { const g = starts(r); if (g === undefined) return; if (g) band++; if (band % 2 === 0) r[0] = str(r[0]).toLowerCase(); });
  return rows;
}
export function bandPQ(r: Cell[]) { return r[0] === 'P' ? true : (r[0] === 'Q' ? false : undefined); } // P = a group's first row, Q = its next rows
export function fgBomS(fgCell: Cell, bomCell: Cell) { // one code: FG-12007 + BOM 12007E17M15 -> FG-12007E17M15 (Beda 05-12; every report tab, Beda 16:23)
  const fg = str(fgCell), bom = trimS(bomCell);
  if (blank(bom) || eq(bom, fg)) return fg;
  const m = fg.match(/^(.*?)(\d+)$/);
  return m && bom.indexOf(m[2]) === 0 ? m[1] + bom : fg + '  ·  ' + bom;
}
export function pctTxt(x: Cell) { return isNum(x) ? Math.round(x * 100) + '%' : x; } // text, so the column needs no % format (attendance shares it)
export function stack(secs: Rows[]) { // seps: column separators per section {r0 (0-based body row of its group header), n rows, cols}
  let b: Grid = [];
  const sp: { r0: number; n: number; cols: number[] }[] = [];
  secs.forEach(function (sec) { if (sec.seps) sp.push({ r0: b.length + 1, n: sec.length - 1, cols: sec.seps }); b = b.concat(sec); });
  const w = b.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
  return { body: b.map(function (r) { return padRow(r, w); }), seps: sp };
}
export function byName(a: string, b: string) { return a < b ? -1 : a > b ? 1 : 0; }
// ---------- the Dashboard sheet's layout ----------
export const DONE_W = [3, 3, 2, 3, 3]; // Dashboard columns per stage group over C:P (the tiles use the same groups)
export const DASH_DEL = 60; // delayed MOs the Dashboard lists (2 rows each, rows 80..199)
export function dashPad(rows: Grid, n: number, w: number): Grid { rows = rows.slice(0, n); while (rows.length < n) rows.push(new Array(w).join('.').split('.').map(function () { return ''; })); return rows; }
