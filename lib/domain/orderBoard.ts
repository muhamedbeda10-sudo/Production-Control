// The Orders page (#1256, the five pages): the Plan Tracker's rows drawn as the station each order waits at. No figure
// of its own: the stage figures, the units left and the delivery word are the engine's rows, and the cell that holds an
// order is the Plan Tracker's own (`rowBottleneck` / `lvRowBottleneck` / `lvBottleneck`, trackerView.ts). Pure.
import { ITEMS, ITEM_NAME, isPaintExempt, trackerStagesFor, stageValue, type Item } from "./constants";
import { holdLabel, type HoldView } from "./hold";
import { MB_PART_LABEL, madeOfLabel } from "./meterBox";
import type { MbPart } from "./boxParts";
import { daysBetweenISO, weekStartISO, addDaysISO } from "./dateSlicer";
import { formatDayShort } from "./format";
import type { How } from "./how";
import type { ProductLine } from "./lines";
import { orderStatusText } from "./trackerSummary";
import { lvBottleneck, lvPartGroups, lvPartValue, lvRowBottleneck, rowBottleneck, type LvPartCol } from "./trackerView";
import { LV_STAGES, type LvState } from "./lv";
import type { LvTrackerRow, MasterTrackerRow } from "@/lib/tracking/trackerRows";

/** The station an order waits at. */
export type HeldAt = "idle" | "Cut" | "Pressing" | "Bending" | "Welding" | "ShotBlast" | "Painting" | "made" | "hold" | "closed";
export const HELD_ORDER: readonly HeldAt[] = ["idle", "Cut", "Pressing", "Bending", "Welding", "ShotBlast", "Painting", "made", "hold", "closed"];
export const HELD_LABEL: Record<HeldAt, string> = {
  idle: "Not cut yet", Cut: "Cutting", Pressing: "Pressing", Bending: "Bending", Welding: "Welding", ShotBlast: "Shot blasting",
  Painting: "Painting", made: "Made, to deliver", hold: "On hold", closed: "Closed",
};
/** The station's short word inside a cell. */
export const HELD_SHORT: Record<HeldAt, string> = {
  idle: "Cut", Cut: "Cut", Pressing: "Press", Bending: "Bend", Welding: "Weld", ShotBlast: "Blast", Painting: "Paint", made: "Deliver", hold: "Hold", closed: "Closed",
};

/** Each MO's delivery word, its due day and its last delay note, as the engine's run gives them (lib/server/orderBoard.ts). */
export type OrderDues = Readonly<Record<string, { status: string; due: string | null; reason?: string; recovery?: string }>>;

/** One stage of a component's bar: what is done of the component's need. */
export interface BoardSegment { stage: string; done: number }
export interface BoardCell {
  done: number; need: number;
  /** Units bought outside: they need nothing here. */
  outside: number;
  segments: BoardSegment[];
  /** The stage of this cell that holds the order back, or null. */
  holds: HeldAt | null;
}
export interface BoardRow {
  mo: string; bom: string; customer: string; soi: string; kva: string; months: string[]; planWeek: string | null;
  required: number; made: number; left: number; progress: number | null;
  status: string; delivery: string; due: string | null; daysLate: number | null;
  /** The engine's delay reason and recovery plan (the newest notes), "" when none. */
  reason: string; recovery: string;
  /** What else the plan says of it: customer, colour, fins…, a hold's reason. */
  facts: { label: string; value: string }[];
  late: boolean; urgent: boolean; priority: boolean; noMap: boolean;
  held: HeldAt;
  /** The component that holds it ("Tank"), "" when none does. */
  heldPart: string;
  cells: Record<string, BoardCell>;
}
export interface BoardColumn { key: string; label: string }
export interface OrderBoard {
  line: ProductLine; day: string;
  columns: BoardColumn[];
  /** The stages every full bar reads, in words ("cut, weld, blast, paint, delivered"). */
  reads: string;
  rows: BoardRow[];
}

const SEG_WORD: Record<string, string> = { Cut: "cut", Welding: "weld", ShotBlast: "blast", Painting: "paint", Delivered: "delivered", Punching: "cut", Pressing: "press", Bending: "bend" };
export const segmentWord = (stage: string): string => SEG_WORD[stage] ?? stage.toLowerCase();

/** Days past its due day on `day`, for an order the engine says is Delayed; null when it is not late. The run may count
 *  a day past the page's (the MTR runs ahead of the papers): an order due on the page's own day is not late on it. */
