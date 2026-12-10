// The engine's inputs and the records it builds while it counts. Field names with capital letters (AS, AW, Y...) are the
// ones the engine was written with; H5 S2 gives them real names.
import type { Cell, Grid, Row } from "./values";
import type { Line } from "./layout";
import type { ProductionRecord } from "./inputs/tables";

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
  key: string | number; tab: Line; rowIdx: number; row: Row; fg: Cell; qtyRaw: Cell; line: Cell; seq: number;
  bom: string;
  soi: Cell; project: Cell; mo: string; fgCode: Cell; plannedQty: number; moKey: string; product: Cell; planMonth: Cell; dueDate: number | ""; planStatus: string;
  doneAtOpening: number; doneAtDayStart: number; done: number; doneThisMonth: number; finishedDayShift: number; finishedNightShift: number; finishedOnDay: number; suppliedNoRecord: number; doneBySupplyOnly: number; openingOverSupply: [number, number];
  area: string; deliveredOnDay: number | string; deliveredToDate: number | string; rank: number; loosePieces: number; looseParts: string; lineLabel: Cell;
  week: WeekStatus | null;
  fgTransferred: number; fgToTransfer: number; delayReason: Cell; recoveryAction: Cell; expectedTyped: Cell; status: string; achievement: number | ""; achievementWeight: number; achievementGap: number | ""; remaining: number; activeOnDay: boolean; showOpen: boolean; expectedDelivery: number | "";
}

/** The bending papers of a TX MO + component (D152): a floor under Bending and Cutting. */
export interface BendFloor { pcsDayStart: number; pcsDayShift: number; pcsDayEnd: number; pcsToDate: number; pcsMonthStart: number }

/** One MO x component x stage (a row of the old Calc tab) with its pieces done at every point of the report day. */
export interface OrderStage {
  moKey: Cell; planTab: Cell; planCol: Cell; stage: Cell; part: Cell; openingCell: Cell; order: Order; line: Cell; fg: Cell; qty: number; seq: number; openingTyped: number; opening: number; needed: number; groupKey: string; perUnit: Cell;
  mtrKey: string; mtrPreTracking: number | ""; mtrToDay: number | ""; mtrBeforeDay: number | ""; mtrBeforeMonth: number | "";
  placedDayShiftUnits: number; placedDayUnits: number; placedBeforeMonth: number; poolBefore: number; poolDayShift: number; poolDay: number; placedBefore: number; placedDayShift: number; placedDay: number; placedAll: number;
  bendPapers?: BendFloor;
  neededAhead: number; pcsOpening: number; pcsDayStart: number; pcsDayShift: number; pcsDayEnd: number; pcsToDate: number; pcsDayShiftRec: number; pcsDayShiftUnits: number; pcsDayEndRec: number; pcsDayEndUnits: number; pcsMonthStart: number;
  todayDayShift: number; todayNightShift: number; todayPieces: number; pcsDayStartPreMtr: number; pcsDayEndPreMtr: number; mtrOnlyDayEnd: number; mtrOnlyOpening: number;
  recordedTrio: [number, number, number]; setsSuppliedBefore: number | ""; setsSupplied: number | "";
  setsOpening: number | ""; setsDayStart: number | ""; setsDayShift: number | ""; setsDayEnd: number | ""; setsDayStartUnits: number | ""; setsDayShiftUnits: number | ""; setsDayEndUnits: number | ""; setsDayShiftRec: number | ""; setsDayEndRec: number | ""; setsMonthStart: number | "";
  setsDayEndPreMtr: number | ""; setsMtrOnlyOpening: number | ""; setsMtrOnlyDayEnd: number | "";
  flooredTrio: [number, number, number]; flooredPreMtrTrio: [number, number, number]; finsLift?: [number, number, number]; bendLift?: [number, number, number];
}
/** The 'pieces done' fields every floor rule applies to. */
export type DoneField = "pcsOpening" | "pcsDayStart" | "pcsDayShift" | "pcsDayEnd" | "pcsToDate" | "pcsDayShiftUnits" | "pcsDayEndUnits" | "pcsDayShiftRec" | "pcsDayEndRec" | "pcsMonthStart" | "pcsDayStartPreMtr" | "pcsDayEndPreMtr" | "mtrOnlyOpening" | "mtrOnlyDayEnd";

/** One part of a model's component in the Parts Map. */
export interface MapPart { name?: string; pcs: number; bent?: boolean; key?: boolean }
export type PartsMap = Record<string, MapPart>;

/** What the engine reads from a record beyond its cells: where it goes and how it counts. */
export interface LogExtra {
  mo: Cell; bom: string; partsNo: Cell; order: Order | null | undefined; partNos: number[]; map: PartsMap | null; model: string; pinMO: string; pinBOM: string;
  stage?: Cell; shot?: boolean; step?: boolean; pcsPerUnit?: number; countedByCut?: number;
}

/** Whole components a record (or the parts of records) adds at a stage. */
export interface Effect {
  date: Cell; shift: Cell; stage: Cell; fg: Cell; part: Cell; qty: Cell; line?: Cell; pinMO: string; pinBOM: string;
  row?: number; mirrored?: boolean; rows?: number[];
}

/** Records by Parts # of one model + component + stage (+ MO / BoM pin): their pieces make whole units. */
export interface Bucket {
  rows: number[]; map: PartsMap; conv?: number; fg: Cell; stage: Cell; part: Cell; line: Cell; pinMO: string; pinBOM: string; model: string; ref: string;
  last?: BucketState; mirror?: boolean;
}
export interface BucketState { sets: number; nums: number[]; missing: number[] }

/** Where a record's qty landed: per MO label its qty, what was not placed, and the plan rows. */
export interface Placed {
  labels: string[]; qtyBy: Record<string, number>; notPlaced: number; byOrder?: [Order, number][];
  rerouted?: number; rerouteWhy?: string; rerouteMOs?: string[]; rows?: number[];
}


/** A Log record as the engine counts it (inputs/tables.ts). */
export type LogRow = ProductionRecord;
/** Sums per key (lower case) of one cut of the timeline. */
export type Sums = Record<string, number>;
/** The cuts: a = all, b = before the report day, m = before its month, o = on it, d = on its day shift. */
export type CutKey = 'a' | 'b' | 'm' | 'o' | 'd';
export type Cuts = Record<CutKey, Sums>;
export type SomeCuts = { [K in CutKey]?: Sums };
/** Pieces done at the opening, the day's start and its end. */
export type Trio = [number, number, number];
/** Rows of a report block (first cell = row tag); seps: the columns a block draws a line after. */
export type Rows = Grid & { seps?: number[] };
