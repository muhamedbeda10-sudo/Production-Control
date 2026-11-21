import { describe, expect, it } from "vitest";
import { historyValue, materialChanges, materialFigures, materialSnapshot } from "./materialHistory";

const row = (over: Record<string, unknown> = {}) => ({
  id: 7, line: "TR", month: "", bom: "B1", mo: "PF01/MO/100", partCode: "FB-022", partName: "TANK", materialCode: "T-SSS-5MM",
  material: "Steel", thicknessMm: 3, sheetSize: "1220*2440", units: 4, sheetsPerUnit: 0.5, actualPerUnit: 0.2207, actualPerUnitManual: false,
  sheetsUsed: 1, producedQty: null, sortOrder: 2, soi: "SOI-1", mtr: "", weightKg: null, utilization: 0.85, note: null,
  recordedBy: "Sara", createdAt: new Date(), updatedAt: new Date(), ...over,
});

describe("what changed between two snapshots", () => {

  it("is empty when only the row's place in the sheet moved", () => {
    expect(materialChanges(materialSnapshot(row()), materialSnapshot(row({ sortOrder: 99, recordedBy: "Omar" })))).toEqual([]);
  });

});

describe("a line's name and figures in the history", () => {

  it("lists an added or removed line's figures without its identity or blanks", () => {
    const f = materialFigures(materialSnapshot(row()));
    expect(f.map((x) => x.label)).toEqual(["SOI", "Part name", "Material code", "Units", "BOM / unit", "Actual / unit", "Actual for job", "Utilization"]);
  });

  it("shows a blank as a dash and never rounds a figure past four decimals", () => {
    expect(historyValue(null)).toBe("—");
    expect(historyValue(1.86481)).toBe("1.8648");
    expect(historyValue(1200)).toBe("1,200");
  });
});
