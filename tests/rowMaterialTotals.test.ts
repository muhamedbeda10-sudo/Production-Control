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
  it("multiplies the order's figure per unit by the row's units, the BOM's where none is set", () => {
    const { lines, missing } = rowMaterialTotals([{ mo: "pf01/mo/1", item: "Tank", qty: 3 }], items);
    expect(missing).toEqual([]);
    expect(lines).toEqual([
      { code: "ST-2", name: "Steel 2mm", uom: "kg", qty: 37.5, fromBom: false },
      { code: "WLD", name: "Wire", uom: "kg", qty: 1.5, fromBom: true },
      { code: "EXTRA", name: "Bolt", uom: "", qty: 12, fromBom: false },
    ]);
  });

  it("adds up several rows, each with its own order's figures; a 0 stays 0", () => {
    const { lines } = rowMaterialTotals([
      { mo: "PF01/MO/1", item: "Tank", qty: 2 },
      { mo: "PF01/MO/2", item: "Tank", qty: 1 },
    ], items);
    const by = Object.fromEntries(lines.map((l) => [l.code, l]));
    expect(by["ST-2"].qty).toBe(36);
    expect(by["WLD"]).toMatchObject({ qty: 1, fromBom: true });
    expect(by["EXTRA"].qty).toBe(8);
  });

  it("reports an order or part it cannot find rather than guessing", () => {
    expect(rowMaterialTotals([{ mo: "PF01/MO/9", item: "Tank", qty: 1 }, { mo: "PF01/MO/1", item: "Fins", qty: 1 }], items))
      .toEqual({ lines: [], missing: ["PF01/MO/9", "PF01/MO/1"] });
  });
});
