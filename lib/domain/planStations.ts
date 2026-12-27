// Where a month plan's units stand (R036, #1396), and what the plan still needs of a station a day (R037, #1395). Read off
// the orders' board (lib/domain/orderBoard.ts, the engine's stages): no count of its own. Pure.
import type { BoardCell, BoardRow } from "./orderBoard";
import { formatFigure } from "./format";
import { STATION_LABEL, type Station } from "./stationList";

/** The stations a unit is made at, in the order of the work. Delivery is after the plan: a unit made is off it. */
export const MAKING = ["Cut", "Pressing", "Bending", "Welding", "ShotBlast", "Painting"] as const satisfies readonly Station[];
export type Making = (typeof MAKING)[number];
const placeOf = (stage: string) => MAKING.indexOf((stage === "Punching" ? "Cut" : stage) as Making);

type Order = Pick<BoardRow, "required" | "left" | "held" | "cells">;
const DUST = 1e-6;
/** Whole units of the order whose own share of a component is through every station it has up to this one. */
function unitsThrough(c: BoardCell, ordered: number, station: number): number {
  const own = c.segments.filter((s) => { const at = placeOf(s.stage); return at >= 0 && at <= station; }), all = c.need + c.outside;
  return !own.length || all <= 0 ? ordered : Math.floor(((own[own.length - 1].done + c.outside) * ordered) / all + DUST);
}

/** An order's units by the station they stand at: a unit stands where the component of it that is least far waits. What the
 *  order counts as made (a closed one whole) stands at none. */
export function standsAt(r: Order): Partial<Record<Making, number>> {
  const made = r.held === "closed" ? r.required : Math.max(0, r.required - r.left), cells = Object.values(r.cells);
  const used = MAKING.filter((_, i) => cells.some((c) => c.segments.some((s) => placeOf(s.stage) === i)));
  if (!used.length) return r.required > made ? { Cut: r.required - made } : {};
  const out: Partial<Record<Making, number>> = {};
  let before = r.required;
  for (const s of used) {
    // the order's own count of what is made is the last word: its last station closes on it
    const through = s === used[used.length - 1] ? made : Math.min(before, Math.max(made, Math.min(...cells.map((c) => unitsThrough(c, r.required, MAKING.indexOf(s))))));
    if (before > through) out[s] = before - through;
    before = through;
  }
  return out;
}

export interface PlanOrderAt { mo: string; bom: string; kva: string; units: number }
/** A plan's units at a station, with the orders they are of, the most units first. */
export interface PlanAt { station: Making; units: number; orders: PlanOrderAt[] }
/** A plan's units by station, in the order of the work; the stations with none left out. */
export function planStations(rows: readonly (Order & Pick<BoardRow, "mo" | "bom" | "kva">)[]): PlanAt[] {
  const at = rows.map((r) => ({ r, at: standsAt(r) }));
  return MAKING.flatMap((station) => {
    const orders = at.flatMap(({ r, at }) => (at[station] ? [{ mo: r.mo, bom: r.bom, kva: r.kva, units: at[station] }] : [])).sort((a, b) => b.units - a.units || a.bom.localeCompare(b.bom) || a.mo.localeCompare(b.mo));
    return orders.length ? [{ station, units: orders.reduce((n, o) => n + o.units, 0), orders }] : [];
  });
}

/** The same in words: "512 made, 47 painting, 318 still to cut". */
export const planStandsAt = (made: number, at: readonly Pick<PlanAt, "station" | "units">[]): string =>
  [`${formatFigure(made)} made`, ...[...at].reverse().map((x) => `${formatFigure(x.units)} ${STATION_LABEL[x.station].toLowerCase()}`)].join(", ");

/** Whole units a working day a station still has to pass for the plan to finish in its month: what stands at it or before it over the
 *  working days left. Null with no working day left. */
export function stationNeeds(plan: readonly Pick<PlanAt, "station" | "units">[], station: Making, workDays: number): number | null {
  if (workDays <= 0) return null;
  const upTo = MAKING.indexOf(station);
  return Math.ceil(plan.filter((p) => MAKING.indexOf(p.station) <= upTo).reduce((n, p) => n + p.units, 0) / workDays - DUST);
}
