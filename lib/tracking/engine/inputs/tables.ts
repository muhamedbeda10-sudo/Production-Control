// The parse layer (H5 S2): the stored input tables (rows of cells, lib/tracking/inputs.ts) as typed records. This is the
// ONLY place in the engine that knows which column holds what. A field keeps the cell exactly as stored (Cell): the
// rules read blanks, text and numbers as the planning sheet did, and the number lock proves nothing moved.
import type { TargetKey } from "../../../domain/rules/targets";
import { blank, col, eq, type Cell, type Grid, type Row } from "../values";
import { planStageOf } from "../layout";
import { DEFAULT_ROUTING, type RouteStep } from "../../../domain/rules/routing";
import type { ProgramRow } from "../../../domain/rules/cuttingPrograms";

/** A column map: field name -> 0-based column. */
type Cols = Readonly<Record<string, number>>;
type RecordOf<C extends Cols> = { readonly [K in keyof C]: Cell };
/** A record whose fields stay undefined where the stored row is shorter (the rules tell 'missing' from 'blank'). */
type RawRecordOf<C extends Cols> = { readonly [K in keyof C]: Cell | undefined };

/** One record: `read` = col (a missing cell reads blank) or rawCell (a missing cell stays undefined). */
const rawCell = (row: Row, i: number): Cell | undefined => row[i];
function recordOf<C extends Cols>(cols: C, row: Row): RecordOf<C>;
function recordOf<C extends Cols>(cols: C, row: Row, read: typeof rawCell): RawRecordOf<C>;
function recordOf<C extends Cols>(cols: C, row: Row, read: (row: Row, i: number) => Cell | undefined = col) {
  const out: Record<string, Cell | undefined> = {};
  for (const k in cols) out[k] = read(row, cols[k]);
  return out;
}
const tableOf = <C extends Cols>(cols: C) => (rows: Grid | undefined): RecordOf<C>[] => (rows ?? []).map((r) => recordOf(cols, r));

/** MTR Delivery: one supply line from the MTR sheet. */
export const MTR_COLS = { date: 0, planMonth: 1, soi: 2, msn: 3, item: 4, partCode: 5, mtrNo: 6, qty: 7, status: 8, mo: 9 } as const;
export type MtrLine = RecordOf<typeof MTR_COLS>;
export const mtrLines = tableOf(MTR_COLS);

/** Attendance: one department x shift x day, its heads. */
export const ATT_COLS = { date: 0, shift: 1, dept: 2, present: 3, absent: 4, vacation: 5, rental: 6, overtime: 7, leadman: 8, note: 9 } as const;
export type AttendanceRecord = RecordOf<typeof ATT_COLS>;
export const attendanceRecords = tableOf(ATT_COLS);
/** The six head counts of an attendance record, in the order the reports show them. */
export const ATT_HEADS = ["present", "absent", "vacation", "rental", "overtime", "leadman"] as const;

/** Zero Papers: a department + line that sent no paper because it made nothing on that shift. */
export const ZERO_COLS = { date: 0, shift: 1, dept: 2, line: 3 } as const;
export type ZeroPaper = RecordOf<typeof ZERO_COLS>;
export const zeroPapers = tableOf(ZERO_COLS);

/** Weekly Plan: one MO x component x oven day of a weekly sheet. */
export const WEEKLY_COLS = { week: 0, mo: 1, soi: 2, bom: 3, day: 4, component: 5, qty: 6, remark: 7 } as const;
export type WeeklyPlanLine = RecordOf<typeof WEEKLY_COLS>;
export const weeklyPlanLines = tableOf(WEEKLY_COLS);

/** Parts Map: one part # of a model's component (D098, D200). */
export const PMAP_COLS = { line: 0, model: 1, component: 2, partNo: 3, name: 4, pcs: 5, libNames: 6, confidence: 7, source: 8, bent: 9, bentWhy: 10, key: 11, group: 12 } as const;
export type PartsMapLine = RecordOf<typeof PMAP_COLS>;
export const partsMapLines = tableOf(PMAP_COLS);

