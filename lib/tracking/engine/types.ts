// The engine's inputs and the records it builds while it counts. Field names with capital letters (AS, AW, Y...) are the
// ones the engine was written with; H5 S2 gives them real names.
import type { Cell, Grid, Row } from "./values";
import type { Line } from "./layout";
import type { ProductionRecord, TrackSettings } from "./inputs/tables";
import type { Project } from "../../domain/rules/cuttingPrograms";

/** What the engine reads: the input tables as rows of cells (lib/tracking/inputs.ts loads them from TrackRow). */
export interface TrackInputs {
  /** The report day (serial); '' = none. */
  rd: number | "";
  /** 'Shift: Day + Night' | 'Shift: Day' | 'Shift: Night'. */
  shift: string;
  /** The plant's settings (ADR 0083: Plant setup + the Planning library; an old export's Lists tab, settingsFromLists). */
  settings: TrackSettings;
  plans: Record<Line, Grid>;
  calc: Grid;
  /** Records: Date, Shift, Stage, Machine, FG, Part, Qty, Note, Parts #, MO, BOM. */
  log: Grid;
  pmap: Grid;
  att: Grid;
  zero: Grid;
  mof: Grid;
  weekly: Grid;
  mtr: Grid;
  /** Counts (ADR 0055): what was done by the end of a day, counted on the floor; absent in inputs from before them. */
  count?: Grid;
  mtrError: boolean;
}

/** Where an MO stands against the weekly plan in force. */
/** A TX order's component as the weekly sheet in force dates it (#1083, kept beside the result, outside the locks):
 *  `due` its last oven day in the sheet (a balance: the day the earlier sheet gave), `since` the day it is late since
 *  (null when not late); serials. */
export interface WeekCompDue { key: string | number; component: string; due: number | null; since: number | null }
export interface WeekStatus { due: number | null; w0: number | null; last: number | null; lastDay: number | null; short: boolean }

/** One plan row (an MO) with every figure the engine works out for it. */
export interface Order {
  key: string | number; tab: Line; rowIdx: number; row: Row; fg: Cell; qtyRaw: Cell; line: Cell; seq: number;
  bom: string;
  /** A box order's design (the plan's design column; '' for TX): its own parts map's name, before its FG's (#1165). */
  design: string;
  soi: Cell; project: Cell; mo: string; fgCode: Cell; plannedQty: number; moKey: string; product: Cell; planMonth: Cell; dueDate: number | ""; planStatus: string;
  doneAtOpening: number; doneAtDayStart: number; done: number; doneThisMonth: number; finishedDayShift: number; finishedNightShift: number; finishedOnDay: number; suppliedNoRecord: number; doneBySupplyOnly: number; openingOverSupply: [number, number];
  area: string; deliveredOnDay: number | string; deliveredToDate: number | string; rank: number; loosePieces: number; looseParts: string; lineLabel: Cell;
  week: WeekStatus | null;
  delayReason: Cell; recoveryAction: Cell; expectedTyped: Cell; status: string; achievement: number | ""; achievementWeight: number; achievementGap: number | ""; remaining: number; activeOnDay: boolean; showOpen: boolean; expectedDelivery: number | "";
  /** The line's projected finish of an open (or delayed) order: its queue on the line by rank over the line's target a
   *  day, on working days ('' = closed, or the line has no target). ADR 0062. */
  projectedFinish: number | "";
  /** The one due day the order is judged late on (#628 phase 2): TX = the weekly sheet in force (null when not in one, as
   *  Delayed), LV / MB = the plan month's end; null = none. At risk reads it. */
  dueDay: number | null;
  /** Due within the next RISK_WORKDAYS working days and projected to finish after it (ADR 0062). */
  atRisk: boolean;
}

/** The bending papers of a TX MO + component (D152): a floor under Bending and Cutting. */
export interface BendFloor { pcsDayStart: number; pcsDayShift: number; pcsDayEnd: number; pcsToDate: number; pcsMonthStart: number }

