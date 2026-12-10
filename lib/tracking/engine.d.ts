// Types of the tracking engine (lib/tracking/engine.js = the sheet's Engine.gs). The engine works on plain values:
// a cell is a number, a string ('' = blank) or a boolean; dates are whole-day serial numbers (epoch 1899-12-30).
export type Cell = string | number | boolean;
export type Grid = Cell[][];

/** What the engine reads: the sheet's input tabs, as Code.gs readInputs_ hands them. */
export interface TrackInputs {
  /** The report day (serial). */
  rd: number | "";
  /** 'Shift: Day + Night' | 'Shift: Day' | 'Shift: Night'. */
  shift: string;
  lists: Grid;
  plans: { TX: Grid; MB: Grid; LV: Grid };
  calc: Grid;
  /** Log rows as Date, Shift, Stage, Machine, FG, Part, Qty, Note, Parts #, MO, BOM. */
  log: Grid;
  pmap: Grid;
  att: Grid;
  zero: Grid;
  rem: Grid;
  fgt: Grid;
  mof: Grid;
  weekly: Grid;
  mtr: Grid;
  mtrError: boolean;
}

/** One report view: rows whose first cell names the row's kind (S section, H header, R record…). */
export interface TrackView { rows?: Grid; top?: unknown; [k: string]: unknown }

// The engine's whole result: every view the sheet shows, as plain values (see Engine.gs computeAll).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TrackOutput = Record<string, any>;

export declare const ENG: {
  VER: string;
  REGISTRY: string[][];
  PLAN: Record<"TX" | "MB" | "LV", Record<string, number | string>>;
  computeAll(inp: TrackInputs): TrackOutput;
  logDays(inp: TrackInputs, today?: number, max?: number): number[];
  monthsSort(labels: string[]): string[];
  [k: string]: unknown;
};
