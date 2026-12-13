// The factory's fixed facts the engine counts by: stages, lines, parts, the day tracking started, and where each field
// sits in a plan row (the plan files keep their columns; this is the one place that knows them).
import { eq, type Cell } from "./values";

export type Line = "TX" | "MB" | "LV";
export const LINES: readonly Line[] = ["TX", "MB", "LV"];

/** Plan stages in their order. LV / MB have no Delivery stage. */
export const STAGES = ["Cutting", "Bending", "Welding", "Painting", "Delivery"];
export const STAGES4 = STAGES.slice(0, 4);
/** Meter-box welding steps (Beda 05-12 16:48): only Grinding (or a plain 'Welding') moves the plan's Weld column; the earlier
 *  steps are recorded and reported only (Beda 07-12 14:41). */
export const MB_WSTEPS = ["Stud Welding", "Spot Welding", "Assembly Welding", "Full Welding", "Grinding"];
/** Meter-box parts that are pressed (Beda 07-12 09:24): BODY and BOTT go Cut -> Press -> Weld; the press is their 2nd plan
 *  stage (the Bending slot); a recorded 'Pressing' counts as that stage. */
export const MB_PRESS: Readonly<Record<string, 1>> = { body: 1, bott: 1 };
/** Its own recorded stage (Beda 06-12): reported, never moves a plan column. */
export const SHOT = "Shot Blasting";
export const STAGE_ORDER = ["Cutting", "Bending", "Welding", ...MB_WSTEPS, SHOT, "Painting", "Delivery"];
/** Every stage a paper records, in the order the work goes (the one list; Record papers offers these, #347): the plan
 *  stages, a meter box's Pressing and welding steps, and Shot Blasting. */
export const RECORD_STAGES = ["Cutting", "Bending", "Pressing", "Welding", ...MB_WSTEPS, SHOT, "Painting", "Delivery"];
/** The meter-box welding step a stage names ('' when it is none). */
export const isWStep = (s: unknown): string => MB_WSTEPS.find((w) => String(s).toLowerCase() === w.toLowerCase()) ?? "";
/** The plan stage a recorded stage moves (the one map, #276): a meter box's Pressing its Bending slot (MB_PRESS), its
 *  Grinding its Welding (MB_WSTEPS); any other stage itself. */
export const planStageOf = (s: Cell): Cell => (eq(s, "Pressing") ? "Bending" : isWStep(s) === "Grinding" ? "Welding" : s);
export const LINE_ORDER = ["TX", "MB", "USS", "PSS"];
/** Tracking starts Thu 03-12-2026 (Beda 05-12 16:59): the plans carry the opening balance, the records everything since. */
export const TRACK_START = 46359;
export const TXP = ["Core", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket", "Fins", "Mono Frame", "Drain Valve"];
export const MBP = ["BODY", "M. D.", "IN. D. T", "IN. D. B", "BOTT", "HNG COV", "Glass", "Aluminum"];
export const LVP = ["ENCLOSURE", "SKID BASE"];
/** Stages a part never passes: a meter box's Glass and Aluminum are cut, bent and painted, never welded (Beda 07-12 13:01;
 *  Glass bent since 13-12, ADR 0074). Such a part x stage has no component-stage row: it is in no stage set and shows
 *  '-' in its plan cell. */
const NO_STAGE: Readonly<Record<string, readonly string[]>> = { "mb|glass": ["Welding"], "mb|aluminum": ["Welding"] };
export function noStage(tab: unknown, part: unknown, stage: unknown): boolean {
  const a = NO_STAGE[String(tab).toLowerCase() + "|" + String(part).toLowerCase()];
  return !!a && a.indexOf(String(stage)) >= 0;
}

/** Where each field sits in a plan row (0-based columns); totRow / lastData are set by each run for its plan. */
export interface PlanCols {
  fg: number; qty: number; soi: number; mo: number; key: number; doneFrom: number; doneTo: number; area: string; orderAdd: number; sumCol: number;
  bom?: number; status?: number; month?: number; kva?: number; rating?: number; statusCells?: number[];
  week?: number; product?: number; line?: number; totFrom?: number; totTo?: number;
  /** The plan's total row (-1: none) and the end of its order rows: every run sets them for each line first. */
  totRow: number; lastData: number;
}
/** TX plan: BoM, status, month and kVA columns and the cells that decide 'Finished'. */
export interface TxPlanCols extends PlanCols { bom: number; status: number; month: number; kva: number; rating: number; statusCells: number[] }
/** MB / LV plans: week, product and the total row's columns. */
export interface BoxPlanCols extends PlanCols { week: number; product: number; totFrom: number; totTo: number }
/** TX: Cut | Bend | Weld | Paint | Delivery per component; sumCol = Plan qty | Done | Remaining | Achievement. MB / LV: the
 *  same progress group after the Key column (Beda 07-12 12:46). */
export const PLAN: { TX: TxPlanCols; MB: BoxPlanCols; LV: BoxPlanCols } = {
  TX: { fg: 6, qty: 14, soi: 3, mo: 7, bom: 8, key: 55, status: 1, month: 0, kva: 9, rating: 10, doneFrom: 21, doneTo: 53, area: "Area 2", orderAdd: 4,
    statusCells: [25, 30, 35, 40, 45, 50], sumCol: 56, totRow: -1, lastData: 0 },
  MB: { fg: 4, qty: 8, soi: 2, mo: 5, key: 51, week: 1, product: 3, doneFrom: 11, doneTo: 50, totFrom: 8, totTo: 50, area: "Area 3", orderAdd: 0, sumCol: 52, totRow: -1, lastData: 0 },
  LV: { fg: 4, qty: 8, soi: 2, mo: 5, key: 21, week: 1, product: 3, line: 3, doneFrom: 11, doneTo: 20, totFrom: 8, totTo: 20, area: "Area 3", orderAdd: 12, sumCol: 22, totRow: -1, lastData: 0 },
};