/** One MO x component x stage (a row of the old Calc tab) with its pieces done at every point of the report day. */
export interface OrderStage {
  moKey: Cell; planTab: Cell; planCol: Cell; stage: Cell; part: Cell; openingCell: Cell; order: Order; line: Cell; fg: Cell; qty: number; seq: number; openingTyped: number; opening: number; needed: number; groupKey: string; perUnit: Cell;
  /** A count in force (ADR 0055): the day it counts to (serial); and the opening the report month started from when
   *  the month began on or before that day (the one typed before the count). Absent without one. */
  countedTo?: number; openingAtMonth?: number;
  mtrKey: string; mtrPreTracking: number | ""; mtrToDay: number | ""; mtrBeforeDay: number | ""; mtrBeforeMonth: number | "";
  placedDayShiftUnits: number; placedDayUnits: number; placedBeforeMonth: number; poolBefore: number; poolDayShift: number; poolDay: number; placedBefore: number; placedDayShift: number; placedDay: number; placedAll: number;
  bendPapers?: BendFloor;
  neededAhead: number; pcsOpening: number; pcsDayStart: number; pcsDayShift: number; pcsDayEnd: number; pcsToDate: number; pcsDayShiftRec: number; pcsDayShiftInclParts: number; pcsDayEndRec: number; pcsDayEndInclParts: number; pcsMonthStart: number;
  todayDayShift: number; todayNightShift: number; todayPieces: number; pcsDayStartPreMtr: number; pcsDayEndPreMtr: number; mtrOnlyDayEnd: number; mtrOnlyOpening: number;
  recordedTrio: [number, number, number]; unitsSuppliedBefore: number | ""; unitsSupplied: number | "";
  unitsOpening: number | ""; unitsDayStart: number | ""; unitsDayShift: number | ""; unitsDayEnd: number | ""; unitsDayStartInclParts: number | ""; unitsDayShiftInclParts: number | ""; unitsDayEndInclParts: number | ""; unitsDayShiftRec: number | ""; unitsDayEndRec: number | ""; unitsMonthStart: number | "";
  unitsDayEndPreMtr: number | ""; unitsMtrOnlyOpening: number | ""; unitsMtrOnlyDayEnd: number | "";
  flooredTrio: [number, number, number]; flooredPreMtrTrio: [number, number, number]; finsLift?: [number, number, number]; bendLift?: [number, number, number];
  /** The units a later stage closed here (#797): welded, painted or supplied (Welding and on, the MTR included) beyond
   *  this stage, through the report day and to date, never above the MO qty. Done with all their parts, key or not. */
  closedLater?: ClosedUnits;
}
/** Units of an MO stage closed by a later stage, through the report day and to date (#797). */
export interface ClosedUnits { pcsDayEnd: number; pcsToDate: number;
  /** At the opening (before tracking): what the closed list leaves out (closedNoPaper.ts). */
  pcsOpening: number }
/** The 'pieces done' fields every floor rule applies to. */
export type DoneField = "pcsOpening" | "pcsDayStart" | "pcsDayShift" | "pcsDayEnd" | "pcsToDate" | "pcsDayShiftInclParts" | "pcsDayEndInclParts" | "pcsDayShiftRec" | "pcsDayEndRec" | "pcsMonthStart" | "pcsDayStartPreMtr" | "pcsDayEndPreMtr" | "mtrOnlyOpening" | "mtrOnlyDayEnd";

/** One part of a model's component in the Parts Map. */
export interface MapPart { name?: string; pcs: number; bent?: boolean; key?: boolean }
export type PartsMap = Record<string, MapPart>;
/** A map's Part groups (ADR 0100, #772): an old pooled part # -> the part #s of its single parts (unit lines of the same map). */
export type PartGroups = Record<number, number[]>;

