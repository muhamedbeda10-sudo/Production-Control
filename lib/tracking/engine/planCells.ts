// The plans' done cells as the plan shows them, the TX status column (D139: Finished = every applicable cell full) and the
// MB / LV total rows (H5 S2).
import { blank, col, eq, isNum, padRow, type Grid } from "./values";

import { PLAN, type Line } from "./layout";

import type { OrderStage, Order, TrackInputs, PlanOut } from "./types";

export interface PlanCellsOfDeps {
  calc: OrderStage[];
  inp: TrackInputs;
  naCells: [Order, number][];
}

export function planCellsOf(ctx: PlanCellsOfDeps) {
  const { calc, inp, naCells } = ctx;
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
  return { txStatus, planOut };
}
