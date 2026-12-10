// The engine's inputs and the records it builds while it counts. Field names with capital letters (AS, AW, Y...) are the
// ones the engine was written with; H5 S2 gives them real names.
import type { Cell, Grid, Row } from "./values";
import type { Line } from "./layout";

/** What the engine reads: the input tables as rows of cells (lib/tracking/inputs.ts loads them from TrackRow). */
export interface TrackInputs {
  /** The report day (serial); '' = none. */
  rd: number | "";
  /** 'Shift: Day + Night' | 'Shift: Day' | 'Shift: Night'. */
  shift: string;
  lists: Grid;
  plans: Record<Line, Grid>;
  calc: Grid;
  /** Records: Date, Shift, Stage, Machine, FG, Part, Qty, Note, Parts #, MO, BOM. */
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

/** Where an MO stands against the weekly plan in force. */
export interface WeekStatus { due: number | null; w0: number | null; last: number | null; lastDay: number | null; short: boolean }

/** One plan row (an MO) with every figure the engine works out for it. */
export interface Order {
  key: string | number; tab: Line; r: number; row: Row; fg: Cell; qtyRaw: Cell; line: Cell; order: number;
  bom: string;
  AN: Cell; AM: Cell; AO: string; AR: Cell; AS: number; AP: string; AQ: Cell; AT: Cell; AU: number | ""; AV: string;
  AW0: number; AWs: number; AW: number; AMo: number; AX: number; AY: number; AZ: number; AZm: number; AZc: number; AZo: [number, number];
  BA: string; BB: number | string; BC: number | string; BJ: number; BR: number; BQ: string; AL: Cell;
  wk: WeekStatus | null;
  BD: number; BE: number; BK: Cell; BL: Cell; BM: Cell; BF: string; BG: number | ""; BGq: number; BH: number | ""; BI: number; BO: boolean; BP: boolean; BN: number | "";
}

/** The bending papers of a TX MO + component (D152): a floor under Bending and Cutting. */
export interface BendFloor { P: number; Q: number; R: number; AI: number; PM: number }

/** One MO x component x stage (a row of the old Calc tab) with its pieces done at every point of the report day. */
export interface CalcRow {
  A: Cell; tabHint: Cell; pcol: Cell; F: Cell; G: Cell; H: Cell; o: Order; B: Cell; E: Cell; I: number; K: number; Ht: number; Hn: number; J: number; Z: string; V: Cell;
  AA: string; AE0: number | ""; AE: number | ""; AF: number | ""; AEm: number | "";
  gqE: number; grE: number; gm: number; M: number; N: number; O: number; gp: number; gq: number; gr: number; ga: number;
  bp?: BendFloor;
  L: number; OP: number; P: number; Q: number; R: number; AI: number; QF: number; QE: number; RF: number; RE: number; PM: number;
  S: number; T: number; U: number; P0: number; R0: number; ZR: number; ZO: number;
  g0: [number, number, number]; AH: number | ""; AG: number | "";
  H0: number | ""; W: number | ""; X: number | ""; Y: number | ""; W0: number | ""; X0: number | ""; Y0: number | ""; X1: number | ""; Y1: number | ""; Wm0: number | "";
  Yr: number | ""; Yzo: number | ""; Yzr: number | "";
  g1: [number, number, number]; g1r: [number, number, number]; gF?: [number, number, number]; gT?: [number, number, number];
}
/** The 'pieces done' fields every floor rule applies to. */
export type DoneField = "OP" | "P" | "Q" | "R" | "AI" | "QE" | "RE" | "QF" | "RF" | "PM" | "P0" | "R0" | "ZO" | "ZR";

/** One part of a model's component in the Parts Map. */
export interface MapPart { name?: string; pcs: number; bent?: boolean; key?: boolean }
export type PartsMap = Record<string, MapPart>;

/** What the engine reads from a record beyond its cells: where it goes and how it counts. */
export interface LogExtra {
  mo: Cell; bom: string; pn: Cell; o: Order | null | undefined; nos: number[]; map: PartsMap | null; model: string; pinMO: string; pinBOM: string;
  C?: Cell; shot?: boolean; step?: boolean; conv?: number; byCut?: number;
}

/** Whole components a record (or the parts of records) adds at a stage. */
export interface Effect {
  A: Cell; B: Cell; C: Cell; fg: Cell; part: Cell; q: Cell; line?: Cell; pinMO: string; pinBOM: string;
  i?: number; syn?: boolean; rows?: number[];
}

/** Records by Parts # of one model + component + stage (+ MO / BoM pin): their pieces make whole units. */
export interface Bucket {
  rows: number[]; map: PartsMap; conv?: number; fg: Cell; C: Cell; F: Cell; line: Cell; pinMO: string; pinBOM: string; model: string; ref: string;
  last?: BucketState; mirror?: boolean;
}
export interface BucketState { sets: number; nums: number[]; missing: number[] }

/** Where a record's qty landed: per MO label its qty, what was not placed, and the plan rows. */
export interface Placed {
  o: string[]; m: Record<string, number>; un: number; ko?: [Order, number][];
  rt?: number; rtWhy?: string; rtMO?: string[]; rows?: number[];
}

export type { Cell, Grid, Row };
