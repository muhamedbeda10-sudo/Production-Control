// The Delayed MOs tab: MOs past their due day, records placed below a later stage, supplied with no painting record (H5 S2).
import { N, blank, eq, isNum, padRow, stableSort, str, trimS, fmtInt, type Cell, type Grid } from "../values";
import { fmtDMY } from "../dates";


import { pctTxt } from "./format";
import type { LogExtra, Order, Placed } from "../types";

import type { ProductionRecord } from "../inputs/tables";

import type { ReportDay } from "../types";
export interface DelayedDeps extends ReportDay {
  DELAY_LINES: string[];
  SHOW_REVIEW: boolean;
  detLink: (o: Order | null | undefined, v: Cell, g?: Cell, f?: Cell) => Cell;
  fgBom: (o: Order) => string;
  isOk: (i: number) => boolean;
  log: ProductionRecord[];
  logX: LogExtra[];
  notPlacedWhy: (i: number) => [number, string] | null;
  openOf: (o: Order) => [string, string];
  orders: Order[];
  placedRow: (Placed | null)[];
}

export function delayedReport(ctx: DelayedDeps) {
  const { DELAY_LINES, RD, SHOW_REVIEW, detLink, fgBom, isOk, log, logX, notPlacedWhy, openOf, orders, placedRow, rdNum } = ctx;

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
  return { delayedTab };
}
