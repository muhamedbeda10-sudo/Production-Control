// Picking rows in a list table as in Excel (#931, Beda 16-12): a click picks one row, Ctrl / ⌘ + click adds or takes
// one off, Shift + click picks the run from the last row clicked; ↑ ↓ move the current row. Pure: ids in, ids out.

export interface RowPick {
  picked: readonly number[]; anchor: number | null;
  /** picked by the paper opened (all its rows), not by the person: the keys (E, Delete) act on the row clicked only */
  auto?: boolean;
}

export const NO_PICK: RowPick = { picked: [], anchor: null };

/** The rows picked after a click on `id`, in the table's order `order` (the rows shown). */
export function pickRow(p: RowPick, order: readonly number[], id: number, how: { add?: boolean; run?: boolean } = {}): RowPick {
  if (how.run && p.anchor !== null && order.includes(p.anchor)) {
    const a = order.indexOf(p.anchor), b = order.indexOf(id);
    const run = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    return { picked: how.add ? [...new Set([...p.picked, ...run])] : run, anchor: p.anchor };
  }
  if (how.add) return { picked: p.picked.includes(id) ? p.picked.filter((x) => x !== id) : [...p.picked, id], anchor: id };
  return { picked: [id], anchor: id };
}

/** The row one step up (-1) or down (+1) from the current one (the last picked), in the table's order; the first row
 *  when none is current. Null when the table is empty. */
export function stepRow(p: RowPick, order: readonly number[], dir: -1 | 1): number | null {
  if (!order.length) return null;
  const at = p.anchor === null ? -1 : order.indexOf(p.anchor);
  if (at < 0) return order[dir === 1 ? 0 : order.length - 1];
  return order[Math.max(0, Math.min(order.length - 1, at + dir))];
}

/** The picked rows that are still shown (a filter or a refresh may hide some), in the table's order. */
export const pickedShown = (p: RowPick, order: readonly number[]): number[] => order.filter((id) => p.picked.includes(id));

/** The sum of a figure over rows, blanks left out: the Total row of a list and the sum of the rows picked. */
export function sumOf<T>(rows: readonly T[], value: (r: T) => number | null | undefined): number {
  let s = 0;
  for (const r of rows) { const v = value(r); if (typeof v === "number" && Number.isFinite(v)) s += v; }
  return s;
}

/** The paper one step before (-1) or after (+1) `current` in the order the rows show them (each paper once). */
export function stepPaper(papers: readonly number[], current: number | null, dir: -1 | 1): number | null {
  const list = [...new Set(papers)];
  if (!list.length) return null;
  const at = current === null ? -1 : list.indexOf(current);
  if (at < 0) return list[dir === 1 ? 0 : list.length - 1];
  return list[(at + dir + list.length) % list.length];
}