/** MO Follow-up: what was typed about a delayed MO on a day. */
export const MOF_COLS = { date: 0, moKey: 1, delayReason: 2, action: 3, expectedDelivery: 4 } as const;
export type MoFollowUp = RecordOf<typeof MOF_COLS>;
export const moFollowUps = tableOf(MOF_COLS);

/** Count (ADR 0055): what was done of an MO x component x stage by the end of a day (`asOf`, a serial), counted on the
 *  floor; in plan units (a meter box's hinge covers and glass holders: boxes). The plan's MO as it writes it. */
export const COUNT_COLS = { asOf: 0, line: 1, mo: 2, stage: 3, part: 4, qty: 5, note: 6 } as const;
export type StockCount = RecordOf<typeof COUNT_COLS>;
export const stockCounts = tableOf(COUNT_COLS);

/** The plant's settings the engine reads (ADR 0083, #629): Plant setup and the Planning library's tables, loaded by
 *  lib/server/plantSettings.ts; an old inputs export carries them as its Lists tab instead (settingsFromLists). */
export interface TrackSettings {
  /** The machine names a paper may give (Plant setup › Paper machines), in order. */
  readonly machines: readonly string[];
  /** The transformers' components and the panels' + meter boxes' components (the parts papers name). */
  readonly txParts: readonly string[];
  readonly lvParts: readonly string[];
  /** Pieces of a component in one unit of a plan line (TX, MB, USS, PSS); the first of a line + part counts. */
  readonly perUnit: readonly { line: string; part: string; perUnit: Cell }[];
  /** The targets a day ('' = none set): a plan line's, or narrower (a stage, a component, a machine; blank = any),
   *  valid from a day to a day ("YYYY-MM-DD", blank = no bound); read through lib/domain/rules/targets.ts (ADR 0123). */
  readonly targets: readonly (TargetKey & { target: Cell })[];
  /** The off days, WORKDAY.INTL's mask Monday -> Sunday ('0000100' = Friday). */
  readonly offDays: Cell;
  /** An MTR item as the MTR sheet writes it and the component it supplies ('Accessory' = none), with its pair part
   *  (HV, LV …: the parts of one component that make a unit together; blank = the whole component); the first of an
   *  item counts (ADR 0108). */
  readonly mtrItems: readonly { item: string; part: Cell; set?: string }[];
  /** The departments in order, with their attendance area (TR, LV; another or none: no attendance area). */
  readonly depts: readonly { dept: string; area: string }[];
  /** The papers expected: a department, the plan line it reports, on the day and night shifts. */
  readonly papers: readonly { dept: string; line: string; day: boolean; night: boolean }[];
  /** The paper BoM corrections: a BoM + component whose extra pieces go to the MO named (and who decided it). */
  readonly routes: readonly { bom: string; part: string; mo: string; why: string }[];
  /** Routing (#762): each component's steps (and a part's own), the one source of the stages it passes. */
  readonly routing: readonly RouteStep[];
  /** The cutting programs of the panels' projects (ADR 0150); absent in inputs from before them. */
  readonly programs?: readonly ProgramRow[];
}

/** No settings: an inputs export with neither tables nor a Lists tab. */
export const NO_SETTINGS: TrackSettings = { machines: [], txParts: [], lvParts: [], perUnit: [], targets: [], offDays: "", mtrItems: [], depts: [], papers: [], routes: [], routing: DEFAULT_ROUTING };

/** The Lists tab of an old inputs export (the planning sheet's, before ADR 0083): one row of each list kept side by side,
 *  row 0 the header. Read only by settingsFromLists. */
