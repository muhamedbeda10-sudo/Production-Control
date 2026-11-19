import { describe, expect, it } from "vitest";
import { historyValue, materialChanges, materialFigures, materialLineLabel, materialSnapshot } from "./materialHistory";

const row = (over: Record<string, unknown> = {}) => ({
  id: 7, line: "TR", month: "", bom: "B1", mo: "PF01/MO/100", partCode: "FB-022", partName: "TANK", materialCode: "T-SSS-5MM",
  material: "Steel", thicknessMm: 3, sheetSize: "1220*2440", units: 4, sheetsPerUnit: 0.5, actualPerUnit: 0.2207, actualPerUnitManual: false,
  sheetsUsed: 1, producedQty: null, sortOrder: 2, soi: "SOI-1", mtr: "", weightKg: null, utilization: 0.85, note: null,
  recordedBy: "Sara", createdAt: new Date(), updatedAt: new Date(), ...over,
});

describe("a material line's snapshot", () => {
  it("keeps the sheet's figures and identity, not its place in the sheet or the stamps", () => {
    const s = materialSnapshot(row());
    expect(s).toMatchObject({ mo: "PF01/MO/100", units: 4, actualPerUnit: 0.2207, producedQty: null, note: null });
    expect(s).not.toHaveProperty("sortOrder");
    expect(s).not.toHaveProperty("recordedBy");
  });

  it("reads back typed from whatever JSON holds", () => {
    expect(materialSnapshot({ units: "4", note: "", actualPerUnit: null })).toMatchObject({ units: 0, note: null, actualPerUnit: null, bom: "" });
  });
});

describe("what changed between two snapshots", () => {
  it("names each changed field with its value before and after, to the sheet's four decimals", () => {
    const c = materialChanges(materialSnapshot(row()), materialSnapshot(row({ actualPerUnit: 0.25, units: 6, note: "re-nested" })));
    expect(c).toEqual([
      { field: "units", label: "Units", from: "4", to: "6" },
      { field: "actualPerUnit", label: "Actual / unit", from: "0.2207", to: "0.25" },
      { field: "note", label: "Notes", from: "—", to: "re-nested" },
    ]);
  });

  it("is empty when only the row's place in the sheet moved", () => {
    expect(materialChanges(materialSnapshot(row()), materialSnapshot(row({ sortOrder: 99, recordedBy: "Omar" })))).toEqual([]);
  });

});

describe("a line's name and figures in the history", () => {
  it("names the line by what a person searches it by, blanks left out", () => {
    expect(materialLineLabel(materialSnapshot(row()))).toBe("PF01/MO/100 · B1 · FB-022 · Steel · 3 mm · 1220*2440");
    expect(materialLineLabel(materialSnapshot(row({ mo: "", partCode: "" })))).toBe("B1 · Steel · 3 mm · 1220*2440");
  });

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
