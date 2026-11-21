import { describe, expect, it } from "vitest";
import type { FloorLot } from "./floor3d";
import { floorQueues } from "./floorQueue";

const lot = (zone: FloorLot["zone"], next: FloorLot["next"], qty: number, over: Partial<FloorLot> = {}): FloorLot =>
  ({ zone, next, qty, line: "TR", mo: "MO-1", bom: "B-1", soi: null, spec: null, part: "Tank", item: "TN", product: "Tank", shape: "TN", ral: null, urgent: false, onHold: false, sinceISO: null, ageDays: null, late: 0, ...over });

describe("floorQueues", () => {
  const lots = [
    lot("Cut", "Welding", 10), lot("Cut", "Welding", 5, { mo: "MO-2" }), lot("Cut", "Welding", 99, { mo: "MO-3", onHold: true }),
    lot("Welding", "ShotBlast", 4), lot("ShotBlast", "Painting", 3), lot("Painting", "Dispatch", 8),
    lot("Cut", "Bending", 20, { line: "LV", item: "PNL" }), lot("Bending", "Painting", 6, { line: "LV", item: "PNL" }),
  ];
  const queues = floorQueues(lots);

  it("counts the pieces standing before a bay and bound for it, an order on hold left out", () => {
    expect(queues.Welding).toEqual({ pieces: 15 });
    expect(queues.ShotBlast).toEqual({ pieces: 4 });
    // nothing is finished before fabrication, and what is painted waits for delivery, not for a bay
    expect(queues.Cut).toEqual({ pieces: 0 });
  });
  it("counts both lines' pieces", () => {
    expect(queues.Bending).toEqual({ pieces: 20 });
    expect(queues.Painting).toEqual({ pieces: 9 });
  });
});
