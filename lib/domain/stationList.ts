// The new Orders page, By station (ADR 0134): what each station can take now. Read off the board's cells
// (lib/domain/orderBoard.ts, the engine's stages), one subtraction per step; no figure of its own. Pure.
import { HELD_LABEL, planRowKey, type BoardCell, type BoardRow, type HeldAt, type OrderBoard } from "./orderBoard";
import type { How } from "./how";
import type { ProductLine } from "./lines";

/** A station: the board's stages, with cutting under one name on the three lines. */
export type Station = "Cut" | "Pressing" | "Bending" | "Welding" | "ShotBlast" | "Painting" | "Delivered";
const ORDER: readonly Station[] = ["Cut", "Pressing", "Bending", "Welding", "ShotBlast", "Painting", "Delivered"];
const stationOf = (stage: string): Station => (stage === "Punching" ? "Cut" : stage as Station);
export const STATION_LABEL: Record<Station, string> = { ...pick(HELD_LABEL, ["Pressing", "Bending", "Welding", "ShotBlast", "Painting"]), Cut: "Still to cut", Delivered: "Delivery" };
/** The head of the figure a station works from. */
export const READY_LABEL: Record<Station, string> = {
  Cut: "Still to cut", Pressing: "Ready to press", Bending: "Ready to bend", Welding: "Ready to weld", ShotBlast: "Ready to blast", Painting: "Ready to paint", Delivered: "Ready to deliver",
};
const VERB: Record<Station, string> = { Cut: "cutting", Pressing: "pressing", Bending: "bending", Welding: "welding", ShotBlast: "shot blasting", Painting: "painting", Delivered: "delivery" };

function pick<K extends HeldAt>(all: Record<HeldAt, string>, keys: readonly K[]): Record<K, string> {
  return Object.fromEntries(keys.map((k) => [k, all[k]])) as Record<K, string>;
}

/** What one component of an order has for a station. */
export interface AtStation {
  station: Station;
  /** Pieces the station before has finished and this one has not; at cutting, all that is not cut. */
  ready: number;
  /** Pieces the station before has not finished either; null at a station with none before it. */
  coming: number | null;
  /** How many more this station counts than the one before: a paper is missing there. */
  ahead: number;
}

/** A component's stations with something to do, in the order of the work. */
export function atStations(cell: Pick<BoardCell, "need" | "segments">): AtStation[] {
  return cell.segments.flatMap((s, i): AtStation[] => {
    const before = i ? cell.segments[i - 1].done : cell.need, gap = before - s.done;
    const coming = i ? cell.need - before : null;
    return gap !== 0 || coming ? [{ station: stationOf(s.stage), ready: Math.max(0, gap), coming, ahead: Math.max(0, -gap) }] : [];
  });
}

/** The fins of a transformer: a figure of the plan row, no column of the board. */
export const FINS = "fins";

/** Why an order is late, as the late list says it (lib/tracking/lateOrders.ts). */
export interface LateWord { /** The order as a delay note names it. */ moKey: string; daysLate: number; reason: string | null; words: string; /** Its newest note says it is done, and it is not. */ says?: boolean; /** The completion day its notes promise. */ promised?: string | null }

export interface StationRow extends AtStation {
  key: string; mo: string; month: string; /** The component's column on the board; `fins` for the fins. */ partKey: string; bom: string; product: string; customer: string; soi: string;
  part: string; required: number; left: number; due: string | null; priority: boolean; hold: boolean;
  /** Fins: made from their first step here, so nothing before says they are ready. They stand outside the ready sum. */
  toMake: boolean;
  late: LateWord | null;
}

export interface StationCount { station: Station; ready: number; orders: number; late: number; toMake: number }
export interface StationList { line: ProductLine; stations: StationCount[]; rows: StationRow[] }

const byUrgency = (a: StationRow, b: StationRow) =>
  (b.late?.daysLate ?? 0) - (a.late?.daysLate ?? 0) || (a.due ?? "9").localeCompare(b.due ?? "9") || a.mo.localeCompare(b.mo) || a.part.localeCompare(b.part);

/** A line's stations and every row that has something ready at one of them, the latest order first, then the nearest due
 *  day. `finsLeft` = the fins still to make by plan row (transformers). Closed and cancelled orders have nothing to do. */
