// A report table's Total row (ADR 0107): the sum of its total columns over the rows given, one rule for the server's
// table (every row) and the screen's (the rows its filters and search leave). Pure, light: the screen imports it.

import type { Cell, ColumnView } from "./run";
import { formatValue } from "./template";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** `total` names the columns summed (a number in its cell); each is the sum of those cells of `rows`. */
export function totalOf(total: readonly Cell[] | null, columns: readonly Pick<ColumnView, "format">[], rows: readonly { cells: readonly Cell[] }[]): Cell[] | null {
  if (!total) return null;
  return total.map((c, i) => {
    if (typeof c.v !== "number") return c;
    const s = rows.reduce((a, r) => a + (num(r.cells[i]?.v) ?? 0), 0);
    return { v: s, t: formatValue(s, columns[i].format) };
  });
}
