// The engine's inputs as rows of the database (TrackRow) and back. Each input tab of the planning sheet is kept row by
// row, in its order: `rowNo` is the row's place in its tab (Log row n = the sheet's row n + 2, the row the reports cite),
// `cells` its values exactly as the engine reads them. Pure: no database here (lib/server/tracking.ts reads and writes).
import type { Cell, Grid, TrackInputs } from "./engine";

/** The input tabs, by the key a row is stored under. */
export const INPUT_TABS = ["lists", "plan:TX", "plan:MB", "plan:LV", "calc", "log", "pmap", "att", "zero", "rem", "fgt", "mof", "weekly", "mtr"] as const;
export type InputTab = (typeof INPUT_TABS)[number];

/** What is not a row: the report day and shift the sheet was on, and whether the MTR import was broken. */
export interface InputsMeta { rd: number | ""; shift: string; mtrError: boolean }

export interface InputRow { tab: InputTab; rowNo: number; cells: Cell[] }

const gridOf = (inp: TrackInputs, tab: InputTab): Grid =>
  tab.startsWith("plan:") ? inp.plans[tab.slice(5) as "TX" | "MB" | "LV"] : (inp[tab as Exclude<InputTab, `plan:${string}`>] as Grid);

/** The inputs as rows, every tab in its order. */
export function toRows(inp: TrackInputs): { meta: InputsMeta; rows: InputRow[] } {
  const rows: InputRow[] = [];
  for (const tab of INPUT_TABS) (gridOf(inp, tab) ?? []).forEach((cells, rowNo) => rows.push({ tab, rowNo, cells }));
  return { meta: { rd: inp.rd, shift: inp.shift, mtrError: inp.mtrError }, rows };
}

/** The rows back as the engine's inputs: each tab's rows in `rowNo` order (a missing tab = no rows). */
export function fromRows(meta: InputsMeta, rows: readonly InputRow[]): TrackInputs {
  const by = new Map<InputTab, InputRow[]>(INPUT_TABS.map((t) => [t, []]));
  for (const r of rows) by.get(r.tab)?.push(r);
  const grid = (t: InputTab): Grid => (by.get(t) ?? []).sort((a, b) => a.rowNo - b.rowNo).map((r) => r.cells);
  return {
    rd: meta.rd,
    shift: meta.shift,
    mtrError: meta.mtrError,
    lists: grid("lists"),
    plans: { TX: grid("plan:TX"), MB: grid("plan:MB"), LV: grid("plan:LV") },
    calc: grid("calc"),
    log: grid("log"),
    pmap: grid("pmap"),
    att: grid("att"),
    zero: grid("zero"),
    rem: grid("rem"),
    fgt: grid("fgt"),
    mof: grid("mof"),
    weekly: grid("weekly"),
    mtr: grid("mtr"),
  };
}

/** A voided row in the inputs (H4): blank cells in its place, so it counts as never recorded and every other row keeps
 *  its place (the engine's row references, logIJ, stay on their rows). */
export const voidedCells = (cells: readonly Cell[]): Cell[] => cells.map(() => "");
