// The QUEUE in front of each bay of the 3D Floor (/floor): the finished pieces
// standing in the bays before it and bound for it, as work — the standard
// hours they are worth at it (Admin → Standard Times) against the man-hours a
// day it has (its stage capacity): how many days of work wait for it. The bay
// with the most days waiting is the BOTTLENECK — where the floor is held up.
// A panel has no standard time and no stage capacity, so its pieces are
// counted and not priced. Pure — lib/server/floor3d.ts gives the times.

import { FLOOR_ZONES, type FloorLot, type FloorZone } from "./floor3d";
import { itemHoursFor, type ItemStageHours, type StdData } from "./stdEngine";

/** The work waiting for a bay. */
export interface FloorQueue {
  /** The pieces standing before it and bound for it — an order on hold's left out: a hold moves nothing. */
  pieces: number;
  /** The standard hours they are worth at it — of the ones that have a standard time. */
  hours: number;
  /** The pieces with no standard time (a panel, a component none is typed for): counted, not priced. */
  unpriced: number;
  /** hours ÷ the bay's man-hours a day — null while it has no capacity figure, or nothing priced waits. */
  days: number | null;
}

/** The standard time's figure each transformer stage works a piece for. */
const STAGE_HOURS: Partial<Record<FloorZone, keyof ItemStageHours>> = { Welding: "weld", ShotBlast: "shb", Painting: "paint" };

/** A KVA class's hours a piece, by component — worked out once a class of one set of standard times. */
const classes = new WeakMap<StdData, Map<number, Record<string, ItemStageHours>>>();
function classHours(std: StdData, tier: number): Record<string, ItemStageHours> {
  let of = classes.get(std);
  if (!of) classes.set(std, (of = new Map()));
  let hours = of.get(tier);
  if (!hours) of.set(tier, (hours = itemHoursFor(std, tier)));
  return hours;
}

/** The standard hours ONE piece of a lot is worth at the bay it goes to next: a transformer's component of its
 *  order's KVA class (`tier`) at its next stage — null where no standard time says (a panel, no class, a
 *  component none is typed for, a piece bound for delivery). */
export function lotNextHours(std: StdData, tier: number | null, lot: Pick<FloorLot, "line" | "item" | "next">): number | null {
  const key = lot.next === "Dispatch" ? undefined : STAGE_HOURS[lot.next];
  if (lot.line !== "TR" || tier === null || !key) return null;
  const hours = classHours(std, tier)[lot.item]?.[key];
  return hours !== undefined && hours > 0 ? hours : null;
}

/** The work waiting for each bay: the lots standing before it and bound for it, each priced by the hours one of
 *  its pieces is worth there (`nextHours`) against `capacity` (the bay's man-hours a working day, by its stage's
 *  name). Of the lots given: a line left off the floor leaves its work out. */
export function floorQueues(lots: readonly Pick<FloorLot, "next" | "qty" | "onHold" | "nextHours">[], capacity: Readonly<Record<string, number>>): Record<FloorZone, FloorQueue> {
  const out = Object.fromEntries(FLOOR_ZONES.map((z) => [z, { pieces: 0, hours: 0, unpriced: 0, days: null }])) as Record<FloorZone, FloorQueue>;
  for (const lot of lots) {
    if (lot.onHold || lot.next === "Dispatch") continue;
    const q = out[lot.next];
    q.pieces += lot.qty;
    if (lot.nextHours === null) q.unpriced += lot.qty;
    else q.hours += lot.nextHours * lot.qty;
  }
  for (const zone of FLOOR_ZONES) {
    const perDay = capacity[zone];
    if (perDay > 0 && out[zone].hours > 0) out[zone].days = out[zone].hours / perDay;
  }
  return out;
}

/** From how many days of work waiting a bay is the floor's bottleneck. */
const BOTTLENECK_DAYS = 1;

/** The bottleneck: the bay with the most days of work waiting for it — none while no bay has a day's worth. */
export function floorBottleneck(queues: Readonly<Record<FloorZone, FloorQueue>>): FloorZone | null {
  let worst: FloorZone | null = null;
  for (const zone of FLOOR_ZONES) {
    const days = queues[zone].days;
    if (days !== null && days >= BOTTLENECK_DAYS && (worst === null || days > queues[worst].days!)) worst = zone;
  }
  return worst;
}

/** A queue's days as a card shows them: "3.2 days", "1.0 day", "0.4 days". */
export const queueDaysWords = (days: number) => `${days.toFixed(1)} day${days.toFixed(1) === "1.0" ? "" : "s"}`;
