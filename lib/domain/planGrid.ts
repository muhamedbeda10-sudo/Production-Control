// One month plan as a grid (#1459): a row a BoM with its orders inside it, a column a component's stage, in whole units.
// No figure of its own: what is made, the stages and the cell an order waits at are the Orders page's own board
// (lib/domain/orderBoard.ts); here they are only laid side by side and added up over a BoM's orders. Pure.
import { monthLabelSortKey } from "./dates";
import { formatFigure } from "./format";
import type { ProductLine } from "./lines";
import { planRowKey, type BoardCell, type BoardRow, type HeldAt, type OrderBoard } from "./orderBoard";
import { typeOf } from "./orderCalls";

/** What an order's plan row asks for, as the board does not say it: the stages it writes for each component (a stage it
 *  leaves out is none), and its fins. By `planRowKey`. */
export interface PlanSteps { parts: Readonly<Record<string, readonly string[]>>; fins: GridCell | "outside" | null }
export interface GridCell { done: number; need: number }
/** One column of stages: a component and a stage of it. */
export interface GridStep { id: string; part: string; label: string; stage: string; head: string }
export const GRID_STATES = ["late", "work", "idle", "done"] as const;
/** Late, in work, not cut yet, finished. A BoM stands with the worst of its orders. */
export type GridState = (typeof GRID_STATES)[number];
export const GRID_STATE: Record<GridState, string> = { late: "Late", work: "In work", idle: "Not cut yet", done: "Finished" };
export interface GridRow {
  key: string; bom: string;
  /** Its order; "" on a BoM of several. */
  mo: string; orders: GridRow[];
  type: string; required: number; made: number; left: number;
  fins: PlanSteps["fins"];
  /** By the step's id; a step that is not there is not needed. */
  cells: Record<string, GridCell>;
  /** The components bought outside: they need nothing here. */
  outside: string[];
  /** The step it waits at: an order's own; on a BoM of several, where the most units of its begun orders wait. */
  waits: string | null;
  /** Units left on its orders that are not cut yet: they wait at no step of their own. */ idle: number;
  state: GridState; daysLate: number | null; due: string | null; urgent: boolean;
}
export interface PlanGrid {
  line: ProductLine; month: string;
  steps: GridStep[]; /** Any order of it takes fins. */ fins: boolean;
  rows: GridRow[];
  required: number; made: number; left: number; orders: number;
}

/** What a stage is called over its column. */
export const STAGE_HEAD: Record<string, string> = { Cut: "Cut", Punching: "Cut", Pressing: "Press", Bending: "Bend", Welding: "Weld", ShotBlast: "Blast", Painting: "Paint", Delivered: "Sent" };
export const FINS_STEP = "fins";
const stepId = (part: string, stage: string) => `${part}:${stage}`;
/** The plan's month of an order, as Every plan counts it. */
const monthOf = (r: Pick<BoardRow, "months">) => r.months[0] ?? "";

/** The months a board has a plan of, the newest first. */
export const gridMonths = (rows: readonly Pick<BoardRow, "months" | "required">[]): string[] =>
  [...new Set(rows.filter((r) => r.required > 0).map(monthOf))].sort((a, b) => monthLabelSortKey(b) - monthLabelSortKey(a));
/** How an address names a plan whose rows say no month. */
export const NO_MONTH = "none";
/** The month a line opens on: the one asked, the day's own, else the newest with units left, else the newest. */
export function gridMonth(rows: readonly BoardRow[], asked: string, now: string): string | null {
  const months = gridMonths(rows);
  return [asked, now].filter(Boolean).map((m) => (m === NO_MONTH ? "" : m)).find((m) => months.includes(m)) ?? months.find((m) => rows.some((r) => monthOf(r) === m && r.left > 0)) ?? months[0] ?? null;
}

