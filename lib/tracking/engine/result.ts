// What the screens read (H5 S3): the run's figures by name, never by a cell's place. The plan tabs' rows with each part's
// stages, every MO's figures, the report day's attendance per area and each TX order's shot blasting to date. The tab
// grids (plans, Daily Report, ...) stay for the Excel report; the screens read this.
import type { Cell, Grid, Value } from "./values";
import { PLAN, type Line } from "./layout";
import { boxPlanRow, planBands, productionRecords, txPlanRow, type PlanBand, type PlanStage } from "./inputs/tables";
import { attendanceOf, type AttArea, type AttReportDeps, type DeptAttendance } from "./report/att";
import type { Order, PlanOut, TrackInputs } from "./types";

/** One done cell of a plan row: pieces done to date (a number), '-' = the model has no such part x stage, 'OSP' = bought
 *  outside, '' = nothing yet. */
export interface PlanCell { stage: PlanStage; value: Value }
/** A part of a plan row with its stages in the plan's order. */
export interface PlanPart { part: string; stages: PlanCell[] }

/** One order row of a plan (TX, MB or LV) as the Plan Tracker shows it. Fields keep the plan's cells as they are. */
export interface PlanRow {
  line: Line;
  /** bom: the TX plan's BoM, MB / LV: the design number. */
  mo: Value; bom: Value; fg: Value; soi: Value; month: Value; qty: Value;
  /** TX only: the plan's order and product columns. */
  tx?: { urgent: Value; customer: Value; kva: Value; rating: Value; fins: Value; sfm: Value; ral: Value; crc: Value };
  /** MB / LV only. */
  box?: { product: Value; secItem: Value };
  /** TX: Finished / In Progress / Not Started (D139); MB / LV: none. */
  status: Value;
  /** Planned, Done (whole units), Remaining, Achievement (D115 / D221); blank on a row without a quantity. */
  planned: Value; done: Value; remaining: Value; achievement: Value;
  parts: PlanPart[];
  /** TX: shot blasting to date per part (shotBlastToDate). */
  shotBlast: Record<string, number>;
}

/** Every MO's figures, one record each (Change history's moved MOs compare them). */
export type OrderFigures = Pick<Order, (typeof ORDER_FIELDS)[number]>;
/** The order figures in their old grid order (the Orders grid of the sheet). */
export const ORDER_FIELDS = [
  "key", "lineLabel", "project", "soi", "mo", "moKey", "product", "fgCode", "plannedQty", "planMonth", "dueDate", "planStatus", "done",
  "finishedDayShift", "finishedNightShift", "finishedOnDay", "area", "deliveredOnDay", "deliveredToDate", "fgTransferred", "fgToTransfer",
  "status", "achievement", "achievementGap", "remaining", "rank", "delayReason", "recoveryAction", "expectedTyped", "expectedDelivery",
  "activeOnDay", "showOpen", "looseParts", "loosePieces",
] as const satisfies readonly (keyof Order)[];

/** The report day's attendance of one area, its departments in the Lists' order. */
export interface AreaAttendance { area: AttArea; depts: DeptAttendance[] }

export interface TrackingResult {
  plans: Record<Line, PlanRow[]>;
  orders: OrderFigures[];
  attendance: AreaAttendance[];
}

export interface TrackingResultOfDeps extends AttReportDeps {
  inp: TrackInputs;
  planOut: Record<Line, PlanOut>;
  orders: Order[];
  logIJ: [string, Cell, ...string[]][];
}

const txt = (c: Value) => (c === undefined || c === null ? "" : String(c).trim());
const low = (c: Value) => txt(c).toLowerCase();
const qtyOf = (c: Value) => (typeof c === "number" ? c : 0);
/** The Log's TX component names as plan parts. */
const TX_SHOT_PART: Readonly<Record<string, string>> = { core: "Core", "top cover": "Top Cover", tank: "Tank", "cable box": "Cable Box", "mono box": "Mono Box", "arrester bracket": "Arrester Bracket" };

/**
 * Shot blasting to date per TX plan row and part: the Log's valid TX 'Shot Blasting' rows of whole components (a row with
 * Parts # is pieces and makes no unit), up to the report day, put on the TX plan's orders of their FG (and BoM when the
 * row names one): the MO the row names first, else oldest first in the plan's order among the orders not yet Finished,
 * never past what an order still takes of the part (its quantity, none when the plan buys the part or the model lacks it).
 * The plan has no shot-blast column; this is its to-date figure.
 */