export function stationListOf(board: Pick<OrderBoard, "line" | "columns" | "rows">, late: ReadonlyMap<string, LateWord>, finsLeft: ReadonlyMap<string, number> = new Map()): StationList {
  const label = new Map(board.columns.map((c) => [c.key, c.label]));
  const open = board.rows.filter((r) => r.held !== "closed" && r.required > 0);
  const rows = open.flatMap((r) => {
    const id = planRowKey(r.mo, r.months[0]);
    const base = headOf(r, late.get(r.mo.toUpperCase()) ?? null);
    const made = Object.entries(r.cells).flatMap(([key, cell]) => atStations(cell).map((s): StationRow => ({ ...base, ...s, key: `${s.station}|${id}|${r.bom}|${key}`, part: label.get(key) ?? key, partKey: key, toMake: false })));
    const fins = finsLeft.get(id) ?? 0;
    return fins > 0 ? [...made, { ...base, station: "Welding" as const, ready: fins, coming: null, ahead: 0, key: `Welding|${id}|${r.bom}|fins`, part: "Fins", partKey: FINS, toMake: true }] : made;
  });
  const used = new Set(open.flatMap((r) => Object.values(r.cells).flatMap((c) => c.segments.map((s) => stationOf(s.stage)))));
  const work = rows.filter((r) => r.ready > 0 || r.ahead > 0).sort(byUrgency);
  return { line: board.line, rows: work, stations: ORDER.filter((s) => used.has(s)).map((station) => countOf(station, work.filter((r) => r.station === station))) };
}

const headOf = (r: BoardRow, late: LateWord | null): Omit<StationRow, keyof AtStation | "key" | "part" | "partKey" | "toMake"> => ({
  mo: r.mo, month: r.months[0] ?? "", bom: r.bom, product: r.kva, customer: r.customer, soi: r.soi, required: r.required, left: r.left, due: r.due, priority: r.priority || r.urgent, hold: r.held === "hold", late,
});

function countOf(station: Station, rows: readonly StationRow[]): StationCount {
  const ready = rows.filter((r) => !r.toMake && r.ready > 0), mos = (list: readonly StationRow[]) => new Set(list.map((r) => r.mo)).size;
  const sum = (list: readonly StationRow[]) => list.reduce((n, r) => n + r.ready, 0);
  return { station, ready: sum(ready), orders: mos(ready), late: mos(rows.filter((r) => r.late)), toMake: sum(rows.filter((r) => r.toMake)) };
}

/** How a station's figure is worked out. */
export const stationHow = (station: Station): How => ({
  counts: station === "Cut" ? "Components of the open orders not cut yet." : `Components the station before has finished and ${VERB[station]} has not.`,
  rule: "Each component is counted by itself (a tank, a top cover, a door), not as a whole unit. Bought outside is left out.",
  source: "Plan files, shift papers" + (station === "Delivered" ? " and the MTR" : ""),
});

/** The station the page opens on: where the most late orders wait, else the first with something ready. */
export function openingStation(list: Pick<StationList, "stations">): Station | null {
  const late = list.stations.reduce<StationCount | null>((best, s) => (s.late > (best?.late ?? 0) ? s : best), null);
  return (late ?? list.stations.find((s) => s.ready > 0) ?? list.stations[0])?.station ?? null;
}

/** The rows that hold every word typed: an order, its BoM, product, component, customer or sales order. */
export function searchRows(rows: readonly StationRow[], text: string): StationRow[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => { const all = `${r.mo} ${r.bom} ${r.product} ${r.part} ${r.customer} ${r.soi} ${r.late?.reason ?? ""}`.toLowerCase(); return words.every((w) => all.includes(w)); });
}

/** The late orders among the picked rows, each once, as a delay note names them; `others` = the orders that are not late. */
export function lateOf(rows: readonly Pick<StationRow, "mo" | "late">[]): { late: string[]; others: number } {
  return { late: [...new Set(rows.flatMap((r) => (r.late ? [r.late.moKey] : [])))], others: new Set(rows.filter((r) => !r.late).map((r) => r.mo)).size };
}
