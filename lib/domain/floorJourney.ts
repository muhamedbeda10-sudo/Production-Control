// An order's JOURNEY on the 3D Floor (/floor): for the order picked, each of
// its parts through the stages it passes — how many pieces each stage has
// recorded, of how many are made here — the day the weekly plans first
// promise it, and the lanes its pieces on the floor take next. The figures
// are the Plan Trackers' own: a transformer's is its tracker peek's
// (lib/domain/trackerPeek.ts), nothing counted a second way. Pure —
// lib/server/floor3d.ts builds the journeys of the orders with a piece on
// the floor.

import { DELIVERED_STAGE } from "./constants";
import { FLOOR_ZONE_LABEL, partPieces, type FloorLot, type FloorLvOrder, type FloorRoute } from "./floor3d";
import type { ProductLine } from "./lines";
import { LV_CHAIN, LV_DELIVERED, LV_PRESS, LV_STEPS, lvStepOf, lvStepsOf, type LvState, type LvStep } from "./lv";
import { MB_KIND_LABEL, mbPartNameCounted } from "./meterBox";
import { canSeePath, trackerPartsSeen } from "./tabs";
import { trTrackerPeek, type TrPeekRow } from "./trackerPeek";

/** One part of an order through the journey's stages. */
export interface JourneyPart {
  part: string;
  /** The pieces of it made here: what the order takes, less what is bought in. */
  required: number;
  /** The pieces each stage of `stages` has recorded — null at a stage the part does not pass. */
  cells: (number | null)[];
}

export interface FloorJourney {
  line: ProductLine;
  /** The stages across the card, in the order a piece passes them: the ledger's name of each, and the card's. */
  stages: { key: string; label: string }[];
  parts: JourneyPart[];
  /** The day the weekly plans first promise the order (YYYY-MM-DD) — null where no plan dates it. */
  dueISO: string | null;
}

const whole = (n: number) => Math.max(0, Math.round(n));

/** A transformer order's journey: its tracker peek's own parts and stages — each component the order takes,
 *  for the pieces made here (what is bought in is not on its way). */
export function trJourney(row: TrPeekRow, dueISO: string | null): FloorJourney {
  const peek = trTrackerPeek(row);
  return {
    line: "TR",
    stages: peek.stages.map((s) => ({ key: s.key, label: s.full })),
    parts: peek.parts.map((p) => ({ part: p.name, required: p.target, cells: p.cells.map((c) => (c === null ? null : whole(c))) })),
    dueISO,
  };
}

/** A panel's step as the card names it: the punch is fabrication's, the press its second step. */
const LV_STEP_LABEL: Record<LvStep, string> = { Punching: FLOOR_ZONE_LABEL.Cut, [LV_PRESS]: "Pressing", Bending: FLOOR_ZONE_LABEL.Bending, Painting: FLOOR_ZONE_LABEL.Painting, [LV_DELIVERED]: "Delivered" };

/** A panel order's journey: each part of a box made part by part — in pieces at every stage, its delivery too, a
 *  pressed part through its press — else the panel (or box) whole. */
export function lvJourney(order: FloorLvOrder, dueISO: string | null): FloorJourney {
  const units: { part: string; state: LvState }[] = order.parts?.length
    ? order.parts.map((p) => ({ part: mbPartNameCounted(p.part, order.mbKind), state: partPieces(p) }))
    : [{ part: order.mbKind ? MB_KIND_LABEL[order.mbKind] : "Panel", state: order.state }];
  // the press is a stage of the journey only where one of its parts is pressed
  const steps: readonly LvStep[] = units.some((u) => u.state.punched !== undefined) ? LV_STEPS : LV_CHAIN;
  return {
    line: "LV",
    stages: steps.map((key) => ({ key, label: LV_STEP_LABEL[key] })),
    parts: units.map((u) => {
      const own = lvStepsOf(u.state);
      return { part: u.part, required: u.state.required, cells: steps.map((step) => (own.includes(step) ? whole(lvStepOf(u.state, step)) : null)) };
    }),
    dueISO,
  };
}

/** The journeys an account sees, by the screens hidden from it: an order's journey is its Plan Tracker's figures,
 *  so none of a line whose Plan Tracker is hidden, and no Delivered stage where that column is switched off. */
export function journeysSeen(journeys: Readonly<Record<string, FloorJourney>>, hidden: ReadonlySet<string>): Record<string, FloorJourney> {
  const out: Record<string, FloorJourney> = {};
  for (const [key, j] of Object.entries(journeys)) {
    if (!canSeePath(hidden, "/tracker", j.line)) continue;
    const kept = j.stages.map((s) => s.key !== DELIVERED_STAGE || trackerPartsSeen(hidden, j.line).delivered);
    out[key] = kept.every(Boolean) ? j : { ...j, stages: j.stages.filter((_, i) => kept[i]), parts: j.parts.map((p) => ({ ...p, cells: p.cells.filter((_, i) => kept[i]) })) };
  }
  return out;
}

/** The lanes an order's pieces on the floor take next, by their place among the plan's — an order on hold's none. */
export function journeyRoutes(routes: readonly FloorRoute[], lots: readonly Pick<FloorLot, "zone" | "next" | "onHold">[]): number[] {
  return routes.flatMap((r, i) => (lots.some((l) => !l.onHold && l.zone === r.from && l.next === r.to) ? [i] : []));
}
