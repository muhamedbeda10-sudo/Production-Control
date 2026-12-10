// The tracking engine, as the app uses it: plan rows, records, attendance and MTR in (TrackInputs), every number the
// screens show out (TrackOutput). Rules change here, with their decision row; the number lock (numberLock.ts) proves a
// refactor changes no number.
import { VER, computeAll, logDays } from "./core";
export { traceFiguresOf, type TraceFigure } from "./core";
export { moKey, partNos } from "./inputs/text";
import { chainCheck, monthDash, planMonths } from "./report/dashLayout";
import { DET_GID, PCS_GID, SRC_GID } from "./report/links";
import { fmtDM, monthLabel, monthsSort } from "./dates";
import { PLAN } from "./layout";

export const ENG = { computeAll, PLAN, fmtDM, logDays, monthDash, monthLabel, planMonths, monthsSort, chainCheck, VER, PCS_GID, DET_GID, SRC_GID };
/** Everything one run of the engine works out for a report day and shift. */
export type TrackOutput = ReturnType<typeof computeAll>;
export type { Cell, Grid, Row } from "./values";
export type { TrackInputs } from "./types";
export type { PlanCols } from "./layout";
export type { AreaAttendance, BoxOrderLine, DashboardResult, DashScope, DashToday, LogCheck, OrderFigures, PlanCell, RuleCheck, PlanOrderLine, PlanPart, TrackingResult, TxOrderLine } from "./result";
export type { DeptAttendance } from "./report/att";
export { LOG_COLS, TX_PART, attendanceRecords, logLines, productionRecords, weeklyPlanLines, type LogLine, type PlanStage, type ProductionRecord, type WeeklyPlanLine } from "./inputs/tables";
export type { ExpectedPaper, PaperGaps, PaperSlot, StageBelow } from "./types";
export type { Dash, DashBlock, DashDelayedList, DashDelayedMo, DashHeat as DashHeatBlocks, DashHeatRow, DashLine as DashLineKey, DashStageShares, DashMonth, DashRaw, DayRaw, GapsRaw, LineFigures, PiecesView, PlanLinks, PlanOut, PlanView } from "./types";