/** A cell's pieces as the whole units they make: a unit may take several of a part (a box has three hinge covers). */
const units = (pieces: number, need: number, of: number) => (need > 0 && need !== of ? Math.floor((pieces * of) / need + 1e-9) : pieces);
const stateOf = (r: BoardRow): GridState => (r.left <= 0 || r.held === "closed" ? "done" : r.late ? "late" : r.held === "idle" ? "idle" : "work");

/** The stages of a component that the plan of this order asks for; one the plan does not know of keeps them all. */
function stepsOf(cell: BoardCell, part: string, plan: PlanSteps | undefined) {
  const asked = plan?.parts[part];
  return cell.segments.filter((s) => !asked || s.stage === "ShotBlast" || asked.includes(s.stage));
}
/** The column of the stage a cell waits at: cutting is called punching on a panel and a box. */
const heldStep = (part: string, cell: BoardCell, at: HeldAt) => { const s = cell.segments.find((x) => x.stage === at || (at === "Cut" && x.stage === "Punching")); return s ? stepId(part, s.stage) : null; };

function orderRow(line: ProductLine, r: BoardRow, i: number, plan: PlanSteps | undefined): GridRow {
  const cells: GridRow["cells"] = {}, outside: string[] = [];
  let waits: string | null = null;
  for (const [part, c] of Object.entries(r.cells)) {
    if (c.need <= 0) { if (c.outside > 0) outside.push(part); continue; }
    const need = c.outside > 0 ? c.need : r.required;
    for (const s of stepsOf(c, part, plan)) cells[stepId(part, s.stage)] = { need, done: units(s.done, c.need, need) };
    if (c.holds) waits = heldStep(part, c, c.holds);
  }
  return {
    key: `${planRowKey(r.mo, monthOf(r))}|${i}`, bom: r.bom, mo: r.mo, orders: [], type: typeOf(line, r.kva), required: r.required, made: r.made, left: Math.max(0, r.left), fins: plan?.fins ?? null,
    cells, outside, waits: waits && cells[waits] ? waits : null, state: stateOf(r), daysLate: r.daysLate, due: r.due, urgent: r.urgent, idle: r.held === "idle" ? Math.max(0, r.left) : 0,
  };
}

const sum = <T>(rows: readonly T[], of: (r: T) => number) => rows.reduce((n, r) => n + of(r), 0);
const added = (cells: readonly (GridCell | null | undefined)[]): GridCell | null => { const own = cells.filter((c) => !!c); return own.length ? { done: sum(own, (c) => c.done), need: sum(own, (c) => c.need) } : null; };
/** A BoM's orders as one row; a BoM of one order is that order. */
function bomRow(bom: string, orders: GridRow[], steps: readonly GridStep[]): GridRow {
  if (orders.length === 1) return orders[0];
  const cells: GridRow["cells"] = {}, waiting = new Map<string, number>();
  for (const s of steps) { const c = added(orders.map((o) => o.cells[s.id])); if (c) cells[s.id] = c; }
  for (const o of orders) if (o.waits) waiting.set(o.waits, (waiting.get(o.waits) ?? 0) + o.left);
  const places = steps.filter((s) => waiting.has(s.id)).sort((a, b) => waiting.get(b.id)! - waiting.get(a.id)!);
  const late = orders.map((o) => o.daysLate ?? 0), open = orders.filter((o) => o.state !== "done");
  const fins = added(orders.map((o) => (o.fins === "outside" ? null : o.fins)));
  return {
    key: `bom|${bom}`, bom, mo: "", orders, type: orders[0].type, required: sum(orders, (o) => o.required), made: sum(orders, (o) => o.made), left: sum(orders, (o) => o.left),
    fins: fins ?? (orders.some((o) => o.fins === "outside") ? "outside" : null),
    cells, outside: [...new Set(orders.flatMap((o) => o.outside))].filter((p) => !steps.some((s) => s.part === p && cells[s.id])), waits: places[0]?.id ?? null, idle: sum(orders, (o) => o.idle),
    // one begun order puts the BoM in work, whatever its others stand at
    state: !open.length ? "done" : open.some((o) => o.state === "late") ? "late" : orders.every((o) => o.state === "idle") ? "idle" : "work",
    daysLate: Math.max(...late) || null, due: open.map((o) => o.due ?? "9").sort()[0]?.replace(/^9$/, "") || null, urgent: open.some((o) => o.urgent),
  };
}