const LIST_COLS = {
  machine: 2,
  txPart: 6, lvPart: 7,
  unitLine: 9, unitPart: 10, perUnit: 11,
  targetLine: 17, target: 18,
  weekend: 22,
  mtrCode: 25, mtrPart: 26,
  dept: 28, deptArea: 29,
  routeBom: 35, routeFg: 36, routeMo: 37, routeWhy: 38,
  paperDept: 40, paperLine: 41, paperDay: 42, paperNight: 43,
} as const;

/** An old export's Lists tab as the settings, each list read as the engine read it from the tab. */
export function settingsFromLists(rows: Grid | undefined): TrackSettings {
  const lists = (rows ?? []).slice(1).map((r) => recordOf(LIST_COLS, r));
  const text = (c: Cell) => String(c ?? "").trim();
  const filled = (k: keyof typeof LIST_COLS) => lists.map((l) => l[k]).filter((c) => !blank(c));
  return {
    machines: [...new Set(lists.map((l) => text(l.machine)).filter(Boolean))],
    txParts: filled("txPart").map(String), lvParts: filled("lvPart").map(String),
    perUnit: lists.filter((l) => !(blank(l.unitLine) && blank(l.unitPart))).map((l) => ({ line: String(l.unitLine), part: String(l.unitPart), perUnit: l.perUnit })),
    targets: lists.filter((l) => !blank(l.targetLine)).map((l) => ({ line: String(l.targetLine), target: l.target })),
    offDays: lists.length ? lists[0].weekend : "",
    mtrItems: lists.filter((l) => !blank(l.mtrCode)).map((l) => ({ item: String(l.mtrCode), part: l.mtrPart })),
    depts: lists.filter((l) => !blank(l.dept)).map((l) => ({ dept: String(l.dept), area: String(l.deptArea) })),
    papers: lists.filter((l) => text(l.paperDept)).map((l) => ({ dept: text(l.paperDept), line: text(l.paperLine), day: eq(l.paperDay, "Yes"), night: eq(l.paperNight, "Yes") })),
    routes: lists.filter((l) => !blank(l.routeBom) && !blank(l.routeMo)).map((l) => ({ bom: String(l.routeBom), part: String(l.routeFg), mo: String(l.routeMo), why: String(l.routeWhy) })),
    // the Lists tab had no routing: the rules the engine held then (#762)
    routing: DEFAULT_ROUTING,
  };
}

/** Calc: one MO x component x stage of the plans, with the opening balance typed for it (the sheet's helper rows). */
export const CALC_COLS = { moKey: 0, tab: 2, planCol: 3, stage: 5, part: 6, opening: 7 } as const;
/** Raw cells: a short row leaves stage / part undefined, and the plan-cell links (detRow) key on that, as Engine.gs did. */
export type StageRow = RawRecordOf<typeof CALC_COLS>;
export const stageRows = (rows: Grid | undefined): StageRow[] => (rows ?? []).map((r) => recordOf(CALC_COLS, r, rawCell));

/** Log: one production record (a line of a department's paper). */
export const LOG_COLS = { date: 0, shift: 1, stage: 2, machine: 3, fg: 4, part: 5, qty: 6, note: 7, partsNo: 8, mo: 9, bom: 10 } as const;
/** A production record as the engine counts it: the FG may be filled in from its MO or BoM, and a meter-box Pressing
 *  record counts as Bending (press = it was typed as Pressing). */
export type ProductionRecord = { -readonly [K in keyof typeof LOG_COLS]: Cell } & { press?: boolean };
export const productionRecords = (rows: Grid | undefined): ProductionRecord[] => (rows ?? []).map((r) => {
  const x = recordOf(LOG_COLS, r) as ProductionRecord;
  if (eq(x.stage, 'Pressing')) { x.stage = planStageOf(x.stage); x.press = true; }
  return x;
});

/** The plans' order rows (from the 4th row on), by line: the order fields the screens show. The done cells after them
 *  are read by planBands. (layout.ts PLAN keeps the columns the rules count by; a test pins that both agree.) */
