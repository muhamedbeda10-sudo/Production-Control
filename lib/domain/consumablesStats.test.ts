import { describe, expect, it } from "vitest";
import { consumablesStats, type StatsRow } from "./consumablesStats";

const row = (over: Partial<StatsRow>): StatsRow => ({ item: "Gloves", qty: 1, department: "WeldingTX", ...over });

describe("consumables by item", () => {
  it("counts one item however it was typed, named the way it was typed most", () => {
    const items = consumablesStats([
      row({ item: "Welding wire", qty: 2 }),
      row({ item: "welding  wire", qty: 1.5, department: "Maintenance" }),
      row({ item: "Welding wire", qty: 0.5 }),
      row({ item: "Gloves", qty: 3 }),
    ]);
    expect(items[0]).toEqual({ item: "Welding wire", issues: 3, qty: 4, workers: 2 });
    expect(items[1]).toEqual({ item: "Gloves", issues: 1, qty: 3, workers: 1 });
  });

});