const share = (r: Pick<GridRow, "made" | "required">) => (r.required ? r.made / r.required : 0);
/** Late first and the latest of them, then what is nearest to its end. */
const inOrder = (a: GridRow, b: GridRow) => GRID_STATES.indexOf(a.state) - GRID_STATES.indexOf(b.state) || (b.daysLate ?? 0) - (a.daysLate ?? 0) || share(b) - share(a) || (a.due ?? "9").localeCompare(b.due ?? "9") || a.bom.localeCompare(b.bom) || a.mo.localeCompare(b.mo);

/** A month plan of a line's board, the closed orders in it; cancelled ones (quantity 0) are no part of it. */
export function planGridOf(board: Pick<OrderBoard, "line" | "columns" | "rows">, month: string, plans: ReadonlyMap<string, PlanSteps>): PlanGrid {
  const mine = board.rows.filter((r) => r.required > 0 && monthOf(r) === month);
  const orders = mine.map((r, i) => orderRow(board.line, r, i, plans.get(planRowKey(r.mo, monthOf(r)))));
  const used = new Set(orders.flatMap((o) => Object.keys(o.cells)));
  // the stages stand in the order the board gives them, over all the orders that have the component
  const steps = board.columns.flatMap((c): GridStep[] => {
    const stages = [...new Set(["Cut", "Punching", "Pressing", "Bending", "Welding", "ShotBlast", "Painting", "Delivered"])].filter((s) => used.has(stepId(c.key, s)));
    return stages.map((stage) => ({ id: stepId(c.key, stage), part: c.key, label: c.label, stage, head: STAGE_HEAD[stage] ?? stage }));
  });
  const boms = new Map<string, GridRow[]>();
  for (const o of orders) { const k = (o.bom || o.mo).trim().toUpperCase(); boms.set(k, [...(boms.get(k) ?? []), o]); }
  const rows = [...boms.values()].map((own) => bomRow(own[0].bom || own[0].mo, [...own].sort(inOrder), steps)).sort(inOrder);
  return { line: board.line, month, steps, fins: orders.some((o) => o.fins !== null), rows, required: sum(orders, (o) => o.required), made: sum(orders, (o) => o.made), left: sum(orders, (o) => o.left), orders: orders.length };
}

/** How the plan stands, in one line: "143 of 809 transformers finished, 666 left". */
export function gridSays(g: Pick<PlanGrid, "line" | "month" | "required" | "made" | "left">): string {
  const many = { TR: "transformers", LV: "panels", MB: "boxes" }[g.line];
  return `${g.month || "No month"}: ${formatFigure(g.made)} of ${formatFigure(g.required)} ${many} finished, ${g.left ? `${formatFigure(g.left)} left` : "none left"}`;
}
/** Where a row stands, in its last cell: "9 days late". */
export const stateSays = (r: Pick<GridRow, "state" | "daysLate">): string => (r.state === "late" && r.daysLate ? `${formatFigure(r.daysLate)} day${r.daysLate === 1 ? "" : "s"} late` : GRID_STATE[r.state]);
/** What of it nothing was cut of: "112 not cut yet"; "" when its state says so already. */
export const idleSays = (r: Pick<GridRow, "state" | "idle" | "left">): string => (!r.idle || r.state === "idle" ? "" : r.idle >= r.left ? GRID_STATE.idle : `${formatFigure(r.idle)} not cut yet`);
/** The step a row waits at, in words: "Tank, weld". */
export const waitsSays = (r: Pick<GridRow, "waits">, steps: readonly GridStep[]): string => { const s = steps.find((x) => x.id === r.waits); return s ? `${s.label}, ${s.head.toLowerCase()}` : ""; };
