// What an MO still has open: the first stage not finished (why it is late) and the components not done yet (Beda 05-12
// 20:11; the Delayed MOs tab and the Dashboard's delayed list; H5 S2).
import { eq, isNum, lc, str, fmtInt } from "./values";

import { LVP, MBP, STAGES, TXP } from "./layout";

import { SVERB } from "./stages";

import type { OrderStage, Order } from "./types";

export interface OpenWorkOfDeps {
  calcByKey: Record<string, OrderStage[]>;
}

export function openWorkOf(ctx: OpenWorkOfDeps) {
  const { calcByKey } = ctx;

  // Beda 05-12 20:11: each delayed MO gets a second line: why it is late (first stage still open) + what is not finished yet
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
  return { openOf };
}
