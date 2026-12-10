// Links from the plans and report tabs to an MO's block on the Details tab (D160, D203; H5 S2).
import { blank, isNum, lc, str, type Cell, type Grid } from "../values";

import { DET_GID, blockEnd, linkAt } from "./links";

import type { Order } from "../types";

export interface DetailLinksOfDeps {
  detOut: { rows: Grid; at: Record<string, number>; top: string; };
}

export function detailLinksOf(ctx: DetailLinksOfDeps) {
  const { detOut } = ctx;

  function detRow(o: Order, g?: Cell, f?: Cell): number | undefined { return detOut.at[lc(o.key + (g === undefined ? '' : '|' + str(g) + (f === undefined ? '' : '|' + str(f))))]; }
  function detF(row: number, v: Cell) { // a link to a Details row; a number stays a number
    const t = isNum(v) ? String(v) : '"' + str(v).replace(/"/g, '""').replace(/\n/g, '"&CHAR(10)&"') + '"';
    const tag = detOut.rows[row - 4] && detOut.rows[row - 4][0];
    return '=HYPERLINK("' + linkAt(DET_GID, row, blockEnd(detOut.rows, row, tag === 'M' ? ['M', 'S'] : ['C', 'M', 'S', 'N', 'L', 'H'])) + '",' + t + ')'; // an MO: its whole page; a component: its lines
  }
  function detLink(o: Order | null | undefined, v: Cell, g?: Cell, f?: Cell): Cell { const r = o && !blank(v) ? detRow(o, g, f) : null; return r && typeof v === 'string' && v.indexOf('=') !== 0 ? detF(r, v) : v; }
  return { detRow, detF, detLink };
}
