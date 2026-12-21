// What the screens read (H5 S3): the run's figures by name, never by a cell's place. Each plan's order lines with every
// part's stages, every MO's figures, the report day's attendance per area and each TX order's shot blasting to date. The
// tab grids (plans, Daily Report, ...) stay for the Excel report; the screens read this.
import { num0, type Cell, type Grid, type Value } from "./values";
import { PLAN, type Line } from "./layout";
import { TX_PART, boxPlanRow, planBands, productionRecords, txPlanRow, type PlanStage } from "./inputs/tables";
import type { AttArea, DeptAttendance } from "./report/att";
import { SHOT, type Routing } from "../../domain/rules/routing";
import type { DashDelayedList, DashHeat, DashLine, DashStageShares, LineFigures, Order, PaperGaps, PlanOut, TrackInputs } from "./types";

/** One done cell of a plan order line: `done` = pieces done to date (0 when the cell holds no number); `mark` = the plan
 *  says the model has no such part x stage ('-') or buys it outside ('OSP'); `value` = the cell itself (a typed text
 *  shows as it is). */
export interface PlanCell { stage: PlanStage; done: number; mark: "none" | "osp" | null; value: Value }
/** A part of a plan order line with its stages in the plan's order. */
export interface PlanPart { part: string; stages: PlanCell[] }

/** One order line of a plan (one MO) as the Plan Tracker shows it. The order fields keep the plan's cells as they are. */
interface PlanOrderLineBase {
  mo: Value; fg: Value; soi: Value; month: Value; qty: Value;
  /** Planned, Done (whole units), Remaining, Achievement (D115 / D221); blank when the line has no quantity. */
  planned: Cell; done: Cell; remaining: Cell; achievement: Cell;
  parts: PlanPart[];
}
export interface TxOrderLine extends PlanOrderLineBase {
  line: "TX"; bom: Value;
  urgent: Value; customer: Value; kva: Value; rating: Value; fins: Value; sfm: Value; ral: Value; crc: Value;
  /** The plan's other order cells as they are (#900: the report's TX Plan page): its SN#, type, PT, SEC item, OSP tank /
   *  core and remarks. Left out of the number lock until it is next re-taken (`PLAN_LINE_ADDED`). */
  sn: Value; type: Value; pt: Value; secItem: Value; ospTank: Value; ospCore: Value; remarks: Value;
  /** Finished / In Progress / Not Started (D139). */
  status: string;
  /** Shot blasting to date per part (shotBlastToDate). */
  shotBlast: Record<string, number>;
  /** The same on its own papers, before painting closes it, and the line's order key (the closed list, closedNoPaper.ts;
   *  `PLAN_LINE_ADDED`). */
  shotPapers: Record<string, number>; orderKey: string;
}
export interface BoxOrderLine extends PlanOrderLineBase {
  line: "MB" | "LV";
  /** The design number (the panels' and boxes' BoM). */
  design: Value; product: Value; secItem: Value;
  /** The plan's SN (#900; out of the number lock until it is next re-taken, `PLAN_LINE_ADDED`). */
  sn: Value;
}
/** The plan line fields added after the number lock was taken (#900), per plan: the lock leaves them out until it is re-taken. */
export const PLAN_LINE_ADDED = { TX: ["sn", "type", "pt", "secItem", "ospTank", "ospCore", "remarks", "shotPapers", "orderKey"], MB: ["sn"], LV: ["sn"] } as const;
export type PlanOrderLine = TxOrderLine | BoxOrderLine;
type OwnFields<T> = Omit<T, Exclude<keyof PlanOrderLineBase, "mo" | "fg" | "soi" | "month" | "qty">>;

/** The order figures in their old grid order (the Orders grid of the sheet). */
export const ORDER_FIELDS = [
  "key", "lineLabel", "project", "soi", "mo", "moKey", "product", "fgCode", "plannedQty", "planMonth", "dueDate", "planStatus", "done",
  "finishedDayShift", "finishedNightShift", "finishedOnDay", "area", "deliveredOnDay", "deliveredToDate",
  "status", "achievement", "achievementGap", "remaining", "rank", "delayReason", "recoveryAction", "expectedTyped", "expectedDelivery",
  "activeOnDay", "showOpen", "looseParts", "loosePieces", "tab", "projectedFinish", "atRisk", "dueDay",
] as const satisfies readonly (keyof Order)[];
/** Every MO's figures, one record each (Change history's moved MOs compare them). */
export type OrderFigures = Pick<Order, (typeof ORDER_FIELDS)[number]>;