/** What the engine reads from a record beyond its cells: where it goes and how it counts. */
export interface LogExtra {
  mo: Cell; bom: string; partsNo: Cell; order: Order | null | undefined; partNos: number[]; map: PartsMap | null; model: string; pinMO: string; pinBOM: string;
  /** The parts the record's pieces count on, each with its share of the paper's qty (ADR 0100, #772): a Part group's
   *  number counts on its members by their pieces per unit; any other part # on itself (share 1). */
  counts: [number, number][];
  /** The Part groups of the record's map (group part # -> its members), when it has any. */
  groups?: PartGroups;
  stage?: Cell; shot?: boolean; step?: boolean; pcsPerUnit?: number; countedByCut?: number;
  /** On or before the day a count holds its stage (ADR 0055): in that count, not added again; the day it counts to. */
  inCount?: number;
  /** Its model has no order on the plans (ADR 0139): counted in its line's production of the day, on no order. */
  noOrder?: boolean;
  /** Runs of its project's cutting programs (ADR 0150): the programs it may be, and the components the units count on. */
  programs?: { project: Project; of: number[]; parts: Cell[] };
}

/** Whole components a record (or the parts of records) adds at a stage. */
export interface Effect {
  date: Cell; shift: Cell; stage: Cell; fg: Cell; part: Cell; qty: Cell; line?: Cell; pinMO: string; pinBOM: string;
  row?: number; mirrored?: boolean; rows?: number[];
  /** Of a model no order on the plans asks for yet (ADR 0139): its BoM stands as `fg`. */
  noOrder?: boolean;
  /** Units a project's cutting programs completed in the slot (ADR 0150): the day's own, as a whole-component row's. */
  programs?: boolean;
}

/** A project's cutting programs as the run counts them, through the report day (every day when there is none). */
export interface CutPrograms {
  fg: string; line: string; from: string; units: number;
  /** Of them, those no order of the project needs. */
  over: number;
  /** The words its papers name programs by. */
  written: string[];
  /** The orders the units may go on, by the key the plans give them. */
  mos: string[];
  programs: { no: number; name: string; thickness: number | null; minutes: number | null; machine: string; runs: number; lacking: boolean }[];
  /** Per day of papers: the units the programs completed, and the whole units a cutting paper wrote (null: none did). */
  days: { day: number; units: number; said: number | null }[];
}

/** Records by Parts # of one model + component + stage (+ MO / BoM pin): their pieces make whole units. */
export interface Bucket {
  rows: number[]; map: PartsMap; conv?: number; fg: Cell; stage: Cell; part: Cell; line: Cell; pinMO: string; pinBOM: string; model: string; ref: string;
  last?: BucketState; mirror?: boolean; noOrder?: boolean;
  /** Pieces of a row shared between buckets (ADR 0050): row -> part # -> the pieces this bucket takes of it; a row
   *  missing here gives the bucket all its pieces. */
  take?: Record<number, Record<number, number>>;
  /** The order of a bucket pinned to an MO (ADR 0050: what it may still take of its BoM's no-MO pieces). */
  order?: Order;
}
export interface BucketState { units: number; nums: number[]; missing: number[] }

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

