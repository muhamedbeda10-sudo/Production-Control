// The plans' done cells as the plan shows them, the TX status column (D139: Finished = every applicable cell full) and the
// MB / LV total rows (H5 S2).
import { blank, col, eq, isNum, padRow, type Grid, lc, str, fmtInt, type Cell } from "./values";
import { PLAN, type Line, LVP, MBP, STAGES4 } from "./layout";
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

export interface FillPlanRowsDeps {
  calcByKey: Record<string, OrderStage[]>;
  orders: Order[];
  planOut: Record<Line, PlanOut>;
}

export function fillPlanRows(ctx: FillPlanRowsDeps) {
  const { calcByKey, orders, planOut } = ctx;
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

}