/** The Dashboard's plan blocks of a scope (every MO, or the MOs of one plan month, D120), per line. */
export interface DashScope {
  lines: Record<DashLine, LineFigures>;
  stages: Record<DashLine, DashStageShares>;
  heat: DashHeat;
  delayed: DashDelayedList;
}
/** The report day itself on the Dashboard: machines worked, Log entries (and with an issue), pieces per stage (and per
 *  shift, Day / Night), meter-box weld steps, units supplied (MTR) and its lines, workers present / absent per area,
 *  each line's target per day ('' = no MO). */
export interface DashToday {
  machines: number; entries: number; issues: number; pcs: Record<string, number>; pcsByShift: Record<string, [number, number]>; weldSteps: number;
  supplied: number; mtrLines: number; att: { TR: [number, number]; LV: [number, number] }; target: Record<DashLine, number | "">;
}
export interface DashboardResult { day: DashScope; months: Record<string, DashScope>; today: DashToday }

/** The report day's attendance of one area, its departments in Plant setup's order. */
export interface AreaAttendance { area: AttArea; depts: DeptAttendance[] }

/** What the engine made of one Log row (the n-th Log row of the inputs): its check text ('✓' or '✓ · …' = valid, else
 *  why not), its line (TX / LV / MB, '' when unknown) and where it was placed (the MOs and units, or why not). */
export interface LogCheck {
  check: string; line: string; placed: string;
  /** The orders `placed` names, by name (#277), with the units put on each (null for the order a part row's next unit
   *  goes to: its unit not complete yet). Empty when it is on no order. */
  placements: LogPlacement[];
  /** Its pieces count as whole units: units made with other rows (Parts #) or of several pieces a box (`placed` says "units"). */
  byUnits: boolean;
}
export interface LogPlacement {
  /** The plan row as `placed` names it: its MO cell, or "SOI x" when it has no MO. */
  mo: string;
  /** The MOs that cell holds (a meter box row can hold several: "A + B"); none for a row with no MO. */
  mos: string[];
  units: number | null;
}
/** A Log row's placements as the run works them out (stageFiguresOf), beside its Placed text. */
export type LogPlaced = Pick<LogCheck, "placements" | "byUnits">;

/** One of the engine's own consistency checks (the Rules tab of the sheet: the same number is the same wherever it
 *  shows): its name, whether it holds, and what was compared (+ what is off). */
export interface ConsistencyCheck { name: string; ok: boolean; what: string }

export interface TrackingResult {
  plans: { TX: TxOrderLine[]; MB: BoxOrderLine[]; LV: BoxOrderLine[] };
  logChecks: LogCheck[];
  orders: OrderFigures[];
  attendance: AreaAttendance[];
  dashboard: DashboardResult;
  papers: PaperGaps;
  checks: ConsistencyCheck[];
  production: ProductionReportFigures;
}

/** The production report's figures of the report day (+ shift) by name (#802, ADR 0107): what its Daily Report, Machine
 *  Logs, MTR and Sources pages read. Made with the report grids, from the same values (each cell of a grid once). */
export interface ProductionReportFigures {
  /** The Daily Report's department tables, one cell per department x component of each line group (TX; USS + PSS; MB). */
  depts: DeptCell[];
  /** Machine Logs: what each machine made on the day by shift, down to the part #. */
  machines: MachineCell[];
  /** The Log rows behind each department cell and each machine row (the Sources tab's blocks), one per figure. */
  records: SourceRecord[];
  /** The weekly sheet in force against the MTR (the MTR tab's WEEK PLAN vs SUPPLIED); null without a weekly sheet. */
  mtrWeek: MtrWeek | null;
}
/** One cell of a department table: whole units, the pieces that made no whole unit, the cell as shown ("21 units + 54
 *  pcs"; null where the component has no such stage), the line's target a day, the department's achievement (its row's)
 *  and the key of its Sources block ('' when no record is behind it: Delivery reads the MTR). */
export interface DeptCell {
  group: DashLine; dept: string; stage: string; component: string; label: string;
  units: number | null; pieces: number; shown: number | string | null;
  /** The units the row's Achieved counts for this component (capped at the target), null where it has no such stage (#890). */
  counted: number | null;
  target: number | null; achieved: number | null; fig: string;
  /** Units the cell counts that moved no MO's stage, per shift: made over an MO's plan (Beda 17-12, #1141); 0 where the
   *  cell is not read by MO (pieces, shot blasting, delivery). A shift's units = its MOs' units of the shift + this. */
  overDay: number; overNight: number;
  /** The pieces of the cell's `pieces`, each with the MO (else the BoM) and the part it is of: they sum to `pieces`
   *  (Beda 21-12: a pcs figure opens its own rows). */
  loose: DeptPiece[];
}
/** Pieces of a department cell that made no whole unit: the MO (else BoM) they went on, the part, how many. */
export interface DeptPiece { ref: string; part: string; pcs: number }
/** One machine x line x FG / BoM x MO x part # row of Machine Logs: pieces per shift, the key of its records. */
export interface MachineCell { stage: string; machine: string; line: string; fgBom: string; mo: string; part: string; parts: string; day: number; night: number; key: string }
/** One Log row behind a figure (`kind` dept = a department cell `fig`, machine = a Machine Logs row): its paper's fields,
 *  its pieces (qty x Parts #) and whether the engine counted it. */
