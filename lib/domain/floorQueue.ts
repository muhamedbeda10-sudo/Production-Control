// The QUEUE in front of each bay of the 3D Floor (/floor): the finished pieces
// standing in the bays before it and bound for it. Pure.

import { FLOOR_ZONES, type FloorLot, type FloorZone } from "./floor3d";

/** The work waiting for a bay. */
export interface FloorQueue {
  /** The pieces standing before it and bound for it — an order on hold's left out: a hold moves nothing. */
  pieces: number;
}

/** The pieces waiting for each bay: the lots standing before it and bound for it. Of the lots given: a line left
 *  off the floor leaves its pieces out. */
export function floorQueues(lots: readonly Pick<FloorLot, "next" | "qty" | "onHold">[]): Record<FloorZone, FloorQueue> {
  const out = Object.fromEntries(FLOOR_ZONES.map((z) => [z, { pieces: 0 }])) as Record<FloorZone, FloorQueue>;
  for (const lot of lots) {
    if (lot.onHold || lot.next === "Dispatch") continue;
    out[lot.next].pieces += lot.qty;
  }
  return out;
}
