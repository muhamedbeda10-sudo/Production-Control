import { describe, expect, it } from "vitest";
import type { BoardCell } from "./orderBoard";
import { planStandsAt, planStations, standsAt, stationNeeds } from "./planStations";

const cell = (need: number, stages: [string, number][], outside = 0): BoardCell => ({ need, outside, done: stages.at(-1)![1], segments: stages.map(([stage, done]) => ({ stage, done })), holds: null });
const order = (required: number, left: number, cells: Record<string, BoardCell>, more: Partial<Parameters<typeof planStations>[0][number]> = {}) => ({ mo: "M1", bom: "B1", kva: "500", required, left, held: "Cut" as const, cells, ...more });

describe("R036: where a plan's units stand", () => {
  it("a unit stands at the station of the component that is least far", () => {
    // tank: 10 cut, 6 welded, 4 painted; cover: 7 cut, 7 welded, 5 painted
    const r = order(10, 6, { TN: cell(10, [["Cut", 10], ["Welding", 6], ["Painting", 4]]), TC: cell(10, [["Cut", 7], ["Welding", 7], ["Painting", 5]]) });
    expect(standsAt(r)).toEqual({ Cut: 3, Welding: 1, Painting: 2 }); // and 4 made
  });
  it("a component with no such station waits at none there, one bought outside is ready", () => {
    const r = order(4, 4, { BODY: cell(4, [["Punching", 4], ["Bending", 2], ["Painting", 0]]), LID: cell(4, [["Punching", 4], ["Painting", 4]]), BOX: cell(0, [["Punching", 0]], 4) });
    expect(standsAt(r)).toEqual({ Bending: 2, Painting: 2 });
  });
  it("three hinge covers are one box's", () => {
    expect(standsAt(order(10, 10, { HNG: cell(30, [["Punching", 16], ["Painting", 0]]) }))).toEqual({ Cut: 5, Painting: 5 });
  });
  it("the order's own count of what is made is the last word, and a closed order is whole", () => {
    const cells = { CF: cell(5, [["Cut", 5], ["Welding", 5], ["ShotBlast", 2]]) };
    expect(standsAt(order(5, 0, cells))).toEqual({});
    expect(standsAt(order(5, 3, cells, { held: "closed" }))).toEqual({});
    expect(standsAt(order(5, 4, cells))).toEqual({ ShotBlast: 4 });
  });
  it("an order with no component is still to cut", () => {
    expect(standsAt(order(3, 3, {}))).toEqual({ Cut: 3 });
  });
  it("adds up to what is left of the plan, the orders with the most units first", () => {
    const at = planStations([order(3, 3, {}), order(8, 8, {}, { mo: "M2" }), order(5, 2, { TN: cell(5, [["Cut", 5], ["Painting", 3]]) }, { mo: "M3" })]);
    expect(at.map((x) => [x.station, x.units, x.orders.map((o) => o.mo)])).toEqual([["Cut", 11, ["M2", "M1"]], ["Painting", 2, ["M3"]]]);
    expect(planStandsAt(3, at)).toBe("3 made, 2 painting, 11 still to cut");
  });
});

describe("R037: what the plan needs of a station a day", () => {
  const plan = [{ station: "Cut" as const, units: 12 }, { station: "Painting" as const, units: 8 }];
  it("is what stands at it or before it over the working days left", () => {
    expect([stationNeeds(plan, "Cut", 4), stationNeeds(plan, "Welding", 4), stationNeeds(plan, "Painting", 4)]).toEqual([3, 3, 5]);
    expect([stationNeeds(plan, "Cut", 5), stationNeeds(plan, "Painting", 3)]).toEqual([3, 7]); // 2.4 and 6.7: whole units, never short
    expect(stationNeeds(plan, "Cut", 0)).toBeNull();
  });
});