// ---------- the engine's working records and the shapes of its result (moved out of core.ts, H5 S2) ----------
/** A paper BoM correction (Lists AJ:AM): the MOs (lower case) that take the rest, and why. */
export interface Route { mo: Record<string, number>; why: string }
/** An MTR line whose model does not match its SOI cleanly (MTR tab review block). */
export interface MtrReview { d: number; soi: string; msn: string; part: string; q: Cell; mtr: string; flag: string; bom: string; boms: string[] }
export type MtrField = 'mtrPreTracking' | 'mtrBeforeMonth' | 'mtrBeforeDay' | 'mtrToDay';
/** Whole-unit fields of a stage row (the units of a 'pieces done' field; '' = no pieces per unit; InclParts = with the day's part-level work counted). */
export type UnitField = 'unitsOpening' | 'unitsDayStart' | 'unitsDayShift' | 'unitsDayEnd' | 'unitsDayStartInclParts' | 'unitsDayShiftInclParts' | 'unitsDayEndInclParts' | 'unitsDayShiftRec' | 'unitsDayEndRec' | 'unitsMonthStart' | 'unitsDayEndPreMtr' | 'unitsMtrOnlyOpening' | 'unitsMtrOnlyDayEnd' | 'unitsSupplied' | 'unitsSuppliedBefore';
/** One plan tab's done cells as the plan shows them, the TX status column, and the MB / LV total row. */
export interface PlanOut { grid: Grid; status: Cell[][]; tot: number[] | null; sum: Grid; sumTot?: Cell[]; sub?: { start: number; rows: Grid }; dk?: Grid }
/** The Calc row / order fields that hold a number. */
export type CalcNum = { [K in keyof OrderStage]-?: OrderStage[K] extends number ? K : never }[keyof OrderStage];
/** Loose pieces of the part-level buckets on one MO + stage + component (Pieces tab, Details). */
export interface PcsGot { c: OrderStage; map: PartsMap; conv?: number; loose: Record<string, number>; bks: string[] }
/** The plan tabs' links to Details: per done cell and per MO cell. */
export interface PlanLinks { grid: string[][]; mo: string[][] }
/** The Dashboard month view: only the MOs planned in that month count. */
export interface MonthScope { keys: Record<string, 1>; label: string }
/** One product line's figures on the Dashboard (the plan as it stands, made on the report day). */
export interface LineFigures {
  none: boolean; req: number; dn: number; st: number; op: number; sup: number; supA: number; ach?: number; left: number; // ach: missing on days stored before D115
  mk: number; mkD: number; mkN: number; tg: number | ''; nMO: number; open: number; del: number; done: number; prog: number;
}
/** A block the Dashboard writes as it is: [row, column, values]. */
export type DashBlock = [number, number, Grid];
/** The Dashboard's product lines. */
export type DashLine = "TX" | "LV" | "MB";
/** Done to date per stage of a line: share = units at the stage / planned ('—' = the line has no such stage or no MO, '' = nothing planned), text = 'units / planned'. */
export interface DashStageShares { line: DashLine; name: string; cells: { stage: string; share: Cell; text: string }[] }
/** Component progress: one component (TX, MB) or line x component (LV), its share per stage ('—' = none). */
export interface DashHeatRow { name: string; cells: Cell[] }
export interface DashHeat { TX: DashHeatRow[]; MB: DashHeatRow[]; LV: DashHeatRow[] }
/** A delayed MO as the Dashboard lists it (oldest due first): due as 'DD-MM', daysLate / achievement '' when unknown. */
export interface DashDelayedMo { key: DashLine; mo: string; soi: Cell; line: Cell; planned: number; done: number; remaining: number; due: string; daysLate: Cell; achievement: Cell; product: string; why: string; open: string }
/** The delayed MOs of the scope: how many, and the oldest DASH_DEL of them. */
export interface DashDelayedList { count: number; mos: DashDelayedMo[] }
/** The plan figures of the Dashboard: for every MO, or for the MOs of one plan month. */
export interface PlanView { lines: LineFigures[]; dDone: Grid; fixed: DashBlock[] }
/** The Dashboard's numbers (plain JSON: the month view adds days up), laid out by dashLayoutReport. */
export interface DashRaw extends PlanView {
  v: string; shf: string; rd: number | null; wk: number | null; mach: string[]; logN: number; logIss: number;
  pcs: Record<string, number>; pcsSh: Record<string, [number, number]>; wSteps: number; mtrQ: number; mtrN: number;
  att: { TR: [number, number]; LV: [number, number] }; tgt: (number | '')[]; byMon: Record<string, PlanView>;
}
export interface AttSlot { p: number; cp: number; real: number; from: string }
/** Paper gaps of the report day: what the Dashboard line and the gaps popup read. */
export interface GapsRaw {
  expected: number; toClose: number; noPaper: { dept: string; line: string; shift: string }[];
  attNoProd: { dept: string; shift: string; present: number; noPaper?: boolean }[]; prodNoAtt: NoAttendance[];
  sup: number; supOpen: number; below: number[]; rules: Record<string, number[]>; opUnits0: number; opMOs0: number; opUnits: number; opMOs: number;
}
/** A department + line's paper of one shift on the report day: received (its Log rows), a zero paper, not expected
 *  that shift, a day off, or missing (expected, not received). */