export const lateBy = (delivery: string, due: string | null, day: string): number | null => {
  const n = delivery === "Delayed" && due ? daysBetweenISO(due, day) : 0;
  return n > 0 ? n : null;
};
export const lateHow = (due: string, day: string): How => ({
  counts: `Days from the due day, ${formatDayShort(due)}, to the day on screen, ${formatDayShort(day)}. The due day itself is not late.`,
  source: "Plan files and the weekly plan",
});

const sentence = (s: string) => (s ? s[0] + s.slice(1).toLowerCase() : s);
/** A transformer component in running text ("Core frame"). */
export const itemLabel = (it: Item): string => sentence(ITEM_NAME[it]);

/** An order's row on the plans: an MO moved in part stands in two months, a row for each. */
export const planRowKey = (mo: string, month: string | null | undefined) => `${mo}|${month ?? ""}`;

type Common = Pick<BoardRow, "status" | "delivery" | "due" | "daysLate" | "late" | "reason" | "recovery" | "urgent" | "priority" | "noMap" | "mo" | "bom" | "customer" | "soi" | "months" | "planWeek" | "progress">;
function common(r: MasterTrackerRow | LvTrackerRow, required: number, dues: OrderDues, day: string, noMap: ReadonlySet<string>): Common {
  const d = dues[r.mo], delivery = d?.status ?? "", due = d?.due ?? null, daysLate = lateBy(delivery, due, day);
  return {
    mo: r.mo, bom: r.bom, customer: r.customer ?? "", soi: r.soi ?? "", months: r.months, planWeek: r.planWeek ?? null, progress: r.achievement ?? null,
    status: orderStatusText(r, required), delivery, due, daysLate, late: daysLate !== null, reason: d?.reason ?? "", recovery: d?.recovery ?? "",
    urgent: r.urgent, priority: r.priority, noMap: noMap.has(r.bom.trim().toLowerCase()),
  };
}
/** Where a row with no holding cell stands: closed, on hold, made and not closed, or not started. */
const restOf = (r: { status: string; hold: { onHold: boolean }; remaining: number }): HeldAt => (r.status === "closed" ? "closed" : r.hold.onHold ? "hold" : r.remaining <= 0 ? "made" : "idle");

export function trBoardRow(r: MasterTrackerRow, dues: OrderDues, day: string, noMap: ReadonlySet<string> = new Set()): BoardRow {
  const bn = r.status === "closed" || r.hold.onHold ? null : rowBottleneck(r.required, r.items);
  const holds: HeldAt | null = bn ? (bn.stage === "Finish" ? (isPaintExempt(bn.item) ? "ShotBlast" : "Painting") : bn.stage) : null;
  const cells: Record<string, BoardCell> = {};
  for (const it of ITEMS) {
    const c = r.items[it];
    if (!c || !c.eligible || c.excluded) continue;
    const need = Math.max(0, r.required - c.osp);
    const segments = trackerStagesFor(it).map((stage) => ({ stage, done: Math.min(stageValue(c, stage), need) }));
    cells[it] = { need, outside: Math.min(c.osp, r.required), done: Math.min(isPaintExempt(it) ? c.shp : c.paint, need), segments, holds: bn?.item === it ? holds : null };
  }
  return {
    ...common(r, r.required, dues, day, noMap), kva: r.kva ?? "", required: r.required, made: r.complete, left: r.remaining,
    held: holds ?? restOf(r), heldPart: bn ? itemLabel(bn.item) : "", cells,
    facts: factsOf(r, { Customer: r.customer, Rating: r.rating, Fins: r.fins, "CRC size": r.crcSize, SFM: r.sfm }),
  };
}

const factsOf = (r: { hold: HoldView; colorRal: string | null }, more: Record<string, string | number | null | undefined>): BoardRow["facts"] =>
  Object.entries({ Hold: holdLabel(r.hold), ...more, Colour: r.colorRal }).flatMap(([label, value]) => (value ? [{ label, value: String(value) }] : []));

/** The whole-order column of a panel or box whose plan names no parts. */
export const WHOLE_KEY = "whole";
const lvSegments = (s: LvState, cols: readonly LvPartCol[]): BoardSegment[] => cols.flatMap((c) => { const v = lvPartValue(s, c); return v === null ? [] : [{ stage: c, done: Math.min(v, s.required) }]; });
const LV_COLS: readonly LvPartCol[] = ["Punching", "Pressing", "Bending", "Welding", "Painting"];
const lvHeld = (col: LvPartCol): HeldAt => (col === "Punching" ? "Cut" : col);

/** A line of the sheet's own part block inside a plan (its heading "Required", "Now at", and the lines under it, "2000",
 *  "Painting · 609 to paint"), read as an order by its place: the order it belongs to is a row of its own. */
