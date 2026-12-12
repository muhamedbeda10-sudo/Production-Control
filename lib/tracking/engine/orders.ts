// The plan rows as orders: one Order per MO row of the TX, MB and LV plans, keyed by its MO key (H5 S2).
import { blank, col, lc, str, type Cell } from "./values";
import { LINES, PLAN, type Line } from "./layout";
import { stageRows } from "./inputs/tables";
import { moKey } from "./inputs/text";
import type { Order, TrackInputs } from "./types";

export interface OrdersOfDeps {
  inp: TrackInputs;
  /** The first oven day of the first weekly sheet each MO appears in (weekBacklog.ts firstSheetDayOf). */
  firstSheetDay: ReadonlyMap<string, number>;
}

const NO_SHEET = 99999; // an MO in no weekly sheet: after every sheet's day

export function ordersOf(ctx: OrdersOfDeps) {
  const { inp, firstSheetDay } = ctx;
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
      // oldest week first (ADR 0047): TX by the first weekly sheet the MO is in (its first oven day; none = after them), LV / MB
      // by their plan's week; then the plan row
      o.seq = tab === 'TX' ? (firstSheetDay.get(moKey(col(row, P.mo))) ?? NO_SHEET) * 10000 + (r + 1) + P.orderAdd : weekNo(col(row, P.week as number)) * 1000 + (r + 1) + P.orderAdd;
      orders.push(o); orderByKey[lc(k)] = o;
      if (!blank(fg)) fgTab[tab][lc(fg)] = o.line;
    }
  });
  return { stageIn, orderByKey, newKeys, orders, fgTab };
}
/** The week number of a plan row's week cell ('WEEK 49' -> 49); 99 when there is none. */
export function weekNo(b: Cell): number { if (blank(b)) return 99; const v = Number(str(b).replace(/WEEK /g, '')); return str(b).replace(/WEEK /g, '').trim() !== '' && isFinite(v) ? v : 99; }
