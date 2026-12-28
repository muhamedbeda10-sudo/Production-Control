// The tracking engine, as the app uses it: plan rows, records, attendance and MTR in (TrackInputs), every number the
// screens show out (TrackOutput). Rules change here, with their ADR (docs/adr/); the number lock (numberLock.ts) proves a
// refactor changes no number.
import { VER, computeAll, logDays } from "./core";
export { closedNoPaperOf, cutProgramsOf, dashboardPieceRows, logRowsOf, mtrDetailsOf, orderPartsOf, packRun, traceFiguresOf, unpackRun, weekCompsOf, type LogRowRead, type MtrDetails, type PackedRun, type TraceFigure } from "./core";
export { moKey, partNos, weeklyBalance } from "./inputs/text";
export { IN_COUNT } from "./counts";
export { weeksInForce } from "./weeks";
export { WEEK_COMPONENT_NAME, weekBacklogOf, type WeekBacklogLine } from "./weekBacklog";
export { RECORD_STAGES, planStageOf } from "./layout";
export { reportStageOf } from "./report/format";
export { attendanceDepts } from "./report/att";
export { deptOf } from "./stages";
import { chainCheck, monthDash, planMonths } from "./report/dashLayout";
import { DET_GID, PCS_GID, SRC_GID } from "./report/links";
import { fmtDM, monthLabel, monthsSort } from "./dates";
export { isOff, workdayIntl } from "./dates";
export { RISK_WORKDAYS } from "./weeklyPlan";
import { PLAN } from "./layout";

export const ENG = { computeAll, PLAN, fmtDM, logDays, monthDash, monthLabel, planMonths, monthsSort, chainCheck, VER, PCS_GID, DET_GID, SRC_GID };
/** Everything one run of the engine works out for a report day and shift. */
export type TrackOutput = ReturnType<typeof computeAll>;
export type { Cell, Grid, Row } from "./values";
export type { TrackInputs } from "./types";
export type { PlanCols } from "./layout";
export type { AreaAttendance, BoxOrderLine, DashboardResult, DashScope, DashToday, LogCheck, LogPlacement, OrderFigures, PlanCell, ConsistencyCheck, DeptPiece, NoOrderUnits, PlanOrderLine, PlanPart, TrackingResult, TxOrderLine } from "./result";
export type { DeptAttendance } from "./report/att";
export { ATT_COLS, CALC_COLS, COUNT_COLS, LOG_COLS, MOF_COLS, MTR_COLS, NO_SETTINGS, PMAP_COLS, settingsFromLists, TX_PART, WEEKLY_COLS, ZERO_COLS, attendanceRecords, logLines, productionRecords, weeklyPlanLines, type LogLine, type PlanStage, type ProductionRecord, type TrackSettings, type WeeklyPlanLine } from "./inputs/tables";
export { mtrLines, type MtrLine } from "./inputs/tables";
export { mtrOutOf, type MtrOut } from "./mtrOut";
export type { ClosedNoPaper, CutPrograms, ExpectedPaper, NoAttendance, OrderPart, OrderParts, OrderPartsComponent, OrderPartsOutside, OrderPartsStage, PaperGaps, PaperSlot, StageBelow, WeekCompDue } from "./types";
export type { Dash, DashBlock, DashDelayedList, DashDelayedMo, DashHeatRow, DashLine, DashStageShares, DashMonth, DashRaw, DayRaw, GapsRaw, LineFigures, PiecesView, PlanLinks, PlanOut, PlanView } from "./types";
