import { describe, expect, it } from "vitest";
import { rowMaterialTotals } from "@/lib/domain/moMaterial";

const items = [
  {
    item: "Tank",
    bom: { lines: [
      { code: "ST-2", name: "Steel 2mm", uom: "kg", perUnit: 10 },
      { code: "WLD", name: "Wire", uom: "kg", perUnit: 0.5 },
    ] },
    orders: [
      { mo: "PF01/MO/1", spec: [{ code: "ST-2", name: "Steel 2mm", perUnit: 12.5 }, { code: "EXTRA", name: "Bolt", perUnit: 4 }] },
      { mo: "PF01/MO/2", spec: [{ code: "ST-2", name: "Steel 2mm", perUnit: 11 }, { code: "WLD", name: "Wire", perUnit: 0 }] },
    ],
  },
];

describe("rowMaterialTotals", () => {
  it("multiplies the order's actual per unit by the row's units; no actual reads as not set, never the BOM's", () => {
    const { lines, missing } = rowMaterialTotals([{ mo: "pf01/mo/1", item: "Tank", qty: 3 }], items);
    expect(missing).toEqual([]);
    expect(lines).toEqual([
      { code: "ST-2", name: "Steel 2mm", uom: "kg", qty: 37.5, bomQty: 30, unset: 0 },
      { code: "WLD", name: "Wire", uom: "kg", qty: null, bomQty: 1.5, unset: 1 },
      { code: "EXTRA", name: "Bolt", uom: "", qty: 12, bomQty: 0, unset: 0 },
    ]);
  });

  it("an actual set to 0 is 0, not unset", () => {
    const { lines } = rowMaterialTotals([{ mo: "PF01/MO/2", item: "Tank", qty: 4 }], items);
    expect(lines.find((l) => l.code === "WLD")).toMatchObject({ qty: 0, unset: 0 });
  });

  it("adds up several rows, each with its own order's figures; a 0 stays 0", () => {
    const { lines } = rowMaterialTotals([
      { mo: "PF01/MO/1", item: "Tank", qty: 2 },
      { mo: "PF01/MO/2", item: "Tank", qty: 1 },
    ], items);
    const by = Object.fromEntries(lines.map((l) => [l.code, l]));
    expect(by["ST-2"].qty).toBe(36);
    // set to 0 on MO/2, not set on MO/1: the total cannot be told — not set on 1 of 2
    expect(by["WLD"]).toMatchObject({ qty: null, unset: 1 });
    expect(by["EXTRA"].qty).toBe(8);
  });

  it("reports an order or part it cannot find rather than guessing", () => {
    expect(rowMaterialTotals([{ mo: "PF01/MO/9", item: "Tank", qty: 1 }, { mo: "PF01/MO/1", item: "Fins", qty: 1 }], items))
      .toEqual({ lines: [], missing: ["PF01/MO/9", "PF01/MO/1"] });
  });
});