export const isPlanHeading = (r: Pick<LvTrackerRow, "mo" | "bom">): boolean =>
  /^(required|\d+)$/i.test(r.mo.trim()) && /^(now at|finished|not started|cutting|punching|pressing|bending|welding|painting)\b/i.test(r.bom.trim());

export function lvBoardRow(r: LvTrackerRow, dues: OrderDues, day: string, noMap: ReadonlySet<string> = new Set()): BoardRow {
  const idle = r.status === "closed" || r.hold.onHold;
  const parts = r.parts?.length ? r.parts : null;
  const bn = idle ? null : parts ? lvRowBottleneck(parts) : null;
  const one = idle || parts ? null : lvBottleneck(r.state);
  // the Plan Tracker's bottleneck knows punch, bend and paint; where the plan counts welding, a bent unit waits for it first
  const at = bn ? parts!.find((p) => p.part === bn.part)!.state : r.state, col = bn?.col ?? one;
  const holds: HeldAt | null = col ? (col === "Painting" && at.weld !== undefined && at.weld < at.required ? "Welding" : lvHeld(col)) : null;
  const cellOf = (s: LvState, on: boolean): BoardCell => ({ need: s.required, outside: 0, done: Math.min(s.paint, s.required), segments: lvSegments(s, LV_COLS), holds: on ? holds : null });
  const cells: Record<string, BoardCell> = parts
    ? Object.fromEntries(parts.map((p) => [p.part, cellOf(p.state, bn?.part === p.part)]))
    : { [WHOLE_KEY]: cellOf(r.state, !!one) };
  return {
    ...common(r, r.state.required, dues, day, noMap), kva: r.product ?? "", required: r.state.required, made: r.complete, left: r.remaining,
    held: holds ?? restOf(r), heldPart: bn ? MB_PART_LABEL[bn.part] : "", cells,
    facts: factsOf(r, { Customer: r.customer, "Made as": madeOfLabel(r.mbKind, r.family), "FG code": r.fgCode, "SEC item": r.secItem, "Enclosures bought outside": r.ospEncloser, Remarks: r.remarks, Materials: r.materialsRemarks }),
  };
}

/** A line's board: the rows as given, the columns its orders have. */
export function orderBoardOf(line: ProductLine, day: string, rows: { tr: readonly MasterTrackerRow[]; lv: readonly LvTrackerRow[] }, dues: OrderDues, noMap: ReadonlySet<string> = new Set()): OrderBoard {
  if (line === "TR") {
    return { line, day, columns: ITEMS.map((it) => ({ key: it, label: it === "AR" ? "Arrester" : itemLabel(it) })), reads: "cut, weld, blast, paint, delivered", rows: rows.tr.map((r) => trBoardRow(r, dues, day, noMap)) };
  }
  const board = rows.lv.map((r) => lvBoardRow(r, dues, day, noMap));
  const columns: BoardColumn[] = lvPartGroups(rows.lv, LV_STAGES).map((g): { key: MbPart; label: string } => ({ key: g.part, label: MB_PART_LABEL[g.part] }));
  if (board.some((r) => r.cells[WHOLE_KEY])) columns.push({ key: WHOLE_KEY, label: line === "LV" ? "Panel" : "Box" });
  const used = new Set(board.flatMap((r) => Object.values(r.cells).flatMap((c) => c.segments.map((s) => s.stage))));
  return { line, day, columns, reads: LV_COLS.filter((c) => used.has(c)).map(segmentWord).join(", ") || "cut, bend, paint", rows: board };
}

/** Units of an order made in full that have not all left: a transformer's figures count a unit made before its last
 *  steps, so an order with nothing left can still wait. Null where delivery is not recorded or units are still left. */
export function toDeliver(r: Pick<BoardRow, "left" | "required" | "cells">): number | null {
  if (r.left > 0) return null;
  const gone = Object.values(r.cells).flatMap((c) => { const s = c.segments.find((x) => x.stage === "Delivered"); return s && c.need > 0 ? [c.need - s.done] : []; });
  return gone.length && Math.max(...gone) > 0 ? Math.max(...gone) : null;
}
/** Past its day with units left and still not late: the weekly sheet's own dates for it are met, what is left is on none. */
export const pastNotLate = (r: Pick<BoardRow, "late" | "left" | "due">, day: string): boolean => !r.late && r.left > 0 && !!r.due && r.due < day;

export const GROUP_BY = ["held", "bom", "week", "due"] as const;
export type GroupBy = (typeof GROUP_BY)[number];
export interface BoardGroup { key: string; label: string; rows: BoardRow[]; late: number }

