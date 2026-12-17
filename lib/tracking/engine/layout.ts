// The factory's fixed facts the engine counts by: stages, lines, parts, the day tracking started, and where each field
// sits in a plan row (the plan files keep their columns; this is the one place that knows them).
import { LV_PANELS, LV_PANELS_ALWAYS, MB_WSTEPS, SHOT, RECORD_STAGES, isWStep, planStageOf } from "../../domain/rules/routing";

export type Line = "TX" | "MB" | "LV";
export const LINES: readonly Line[] = ["TX", "MB", "LV"];

/** Plan stages in their order. LV / MB have no Delivery stage. */
export const STAGES = ["Cutting", "Bending", "Welding", "Painting", "Delivery"];
export const STAGES4 = STAGES.slice(0, 4);
// the stage words and the plan stage a recorded stage moves are routing's (#762): one home, read here by name
export { LV_PANELS, LV_PANELS_ALWAYS, MB_WSTEPS, SHOT, RECORD_STAGES, isWStep, planStageOf };
export const STAGE_ORDER = ["Cutting", "Bending", "Welding", ...MB_WSTEPS, SHOT, "Painting", "Delivery"];
export const LINE_ORDER = ["TX", "MB", ...LV_PANELS];
/** Tracking starts Thu 03-12-2026 (Beda 05-12 16:59): the plans carry the opening balance, the records everything since. */
export const TRACK_START = 46359;
export const TXP = ["Core", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket", "Fins", "Mono Frame", "Drain Valve"];
export const MBP = ["BODY", "M. D.", "IN. D. T", "IN. D. B", "BOTT", "HNG COV", "Glass", "Aluminum"];
export const LVP = ["ENCLOSURE", "SKID BASE"];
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
/** MB / LV plans: the design column (the order's BOM as its file gives it, `boxPlanUpload`; its own parts map, #1165). */
export const BOX_DESIGN = 6;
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