function shotBlastToDate(inp: TrackInputs, logIJ: TrackingResultOfDeps["logIJ"], rows: PlanRow[]): Map<number, Record<string, number>> {
  const rd = typeof inp.rd === "number" ? inp.rd : Infinity, got = new Map<number, Record<string, number>>();
  const open = (k: number, part: string) => {
    const p = rows[k].parts.find((x) => x.part === part), cells = (p?.stages ?? []).map((s) => txt(s.value));
    return p && !cells.includes("OSP") && !cells.every((c) => c === "-") ? qtyOf(rows[k].qty) : 0;
  };
  const give = (k: number, part: string, q: number) => {
    const m = got.get(k) ?? {}, have = m[part] ?? 0, put = Math.min(q, Math.max(0, open(k, part) - have));
    if (put > 0) got.set(k, { ...m, [part]: have + put });
    return q - put;
  };
  productionRecords(inp.log).forEach((r, i) => {
    const part = TX_SHOT_PART[low(r.part)], q = r.qty, day = r.date;
    if (!part || !/^shot blast/i.test(txt(r.stage)) || txt(r.partsNo) || typeof q !== "number" || q <= 0 || typeof day !== "number" || day > rd) return;
    if (!txt(logIJ[i]?.[0]).startsWith("✓") || txt(logIJ[i]?.[1]) !== "TX") return;
    const mo = low(r.mo), fg = low(r.fg), bom = low(r.bom);
    const fits = rows.map((x, k) => ({ x, k })).filter(({ x }) => low(x.fg) === fg && (!bom || low(x.bom) === bom));
    const pinned = mo ? fits.filter(({ x }) => low(x.mo) === mo || low(x.mo).endsWith(`/${mo}`)) : [];
    // an order the plan marks Finished takes only what names it
    const notDone = fits.filter(({ x }) => txt(x.status) !== "Finished");
    let left = q;
    for (const { k } of [...pinned, ...notDone]) if (left > 0) left = give(k, part, left);
  });
  return got;
}

/** The order rows of one plan (rows with an MO), in the plan's order, with their done cells by part and stage. */
function planRows(inp: TrackInputs, planOut: Record<Line, PlanOut>, line: Line): PlanRow[] {
  const P = PLAN[line], src: Grid = inp.plans[line] ?? [], po = planOut[line];
  const bands: PlanBand[] = planBands(src, P.doneFrom, P.doneTo), out: PlanRow[] = [];
  for (let i = 0; i < Math.max(0, P.lastData - 3); i++) {
    const r = src[3 + i] ?? [], grid = po?.grid?.[i] ?? [], sum = po?.sum?.[i] ?? [];
    const head = line === "TX" ? txPlanRow(r) : null, box = line === "TX" ? null : boxPlanRow(r);
    const mo = head ? head.mo : box!.mo;
    if (!txt(mo)) continue; // a row with no MO is no order
    const parts: PlanPart[] = [];
    for (const b of bands) {
      const last = parts[parts.length - 1], cell: PlanCell = { stage: b.stage, value: grid[b.col - P.doneFrom] };
      if (last?.part === b.part) last.stages.push(cell); else parts.push({ part: b.part, stages: [cell] });
    }
    const figures = { status: po?.status?.[i]?.[0], planned: sum[0], done: sum[1], remaining: sum[2], achievement: sum[3], parts, shotBlast: {} };
    out.push(head
      ? { line, mo, bom: head.bom, fg: head.fg, soi: head.soi, month: head.month, qty: head.qty, ...figures,
        tx: { urgent: head.urgent, customer: head.customer, kva: head.kva, rating: head.rating, fins: head.fins, sfm: head.sfm, ral: head.ral, crc: head.crc } }
      : { line, mo, bom: box!.design, fg: box!.fg, soi: box!.soi, month: box!.month, qty: box!.qty, ...figures,
        box: { product: box!.product, secItem: box!.secItem } });
  }
  return out;
}

/** The run's result by name. */
export function trackingResultOf(ctx: TrackingResultOfDeps): TrackingResult {
  const { inp, planOut, orders, logIJ } = ctx;
  const plans = { TX: planRows(inp, planOut, "TX"), MB: planRows(inp, planOut, "MB"), LV: planRows(inp, planOut, "LV") };
  shotBlastToDate(inp, logIJ, plans.TX).forEach((m, k) => { plans.TX[k].shotBlast = m; });
  return {
    plans,
    orders: orders.map((o) => Object.fromEntries(ORDER_FIELDS.map((f) => [f, o[f]])) as OrderFigures),
    attendance: (["TR", "LV"] as const).map((area) => ({ area, depts: attendanceOf(ctx, area) })),
  };
}