/** Where a station's group stands: those with late orders first, then the others in the order of the work, then what is
 *  not cut yet, on hold, closed (#1270). */
const heldRank = (k: HeldAt, late: boolean): string => `${k === "closed" ? 4 : k === "hold" ? 3 : k === "idle" ? 2 : late ? 0 : 1}${String(HELD_ORDER.indexOf(k)).padStart(2, "0")}`;
/** Where a BoM stands: the one with the latest order first, then the nearest due day. */
const bomRank = (list: readonly BoardRow[]): string => `${String(9999 - Math.max(0, ...list.map((r) => r.daysLate ?? 0))).padStart(4, "0")}${list.map((r) => r.due ?? "9").sort()[0]}`;

/** The orders in groups: by the station they wait at, by BoM, by the week they are due in, or by their due day. In a
 *  group the latest first, then the nearest due day. */
export function boardGroups(rows: readonly BoardRow[], by: GroupBy): BoardGroup[] {
  const keyOf = (r: BoardRow) => (by === "held" ? r.held : by === "bom" ? r.bom : !r.due ? "" : by === "due" ? r.due : weekStartISO(r.due));
  const map = new Map<string, BoardRow[]>();
  for (const r of rows) { const k = keyOf(r); map.set(k, [...(map.get(k) ?? []), r]); }
  const rank = (k: string) => (by === "held" ? heldRank(k as HeldAt, map.get(k)!.some((r) => r.late)) : by === "bom" ? bomRank(map.get(k)!) + k : k || "9");
  const label = (k: string) => (by === "held" ? HELD_LABEL[k as HeldAt] : by === "bom" ? k || "No BoM" : !k ? "No due day" : by === "due" ? formatDayShort(k) : `${formatDayShort(k)} to ${formatDayShort(addDaysISO(k, 6))}`);
  return [...map].sort(([a], [b]) => rank(a).localeCompare(rank(b))).map(([key, list]) => ({
    key, label: label(key), late: list.filter((r) => r.late).length,
    rows: [...list].sort((a, b) => (b.daysLate ?? -1) - (a.daysLate ?? -1) || (a.due ?? "9").localeCompare(b.due ?? "9") || a.mo.localeCompare(b.mo)),
  }));
}

/** A BoM's cells: its orders' added up, a component held where the earliest of them is. */
export function sumCells(rows: readonly BoardRow[]): Record<string, BoardCell> {
  const out: Record<string, BoardCell> = {};
  for (const r of rows) for (const [k, c] of Object.entries(r.cells)) {
    const o = out[k];
    if (!o) { out[k] = { ...c, segments: c.segments.map((s) => ({ ...s })) }; continue; }
    o.done += c.done; o.need += c.need; o.outside += c.outside;
    for (const s of c.segments) { const at = o.segments.find((x) => x.stage === s.stage); if (at) at.done += s.done; else o.segments.push({ ...s }); }
    if (c.holds && (!o.holds || HELD_ORDER.indexOf(c.holds) < HELD_ORDER.indexOf(o.holds))) o.holds = c.holds;
  }
  return out;
}

/** Whether nothing of an order is made yet: its cells say nothing but zeros. */
export const nothingMade = (r: BoardRow): boolean => r.held === "idle" && Object.values(r.cells).every((c) => c.segments.every((s) => s.done === 0));

/** What holds the late orders, the largest group first: they add up to the late total. */
export interface LateHeld { key: HeldAt; label: string; count: number; lines: { line: ProductLine; count: number }[] }
export function lateByHeld(rows: readonly (BoardRow & { line: ProductLine })[]): LateHeld[] {
  const n = new Map<HeldAt, Map<ProductLine, number>>();
  for (const r of rows) if (r.late) { const by = n.get(r.held) ?? new Map<ProductLine, number>(); n.set(r.held, by.set(r.line, (by.get(r.line) ?? 0) + 1)); }
  return [...n].map(([key, by]) => ({ key, lines: [...by].map(([line, count]) => ({ line, count })), count: [...by.values()].reduce((a, b) => a + b, 0), label: key === "made" ? "Made, not delivered" : HELD_LABEL[key] })).sort((a, b) => b.count - a.count || HELD_ORDER.indexOf(a.key) - HELD_ORDER.indexOf(b.key));
}

/** The late orders with units still to make nearest to done, the most finished first (`progress`: every stage counted, the engine's Achievement). */
export const closestToFinished = <R extends BoardRow>(rows: readonly R[], n = 5): R[] =>
  rows.filter((r) => r.late && r.left > 0).sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0) || (b.daysLate ?? 0) - (a.daysLate ?? 0)).slice(0, n);
