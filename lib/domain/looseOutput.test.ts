import { describe, expect, it } from "vitest";
import { loosePlanWords, planLooseRows, type LooseMember, type LooseRow } from "./looseOutput";

const state = (over: Partial<LooseMember["state"]> = {}): LooseMember["state"] => ({
  required: 10, cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0, osp: 0, eligible: true, paintExempt: false, ...over,
});
const row = (id: number, dept: string, qty: number, over: Partial<LooseRow> = {}): LooseRow => ({ id, dept, item: "TN", qty, closeoutWorked: false, ...over });

describe("planLooseRows — a BOM's loose output onto its MOs in the fill order", () => {
  it("fills the first MO before the next, and splits a row that needs both", () => {
    const members = new Map([["TN", [{ mo: "A", state: state() }, { mo: "B", state: state() }]]]);
    expect(planLooseRows([row(1, "Cut", 4), row(2, "Cut", 10)], members)).toEqual([
      { id: 1, kind: "whole", mo: "A", qty: 4 },
      { id: 2, kind: "split", parts: [{ mo: "A", qty: 6 }, { mo: "B", qty: 4 }], left: 0 },
    ]);
  });

  it("spreads the cut before the welding, so the welding finds the room the cut made", () => {
    const members = new Map([["TN", [{ mo: "A", state: state() }]]]);
    expect(planLooseRows([row(1, "Welding", 3), row(2, "Cut", 5)], members)).toEqual([
      { id: 2, kind: "whole", mo: "A", qty: 5 },
      { id: 1, kind: "whole", mo: "A", qty: 3 },
    ]);
  });

  it("leaves on the BOM what no MO has room for", () => {
    const members = new Map([["TN", [{ mo: "A", state: state({ cut: 8 }) }]]]);
    expect(planLooseRows([row(1, "Cut", 5)], members)).toEqual([{ id: 1, kind: "split", parts: [{ mo: "A", qty: 2 }], left: 3 }]);
    expect(planLooseRows([row(1, "Cut", 5)], new Map([["TN", [{ mo: "A", state: state({ cut: 10 }) }]]]))).toEqual([
      { id: 1, kind: "skip", reason: "no open order has room for it at this stage" },
    ]);
  });

  it("moves a row whose Close-out row is worked only whole onto one MO", () => {
    const members = new Map([["TN", [{ mo: "A", state: state({ shp: 10, paint: 8 }) }, { mo: "B", state: state({ shp: 10 }) }]]]);
    expect(planLooseRows([row(1, "Painting", 5, { closeoutWorked: true })], members)[0]).toMatchObject({ kind: "skip" });
    expect(planLooseRows([row(1, "Painting", 2, { closeoutWorked: true })], members)).toEqual([{ id: 1, kind: "whole", mo: "A", qty: 2 }]);
  });

  it("never moves a row of a component no open order needs", () => {
    const members = new Map([["TN", [{ mo: "A", state: state() }]]]);
    expect(planLooseRows([row(2, "Cut", 1, { item: "CB" })], members).map((p) => p.kind)).toEqual(["skip"]);
  });

  it("leaves the caller's states as they were", () => {
    const list = [{ mo: "A", state: state() }];
    planLooseRows([row(1, "Cut", 4)], new Map([["TN", list]]));
    expect(list[0].state.cut).toBe(0);
  });
});

describe("loosePlanWords", () => {
  it("says what was moved, what found no room and what was left", () => {
    expect(loosePlanWords([
      { id: 1, kind: "whole", mo: "A", qty: 4 },
      { id: 2, kind: "split", parts: [{ mo: "A", qty: 2 }], left: 3 },
      { id: 3, kind: "skip", reason: "x" },
    ])).toBe("2 rows put on their MOs in the fill order; 3 pieces found no room and stay on the BOM; 1 left as it was");
    expect(loosePlanWords([])).toBe("Nothing to spread.");
  });
});
