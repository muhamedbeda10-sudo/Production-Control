// The stage rows of every MO: one OrderStage per MO x component x stage of the plans, with the opening typed for it;
// new orders get theirs from the model (H5 S2).
import { N, col, eq, isNum, lc, str, type Cell } from "./values";
import { LINES, type Line } from "./layout";
import type { Routing } from "../../domain/rules/routing";
import type { OrderStage, Order } from "./types";
import type { StageRow } from "./inputs/tables";

/** A stage group's key, FG | stage | part (the order stage's `groupKey`; a paper's group by its FG). */
export const groupKeyOf = (fg: Cell, stage: Cell, part: Cell): string => str(fg) + '|' + str(stage) + '|' + str(part);
export interface OrderStagesOfDeps {
  newKeys: Record<Line, [number, Cell][]>;
  orderByKey: Record<string, Order>;
  perUnit: Record<string, Cell>;
  routing: Routing;
  stageIn: StageRow[];
}

export function orderStagesOf(ctx: OrderStagesOfDeps) {
  const { newKeys, orderByKey, perUnit, routing, stageIn } = ctx;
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
  // also when typed after the MO got its Calc rows): it never counts in Done, Achievement or the stage units
  const naCells: [Order, number][] = []; // [order, plan column] of the cells a part never passes (its routing has no such stage): written as '-'
  calc = calc.filter(function (c) {
    const o = orderByKey[lc(c.moKey)]; if (!o) return false;
    if (routing.noStage(o.line, c.part, c.stage)) { if (isNum(c.planCol)) naCells.push([o, c.planCol]); return false; }
    const v = isNum(c.planCol) ? col(o.row, c.planCol) : ''; return v !== '-' && v !== 'OSP';
  });
  calc.forEach(function (c) {
    const o = orderByKey[lc(c.moKey)];
    c.order = o; c.line = o.line; c.fg = o.fg; c.qty = N(o.qtyRaw); c.seq = o.seq;
    c.opening = c.openingTyped = N(c.openingCell); c.needed = Math.max(c.qty - c.opening, 0); // Ht: the opening as typed (Hn of a TX Bending / Cutting pair becomes the larger of the two)
    c.groupKey = groupKeyOf(c.fg, c.stage, c.part);
    c.perUnit = perUnit.hasOwnProperty(lc(str(c.line) + '|' + str(c.part))) ? perUnit[lc(str(c.line) + '|' + str(c.part))] : '';
  });
  function txTwins(f: (bend: OrderStage, cut: OrderStage) => void) { // TX Cutting / Bending rows of the same MO + component (bending = cutting, D105 + D148)
    const cut: Record<string, OrderStage> = {}; calc.forEach(function (c) { if (c.order.tab === 'TX' && eq(c.stage, 'Cutting')) cut[lc(c.moKey) + '|' + lc(str(c.part))] = c; });
    calc.forEach(function (c) { const k = cut[lc(c.moKey) + '|' + lc(str(c.part))]; if (k && c.order.tab === 'TX' && eq(c.stage, 'Bending')) f(c, k); });
  }
  // opening balance: Bending = Cutting, the larger of the two typed (D105, D148)
  txTwins(function (b, c) { const h = Math.max(b.opening, c.opening); [b, c].forEach(function (x) { if (x.opening < h) { x.opening = h; x.needed = Math.max(x.qty - h, 0); } }); });
  return { calc, txTwins, naCells };
}
