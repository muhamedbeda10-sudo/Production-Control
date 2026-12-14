// The engine's inputs as rows of the database (TrackRow) and back. Each input tab of the planning sheet is kept row by
// row, in its order: `rowNo` is the row's place in its tab (Log row n = the sheet's row n + 2, the row the reports cite),
// `cells` its values exactly as the engine reads them. Pure: no database here (lib/server/tracking.ts reads and writes).
import type { Cell, Grid, TrackInputs } from "./engine";

/** The input tabs, by the key a row is stored under. */
export const INPUT_TABS = ["lists", "plan:TX", "plan:MB", "plan:LV", "calc", "log", "pmap", "att", "zero", "rem", "fgt", "mof", "weekly", "mtr", "count"] as const;
export type InputTab = (typeof INPUT_TABS)[number];

/** What is not a row: the report day and shift the sheet was on, and whether the MTR import was broken. */
export interface InputsMeta { rd: number | ""; shift: string; mtrError: boolean }

/** A stored row (TrackRow or an export of it). `origin` and `voidedAt` are read when given (counted()). */
export interface InputRow { tab: InputTab; rowNo: number; cells: Cell[]; origin?: string | null; voidedAt?: Date | string | null }

/** The origin of a row kept but never counted: an MTR row the MTR sheet no longer has (D224, docs/features/23-mtr-sync.md). */
export const MTR_GONE = "sheet-gone";

/** The rows the engine counts, as a part of a Prisma `where`: EVERY reader of TrackRow spreads it (`{ ...COUNTED, tab }`),
 *  or names its origins itself, or says `// every origin:` and why (tests/trackRowReaders.test.ts fails otherwise). */
export const COUNTED = { origin: { not: MTR_GONE } } as const;

/** The same rule on a row read (an export, a file): a row with origin MTR_GONE is not counted. */
export const counted = (r: { origin?: string | null }): boolean => r.origin !== MTR_GONE;

const gridOf = (inp: TrackInputs, tab: InputTab): Grid =>
  tab.startsWith("plan:") ? inp.plans[tab.slice(5) as "TX" | "MB" | "LV"] : (inp[tab as Exclude<InputTab, `plan:${string}`>] as Grid);

/** The inputs as rows, every tab in its order. */
export function toRows(inp: TrackInputs): { meta: InputsMeta; rows: InputRow[] } {
  const rows: InputRow[] = [];
  for (const tab of INPUT_TABS) (gridOf(inp, tab) ?? []).forEach((cells, rowNo) => rows.push({ tab, rowNo, cells }));
  return { meta: { rd: inp.rd, shift: inp.shift, mtrError: inp.mtrError }, rows };
}

/** The rows back as the engine's inputs, as the app counts them: each tab's rows in `rowNo` order (a missing tab = no
 *  rows), a row not counted (MTR_GONE) left out, a voided row (H4) blank cells in its place. Every way to the engine
 *  goes through here (the app's loadInputs, the number lock's exports), so none counts a row another does not. */
export function fromRows(meta: InputsMeta, rows: readonly InputRow[]): TrackInputs {
  const by = new Map<InputTab, InputRow[]>(INPUT_TABS.map((t) => [t, []]));
  for (const r of rows) if (counted(r)) by.get(r.tab)?.push(r.voidedAt ? { ...r, cells: voidedCells(r.cells) } : r);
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
    // counts (ADR 0055) are newer than most stored inputs: absent, not empty, when there are none
    ...(by.get("count")?.length ? { count: grid("count") } : {}),
  };
}

/** A voided row in the inputs (H4): blank cells in its place, so it counts as never recorded and every other row keeps
 *  its place (the engine's row references, logIJ, stay on their rows). */
export const voidedCells = (cells: readonly Cell[]): Cell[] => cells.map(() => "");
/** Whether a row's cells are all blank (a voided row as the engine reads it). */
export const isBlankRow = (cells: readonly Cell[]): boolean => cells.every((c) => c === "" || c === null);