export interface SourceRecord {
  kind: "dept" | "machine"; fig: string; title: string; logRow: number;
  shift: string; stage: string; machine: string; mo: string; kva: string; fgBom: string; partsNo: string; part: string; parts: string;
  qty: number | null; pieces: number; counted: string;
}
/** WEEK nn PLAN vs SUPPLIED: the weekly sheet in force from its first day to the report day against the MTR. */
export interface MtrWeek { week: number; from: string; to: string; gap: number; rows: MtrWeekRow[] }
export interface MtrWeekRow {
  soi: string; mo: string; mos: number; bom: string; due: number; supplied: number; gap: number; status: string; dueIn: string;
  comps: { component: string; label: string; due: number; supplied: number }[];
}

export interface TrackingResultOfDeps {
  /** The consistency check rows [name, 'OK' | 'FAIL', what] (checksReport). */
  check: Grid;
  paperGaps: PaperGaps;
  attendance: Record<AttArea, DeptAttendance[]>;
  dashboard: DashboardResult;
  inp: TrackInputs;
  logIJ: [string, Cell, ...string[]][];
  logPlaced: LogPlaced[];
  orders: Order[];
  planOut: Record<Line, PlanOut>;
  /** TX status per plan row index (planCellsOf). */
  txStatus: Record<number, string>;
  /** The run's routing (ADR 0097): which components pass Shot Blasting. */
  routing: Routing;
  production: ProductionReportFigures;
}

const txt = (c: Value) => (c === undefined || c === null ? "" : String(c).trim());
const low = (c: Value) => txt(c).toLowerCase();
/** The Log's TX component names (lower case) as plan parts. */
const SHOT_PART: Readonly<Record<string, string>> = Object.fromEntries(Object.values(TX_PART).map((p) => [p.toLowerCase(), p]));

const cellOf = (stage: PlanStage, value: Value): PlanCell => {
  const t = txt(value);
  return { stage, done: num0(value), mark: t === "-" ? "none" : t === "OSP" ? "osp" : null, value };
};

/**
 * Shot blasting to date per TX order line and part: the Log's valid TX 'Shot Blasting' rows of whole components (a row
 * with Parts # is pieces and makes no unit), up to the report day, put on the TX plan's orders of their FG (and BoM when
 * the row names one): the MO the row names first, else oldest first in the plan's order among the orders not yet
 * Finished, never past what an order still takes of the part (its quantity; none when the plan buys the part or the
 * model lacks it). The plan has no shot-blast column; this is its to-date figure. The Log is read as recorded (the run's
 * own records fill a blank FG in, which would place rows elsewhere). Painting closes shot blasting (#797, Beda 15-12): a
 * part whose route has Shot Blasting is never below its plan Painting cell (the core's: its last plan stage), a floor
 * under the papers, never added to them (ADR 0025).
 */
/** Whether an order line takes shot blasting of a part: the plan neither buys it (OSP) nor lacks it ('-' at every stage). */
export function shotOpen(x: TxOrderLine, part: string): boolean {
  const st = x.parts.find((p) => p.part === part)?.stages;
  return !!st && !st.some((c) => c.mark === "osp") && !st.every((c) => c.mark === "none");
}

function shotBlastToDate(inp: TrackInputs, logIJ: TrackingResultOfDeps["logIJ"], lines: TxOrderLine[], routing: Routing): void {
  const rd = typeof inp.rd === "number" ? inp.rd : Infinity;
  const open = (x: TxOrderLine, part: string) => (shotOpen(x, part) ? num0(x.qty) : 0);
  const give = (x: TxOrderLine, part: string, q: number) => {
    const have = x.shotBlast[part] ?? 0, put = Math.min(q, Math.max(0, open(x, part) - have));
    if (put > 0) x.shotBlast = { ...x.shotBlast, [part]: have + put };
    return q - put;
  };
  productionRecords(inp.log).forEach((r, i) => {
    const part = SHOT_PART[low(r.part)], q = r.qty, day = r.date;
    if (!part || !/^shot blast/i.test(txt(r.stage)) || txt(r.partsNo) || typeof q !== "number" || q <= 0 || typeof day !== "number" || day > rd) return;
    const [check, line] = logIJ[i] ?? [];
    if (!txt(check).startsWith("✓") || txt(line) !== "TX") return;
    const mo = low(r.mo), fg = low(r.fg), bom = low(r.bom);
    const fits = lines.filter((x) => low(x.fg) === fg && (!bom || low(x.bom) === bom));
    const pinned = mo ? fits.filter((x) => low(x.mo) === mo || low(x.mo).endsWith(`/${mo}`)) : [];
    // an order the plan marks Finished takes only what names it
    let left = q;
    for (const x of [...pinned, ...fits.filter((y) => y.status !== "Finished")]) if (left > 0) left = give(x, part, left);
  });
  for (const x of lines) x.shotPapers = { ...x.shotBlast };
  for (const x of lines) for (const p of x.parts) {
    if (!SHOT_PART[low(p.part)] || routing.noStage("TX", p.part, SHOT)) continue;
    const painted = Math.min(p.stages.find((c) => c.stage === "Painting")?.done ?? 0, open(x, p.part));
    if (painted > (x.shotBlast[p.part] ?? 0)) x.shotBlast = { ...x.shotBlast, [p.part]: painted };
  }
}