export const TX_PLAN_COLS = { month: 0, planStatus: 1, sn: 2, soi: 3, urgent: 4, customer: 5, fg: 6, mo: 7, bom: 8, kva: 9, rating: 10, type: 11, pt: 12, secItem: 13, qty: 14, fins: 15, ospTank: 16, ospCore: 17, sfm: 18, ral: 19, crc: 20, remarks: 54 } as const;
export const BOX_PLAN_COLS = { sn: 0, month: 1, soi: 2, product: 3, fg: 4, mo: 5, design: 6, secItem: 7, qty: 8 } as const;
export type TxPlanRow = RawRecordOf<typeof TX_PLAN_COLS>;
export type BoxPlanRow = RawRecordOf<typeof BOX_PLAN_COLS>;
export const txPlanRow = (row: Row): TxPlanRow => recordOf(TX_PLAN_COLS, row, rawCell);
export const boxPlanRow = (row: Row): BoxPlanRow => recordOf(BOX_PLAN_COLS, row, rawCell);

/** A stage as a plan's done columns name it (a meter box's pressed part has Press where the others have Bend). */
export type PlanStage = "Cutting" | "Pressing" | "Bending" | "Welding" | "Painting" | "Delivery";
const PLAN_STAGE: readonly [RegExp, PlanStage][] = [[/^cut/i, "Cutting"], [/^press/i, "Pressing"], [/^bend/i, "Bending"], [/^weld/i, "Welding"], [/^paint/i, "Painting"], [/^deliver/i, "Delivery"]];
/** The TX plan's component codes (its titles read 'CF · Core Frame') as the engine's part names. */
export const TX_PART = { CF: "Core", TC: "Top Cover", TN: "Tank", CB: "Cable Box", MB: "Mono Box", AB: "Arrester Bracket" } as const;
const TX_CODE: Readonly<Record<string, string>> = TX_PART;
/** One done column of a plan: its part (engine name), its stage and its 0-based column. */
export interface PlanBand { part: string; stage: PlanStage; col: number }
/** The done columns from..to of a plan, named by its title rows: row 2 = the part over its first column, row 3 = the
 *  stage. A TX part title is its code ('CF · Core Frame' = Core); MB and LV titles are the part names themselves. */
export function planBands(line: "TX" | "MB" | "LV", rows: Grid, from: number, to: number): PlanBand[] {
  const out: PlanBand[] = [], groups = rows[1] ?? [], heads = rows[2] ?? [];
  let part = "";
  for (let c = from; c <= to; c++) {
    const g = String(groups[c] ?? "").trim(), h = String(heads[c] ?? "").trim(), stage = PLAN_STAGE.find(([re]) => re.test(h))?.[1];
    if (g) part = (line === "TX" && TX_CODE[g.split("·")[0].trim()]) || g;
    if (stage && part) out.push({ part, stage, col: c });
  }
  return out;
}

/** The Log as recorded (Trace shows it so: a Pressing record stays Pressing). */
export type LogLine = RecordOf<typeof LOG_COLS>;
export const logLines = (rows: Grid | undefined): LogLine[] => (rows ?? []).map((r) => recordOf(LOG_COLS, r));

/** The stored tables the engine reads as records (Log and Calc are read on their own: productionRecords, stageRows). */
export interface InputRecords { mtr: MtrLine[]; att: AttendanceRecord[]; zero: ZeroPaper[]; weekly: WeeklyPlanLine[]; pmap: PartsMapLine[]; mof: MoFollowUp[]; count: StockCount[] }
export function inputRecords(inp: { mtr: Grid; att: Grid; zero: Grid; weekly: Grid; pmap: Grid; mof: Grid; count?: Grid }): InputRecords {
  return { mtr: mtrLines(inp.mtr), att: attendanceRecords(inp.att), zero: zeroPapers(inp.zero), weekly: weeklyPlanLines(inp.weekly), pmap: partsMapLines(inp.pmap), mof: moFollowUps(inp.mof), count: stockCounts(inp.count) };
}