export interface PaperSlot { state: "received" | "zero" | "notExpected" | "dayOff" | "missing"; rows: number }
/** A paper the day expects (listed: on Plant setup's expected papers), or Log rows of a line the list does not expect (listed: false). */
export interface ExpectedPaper { dept: string; line: string; listed: boolean; day: PaperSlot; night: PaperSlot }
/** An MO component whose earlier stage has fewer pieces recorded than a later stage (Paper gaps). */
export interface StageBelow { dept: string; mo: string; line: Cell; part: string; stage: string; recorded: number; laterStage: string; laterRecorded: number | ""; newOnDay: number; open: number; fgBom: string }
/** A department + shift of the report day with production rows and no attendance sheet of its own: its attendance is
 *  carried from an earlier day (`from`, the sheet's old carried rows, D127) or there is none (`from` ""), so it counts 0. */
export interface NoAttendance { dept: string; shift: string; from: string }
/** Paper gaps by name (whole-day runs only; empty under a shift): the expected papers, the stages recorded below a later
 *  one, the department shifts with production and no attendance sheet, and the two report sections the Delayed MOs view
 *  adds (supplied with no painting record, recorded below). */
/** A stage of an MO component (or a part that is not key: pieces) counted done because a later stage or the MTR closed
 *  it while its own papers show less (#797's floors, ADR 0025): the papers missing, open since tracking started, through
 *  the report day (whole-day runs only). Output only: no figure reads it (report source `closedNoPaper`). */
export interface ClosedNoPaper {
  line: Line; lineLabel: string; orderKey: string; mo: string; fgBom: string; component: string;
  /** The part (a not-key part's row): its Parts # and name; null / '' on a component's row. */
  partsNo: number | null; part: string;
  stage: string; dept: string; unit: "units" | "pcs";
  /** On its own papers, counted (the floor), the papers missing since tracking started (> 0), what the report day added. */
  papers: number; counted: number; short: number; newOnDay: number | "";
  /** The later stage that closed it ('MTR' = the supply), what is recorded there, the first day it was recorded there on this MO. */
  closedBy: string; closedByQty: number | ""; since: number | "";
}
export interface PaperGaps { expected: ExpectedPaper[]; below: StageBelow[]; noAttendance: NoAttendance[]; supplied: Grid; belowRows: Grid }
/** The Pieces tab: MOs with pieces that do not make a whole unit yet, and where each block starts (links). */
export interface PiecesView { top: string; rows: Grid; raw: { mos: number; loose: number; left: number }; at: Record<string, number> }
/** A month on the Dashboard: its name, the days worked, the calendar month of its days when that differs (a plan month). */
export interface DashMonth { label: string; n: number; of?: string; from?: number | null; to?: number | null }
/** The Dashboard of a day or a month: its title, the blocks to write and the numbers behind them. */
export interface Dash { top: string; blocks: DashBlock[]; raw: DashRaw }
/** One recorded day's Dashboard numbers (the month view and the day chain read them). */
export interface DayRaw { rd: number; raw: DashRaw }
/** Machine Logs: one machine x line x FG x MO x part # group of the report day, pieces per shift. */
export interface McRow { line: Cell; fg: string; ref: string; part: Cell; pl: string; q: number[]; note: string[]; rows: number[] }
/** Weekly plan vs supplied: one project + component + BoM of the weekly sheet in force, and what the MTR filled. */
export interface WeekSlot { soi: string; g: string; mo: string[]; bom: string[]; q: number; later: number; got: number; days: number[]; bal: string[] }
/** The same per MO (one row of the table), products as columns. */
export interface WeekMORow { soi: string; mo: string[]; bom: string; c: Record<string, { q: number; got: number }>; q: number; got: number; days: number[]; bal: string[]; extra?: boolean }
/** One component of an MO in the weekly sheet in force: its last oven day, whether it carries a balance, its days. */
export interface WeekComp { due: number | null; bal: boolean; balDue: number | null; days: [number, number][] }
export interface WeekMO { comp: Record<string, WeekComp>; lastDay: number | null; mo: Cell; soi: Cell; bom: Cell; lastQty: number }
/** An MO of the weekly sheet in force that the monthly plan lacks. */
export interface WeekMissing { mo: Cell; soi: Cell; bom: Cell; last: number | null; lastQty: Cell }
/** Per FG + component: what was cut (c, cb) and what the bending papers show (b, bb), for Paper gaps. */
export interface CutBent { c: [number, number][]; b: [number, number][]; cb: Bucket[]; bb: Bucket[] }
/** One part # of an MO's component at a stage recorded by Parts # (the Details tab's part line, D160): pieces per unit,
 *  pieces the MO needs, done to date (whole units x pcs + the loose pieces given to it, pcsGot) and left; `key` = the part
 *  makes the unit (D098 / D202); `next` = pieces of a key part still short for the next whole unit, null when that does not apply (#404); `missing` = a
 *  key part that holds the next whole unit back while another is ahead (both lib/domain/rules/nextUnit.ts).
 *  `no` is null for a meter-box part counted in pieces (no Parts #). */
