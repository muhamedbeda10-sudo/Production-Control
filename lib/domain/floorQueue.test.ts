import { describe, expect, it } from "vitest";
import type { FloorLot } from "./floor3d";
import { floorBottleneck, floorQueues, lotNextHours, queueDaysWords } from "./floorQueue";
import type { StdData } from "./stdEngine";

const lot = (zone: FloorLot["zone"], next: FloorLot["next"], qty: number, over: Partial<FloorLot> = {}): FloorLot =>
  ({ zone, next, qty, line: "TR", mo: "MO-1", bom: "B-1", soi: null, spec: null, part: "Tank", item: "TN", product: "Tank", shape: "TN", ral: null, urgent: false, onHold: false, sinceISO: null, ageDays: null, late: 0, nextHours: 2, ...over });

describe("lotNextHours", () => {
  // a class with typed centre hours for the tank
  const std: StdData = { tiers: { 500: { cut: 4, weld: 6, shb: 1, paint: 2 } }, fgMap: {}, centre: { 500: { TN: { Cutting: 2, Bending: 0, Fins: 0, Welding: 5, ShotBlast: 0.5, Painting: 1.5 } } } };
  it("is the piece's standard hours at the stage it goes to next", () => {
    expect(lotNextHours(std, 500, { line: "TR", item: "TN", next: "Welding" })).toBe(5);
    expect(lotNextHours(std, 500, { line: "TR", item: "TN", next: "ShotBlast" })).toBe(0.5);
    expect(lotNextHours(std, 500, { line: "TR", item: "TN", next: "Painting" })).toBe(1.5);
  });
  it("is not known for a panel, an order with no class, or a piece bound for delivery", () => {
    expect(lotNextHours(std, 500, { line: "LV", item: "PNL", next: "Painting" })).toBeNull();
    expect(lotNextHours(std, null, { line: "TR", item: "TN", next: "Welding" })).toBeNull();
    expect(lotNextHours(std, 500, { line: "TR", item: "TN", next: "Dispatch" })).toBeNull();
    expect(lotNextHours(std, 500, { line: "TR", item: "TN", next: "Bending" })).toBeNull();
  });
});

describe("floorQueues", () => {
  const lots = [
    lot("Cut", "Welding", 10), lot("Cut", "Welding", 5, { mo: "MO-2" }), lot("Cut", "Welding", 99, { mo: "MO-3", onHold: true }),
    lot("Welding", "ShotBlast", 4), lot("ShotBlast", "Painting", 3), lot("Painting", "Dispatch", 8),
    lot("Cut", "Bending", 20, { line: "LV", item: "PNL", nextHours: null }), lot("Bending", "Painting", 6, { line: "LV", item: "PNL", nextHours: null }),
  ];
  const queues = floorQueues(lots, { Welding: 12, ShotBlast: 16, Cut: 40 });

  it("counts the pieces standing before a bay and bound for it, as hours and days of its work", () => {
    expect(queues.Welding).toEqual({ pieces: 15, hours: 30, unpriced: 0, days: 2.5 });
    expect(queues.ShotBlast).toEqual({ pieces: 4, hours: 8, unpriced: 0, days: 0.5 });
    // nothing is finished before fabrication, and what is painted waits for delivery, not for a bay
    expect(queues.Cut).toEqual({ pieces: 0, hours: 0, unpriced: 0, days: null });
  });
  it("counts a panel without pricing it, and gives no days to a bay with no capacity figure", () => {
    expect(queues.Bending).toEqual({ pieces: 20, hours: 0, unpriced: 20, days: null });
    expect(queues.Painting).toEqual({ pieces: 9, hours: 6, unpriced: 6, days: null });
  });
  it("names the bay with the most days waiting the bottleneck — none under a day's worth", () => {
    expect(floorBottleneck(queues)).toBe("Welding");
    expect(floorBottleneck(floorQueues(lots, { Welding: 120, ShotBlast: 16 }))).toBeNull();
    expect(floorBottleneck(floorQueues(lots, { Welding: 12, ShotBlast: 2 }))).toBe("ShotBlast");
    expect(floorBottleneck(floorQueues([], { Welding: 12 }))).toBeNull();
    // a line left off the floor leaves its work out: the panels alone hold nothing up
    expect(floorBottleneck(floorQueues(lots.filter((l) => l.line === "LV"), { Welding: 12, ShotBlast: 16 }))).toBeNull();
  });
  it("says a queue's days in words", () => {
    expect([2.5, 1, 0.44].map(queueDaysWords)).toEqual(["2.5 days", "1.0 day", "0.4 days"]);
  });
});