/** The order lines of one plan (rows with an MO), in the plan's order, with their done cells by part and stage. */
function orderLines<T extends PlanOrderLine>(ctx: TrackingResultOfDeps, line: Line, fields: (row: Cell[], r: number) => OwnFields<T>): T[] {
  const P = PLAN[line], src: Grid = ctx.inp.plans[line] ?? [], grid = ctx.planOut[line]?.grid ?? [];
  const bands = planBands(line, src, P.doneFrom, P.doneTo), byRow = new Map<number, Order>();
  ctx.orders.forEach((o) => { if (o.tab === line) byRow.set(o.rowIdx, o); });
  const out: T[] = [];
  for (let r = 3; r < P.lastData; r++) {
    const f = fields(src[r] ?? [], r);
    if (!txt(f.mo)) continue; // a row with no MO is no order
    const parts: PlanPart[] = [], g = grid[r - 3] ?? [];
    for (const b of bands) {
      const last = parts[parts.length - 1], cell = cellOf(b.stage, g[b.col - P.doneFrom]);
      if (last?.part === b.part) last.stages.push(cell); else parts.push({ part: b.part, stages: [cell] });
    }
    const o = byRow.get(r), on = !!o && o.plannedQty > 0; // the plan's Done group (fillPlanRows)
    out.push({ ...f, planned: on ? o.plannedQty : "", done: on ? o.done : "", remaining: on ? o.remaining : "", achievement: on ? o.achievement : "", parts } as T);
  }
  return out;
}

/** The run's result by name. */
export function trackingResultOf(ctx: TrackingResultOfDeps): TrackingResult {
  const { attendance, check, dashboard, inp, logIJ, logPlaced, orders, paperGaps, production, routing, txStatus } = ctx;
  const txKey = new Map(orders.filter((o) => o.tab === "TX").map((o) => [o.rowIdx, String(o.key)]));
  const TX = orderLines<TxOrderLine>(ctx, "TX", (row, r) => {
    const h = txPlanRow(row);
    return { line: "TX", mo: h.mo, bom: h.bom, fg: h.fg, soi: h.soi, month: h.month, qty: h.qty, urgent: h.urgent, customer: h.customer,
      kva: h.kva, rating: h.rating, fins: h.fins, sfm: h.sfm, ral: h.ral, crc: h.crc, status: txStatus[r] ?? "", shotBlast: {}, shotPapers: {}, orderKey: txKey.get(r) ?? "",
      sn: h.sn, type: h.type, pt: h.pt, secItem: h.secItem, ospTank: h.ospTank, ospCore: h.ospCore, remarks: h.remarks };
  });
  const box = (line: "MB" | "LV") => orderLines<BoxOrderLine>(ctx, line, (row) => {
    const h = boxPlanRow(row);
    return { line, mo: h.mo, design: h.design, fg: h.fg, soi: h.soi, month: h.month, qty: h.qty, product: h.product, secItem: h.secItem, sn: h.sn };
  });
  shotBlastToDate(inp, logIJ, TX, routing);
  return {
    plans: { TX, MB: box("MB"), LV: box("LV") },
    logChecks: logIJ.map(([check, line, placed], i) => ({ check, line: txt(line), placed: placed ?? "", ...logPlaced[i] })),
    orders: orders.map((o) => Object.fromEntries(ORDER_FIELDS.map((f) => [f, o[f]])) as OrderFigures),
    attendance: (["TR", "LV"] as const).map((area) => ({ area, depts: attendance[area] })),
    dashboard,
    papers: paperGaps,
    checks: check.map(([name, status, what]) => ({ name: txt(name), ok: status === "OK", what: txt(what) })),
    production,
  };
}