export interface OrderPart { no: number | null; name: string; key: boolean; perUnit: number; needed: number; done: number; left: number; next: number | null; missing: boolean;
  /** Its pieces given to the MO that make no whole unit yet (the Pieces tab's Loose pcs, #900). */
  loose: number }
/** One stage of an MO's component: plan qty, whole units done to date and left, the next unit's number (null when the
 *  plan is made, and for a BoM's sum); its parts when recorded by Parts #.
 *  A component done at every stage is one entry with stage ''. */
export interface OrderPartsStage { stage: string; plan: number; done: number; left: number; nextUnit: number | null; parts: OrderPart[];
  /** What the report day added, per shift (the old MO Items tab's TODAY cells, #900). */
  madeDay: number; madeNight: number;
  /** On the one entry of a component done at every stage: what the report day added at each of its stages (#1141). */
  madeAt?: { stage: string; madeDay: number; madeNight: number }[] }
export interface OrderPartsComponent { component: string; stages: OrderPartsStage[] }
/** A TR component its route finishes nowhere (not made here: Mono Frame, Drain Valve): no part of the unit (the MO's
 *  status leaves it out), shown for information only, its last stage's units (Delivery = supplied per the MTR). */
export interface OrderPartsOutside { component: string; stage: string; plan: number; done: number }
/** An MO's components, stages and parts to date, as the Details tab lists them (#390: the Parts window). */
export interface OrderParts {
  key: string; line: Line; mo: string; soi: string; fgBom: string; month: string; plannedQty: number; status: string;
  /** The order's BoM as the plan writes it (TX: its parts map's and the cutting library's model; LV / MB: ''). */
  bom: string;
  components: OrderPartsComponent[];
  /** What the unit does not count (information only, #871). */
  outside: OrderPartsOutside[];
}
/** One part-level bucket worked on the report day: its pieces, whole units and loose pieces. */
export interface PartsProgress {
  bk: string; line: Cell; fg: Cell; key: string; model: string; ref: string; part: Cell; stage: Cell; nos: number[]; q: number[];
  unitsCum: number; missing: number[]; of: number; units: number; unitsDay: number; leftPcs: number; left: { q: number; nm: string }[];
}

/** The report day of a run: RD its serial ('' cast away when there is none: every use is guarded by rdNum). */
export interface ReportDay { RD: number; rdNum: boolean }
/** The Log as the plans read it: the records, each one's review text and what it was placed on. */
export interface LogView { log: ProductionRecord[]; logIJ: [string, Cell, ...string[]][]; logX: LogExtra[] }
/** The shift a run reports: '' = Day + Night. */
export type Shift = '' | 'Day' | 'Night';
