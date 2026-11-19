import { describe, expect, it } from "vitest";
import { materialTotals, entryMaterialState, extraCodeError, isMaterialCode, plannedUnits, versusBom, combineMaterialStates, specError, specLinesOf, sharedFigure, orderMaterialCheck, partMaterialRows } from "./moMaterial";

describe("isMaterialCode", () => {
  it("takes sheets and bars by prefix, and codes the Material tab knows", () => {
    expect(isMaterialCode("c-shr-003")).toBe(true);
    expect(isMaterialCode("C-SAB-65X65")).toBe(true);
    expect(isMaterialCode("T-SSS-5MM")).toBe(true);
    expect(isMaterialCode("C-STR-010")).toBe(false);
    expect(isMaterialCode("FB-022-12008")).toBe(false);
    expect(isMaterialCode("X-ODD-1", new Set(["X-ODD-1"]))).toBe(true);
    expect(isMaterialCode("")).toBe(false);
  });
});

describe("plannedUnits", () => {
  it("is the order's quantity less what is outsourced, none when N/A", () => {
    expect(plannedUnits({ planQty: 20, ospTN: 5 }, "TN")).toBe(15);
    expect(plannedUnits({ planQty: 20, excludedItems: "TC" }, "TC")).toBe(0);
    expect(plannedUnits({ planQty: 20, ospTN: 30 }, "TN")).toBe(0);
    expect(plannedUnits({ planQty: 4, kva: "1000" }, "AR")).toBe(0);
    expect(plannedUnits({ planQty: 4, kva: "200" }, "AR")).toBe(4);
  });
});

describe("versusBom", () => {
  it("is the actual against the BOM for the same units", () => {
    expect(versusBom(11, 1, 10)).toBeCloseTo(0.1);
    expect(versusBom(1, 0, 10)).toBeNull();
  });
});

describe("extraCodeError", () => {
  it("takes a material code and refuses junk", () => {
    expect(extraCodeError("c-shr-006")).toBeNull();
    expect(extraCodeError("T-SSS-6MM")).toBeNull();
    expect(extraCodeError("")).toMatch(/Type/);
    expect(extraCodeError("bad code!")).toMatch(/not a material code/);
  });
});

describe("entryMaterialState", () => {
  it("is red with nothing entered, yellow with a BOM code blank, green with every code", () => {
    expect(entryMaterialState(new Set(), ["C-SHR-003"])).toBe("missing");
    expect(entryMaterialState(new Set(["C-SHR-003"]), ["c-shr-003", "C-SAB-1"])).toBe("partial");
    expect(entryMaterialState(new Set(["C-SHR-003", "C-SAB-1", "T-SSS-6MM"]), ["C-SHR-003", "C-SAB-1"])).toBe("ok");
    expect(entryMaterialState(new Set(["C-SGI-1"]), [])).toBe("ok");
  });
});

describe("the Material tab adds the entries up by code", () => {
  const line = (code: string, actual: number, bomPerUnit = 0, name = "") => ({ code, name, bomPerUnit, actual });
  it("sums what was used against the BOM for the same units, and leaves removed entries out", () => {
    const t = materialTotals([
      { units: 2, voided: false, lines: [line("c-shr-003", 9, 4, "Sheet 3 mm"), line("C-SAB-65X65", 1)] },
      { units: 3, voided: false, lines: [line("C-SHR-003", 12, 4)] },
      { units: 5, voided: true, lines: [line("C-SHR-003", 100, 4)] },
    ]);
    expect(t.map((x) => x.code)).toEqual(["C-SAB-65X65", "C-SHR-003"]);
    const shr = t[1];
    expect(shr).toMatchObject({ name: "Sheet 3 mm", entries: 2, actual: 21, bom: 20, actualVsBom: 21, offBom: 0 });
    expect(shr.variance).toBeCloseTo(0.05);
    // a material added off the BOM has no variance
    expect(t[0]).toMatchObject({ entries: 1, actual: 1, bom: 0, offBom: 1, variance: null });
  });
  it("compares only the lines that had a BOM figure", () => {
    const [x] = materialTotals([
      { units: 1, voided: false, lines: [line("C-SHR-003", 5, 4)] },
      { units: 1, voided: false, lines: [line("C-SHR-003", 7)] },
    ]);
    expect(x).toMatchObject({ actual: 12, bom: 4, actualVsBom: 5, offBom: 1 });
    expect(x.variance).toBeCloseTo(0.25);
  });
});

describe("combineMaterialStates", () => {
  it("is green only when every part is, red only when none has anything, yellow between", () => {
    expect(combineMaterialStates(["ok", "ok"])).toBe("ok");
    expect(combineMaterialStates(["missing", "missing"])).toBe("missing");
    expect(combineMaterialStates(["ok", "missing"])).toBe("partial");
    expect(combineMaterialStates(["partial"])).toBe("partial");
    expect(combineMaterialStates([])).toBeNull();
  });
});

describe("specError", () => {
  it("takes figures 0 or more, or null to clear, each code once", () => {
    expect(specError([{ code: "C-SHR-003", value: 0.4 }, { code: "C-SHR-005", value: null }, { code: "C-SAB-1", value: 0 }])).toBeNull();
    expect(specError([])).toMatch(/at least one/);
    expect(specError([{ code: "A", value: -1 }])).toMatch(/0 or more/);
    expect(specError([{ code: "A", value: Number.NaN }])).toMatch(/0 or more/);
    expect(specError([{ code: "a", value: 1 }, { code: "A ", value: 2 }])).toMatch(/twice/);
    expect(specError([{ code: " ", value: 1 }])).toMatch(/no code/);
  });
});

describe("sharedFigure", () => {
  it("is the figure every order has, else mixed", () => {
    expect(sharedFigure([0.4, 0.4])).toEqual({ value: 0.4, mixed: false });
    expect(sharedFigure([null, null])).toEqual({ value: null, mixed: false });
    expect(sharedFigure([0.4, 0.5])).toEqual({ value: null, mixed: true });
    expect(sharedFigure([0.4, null])).toEqual({ value: null, mixed: true });
  });
});

describe("specLinesOf", () => {
  it("lists the BOM's codes, then the ones set off it, then the ones added — each with every order's figure", () => {
    const lines = specLinesOf({
      bomLines: [{ code: "C-SHR-003", name: "HR 3", uom: "PC", perUnit: 0.35 }],
      orders: [
        { spec: [{ code: "C-SHR-003", name: "HR 3", perUnit: 0.4 }, { code: "C-SUB-1", name: "Sub", perUnit: 0.1 }] },
        { spec: [{ code: "C-SHR-003", name: "HR 3", perUnit: 0.4 }] },
      ],
    }, [{ code: "C-NEW-1", name: "" }]);
    expect(lines.map((l) => [l.code, l.onBom, l.value, l.mixed, l.set])).toEqual([
      ["C-SHR-003", true, 0.4, false, true],
      ["C-SUB-1", false, null, true, true],
      ["C-NEW-1", false, null, false, false],
    ]);
    expect(lines[1].values).toEqual([0.1, null]);
  });
});

describe("orderMaterialCheck", () => {
  const bom = [{ code: "T-SSS-5MM", name: "Stainless 5 mm", perUnit: 0.5 }, { code: "T-MS-3MM", name: "Mild steel 3 mm", perUnit: 0.25 }];
  it("is red with nothing set, every BOM code missing at the BOM's figure", () => {
    expect(orderMaterialCheck(bom, [])).toEqual({ state: "missing", missing: [{ code: "T-SSS-5MM", name: "Stainless 5 mm", bomPerUnit: 0.5 }, { code: "T-MS-3MM", name: "Mild steel 3 mm", bomPerUnit: 0.25 }], set: [] });
  });
  it("is yellow with a BOM code blank, and sets each figure beside the BOM's", () => {
    const r = orderMaterialCheck(bom, [{ code: "t-sss-5mm", perUnit: 0.6 }, { code: "T-SUB-1", perUnit: 1 }]);
    expect(r.state).toBe("partial");
    expect(r.missing.map((m) => m.code)).toEqual(["T-MS-3MM"]);
    expect(r.set[0]).toMatchObject({ code: "T-SSS-5MM", onBom: true, bomPerUnit: 0.5 });
    expect(r.set[0].vsBom).toBeCloseTo(0.2);
    expect(r.set[1]).toEqual({ code: "T-SUB-1", perUnit: 1, bomPerUnit: null, onBom: false, vsBom: null });
  });
  it("is green once every BOM code has a figure, 0 included", () => {
    expect(orderMaterialCheck(bom, [{ code: "T-SSS-5MM", perUnit: 0.5 }, { code: "T-MS-3MM", perUnit: 0 }]).state).toBe("ok");
  });
});

describe("partMaterialRows", () => {
  const part = (over: Partial<Parameters<typeof partMaterialRows>[0]> = {}) => ({
    item: "TN", product: "Tank",
    bom: { lines: [{ code: "C-SHR-005", name: "Sheet 5", perUnit: 2 }, { code: "C-SHR-008", name: "Sheet 8", perUnit: 0.5 }] },
    orders: [], ...over,
  });
  it("lists the BOM's codes in its order with nothing set or closed", () => {
    expect(partMaterialRows(part()).map((r) => [r.code, r.bomPerUnit, r.perUnit, r.closedUnits, r.variance])).toEqual([["C-SHR-005", 2, null, 0, null], ["C-SHR-008", 0.5, null, 0, null]]);
  });
  it("shows the figure the orders share, mixed when they differ, and adds up the closings against the BOM", () => {
    const spec = (perUnit: number) => [{ code: "c-shr-005", name: "", perUnit, bomPerUnit: 2 }];
    const rows = partMaterialRows(part({
      orders: [
        { spec: spec(2.2), closings: [{ units: 4, voided: false, lines: [{ code: "C-SHR-005", name: "", actual: 8.8, bomPerUnit: 2 }] }, { units: 9, voided: true, lines: [{ code: "C-SHR-005", name: "", actual: 99, bomPerUnit: 2 }] }] },
        { spec: [...spec(2.4), { code: "C-SAB-1", name: "Angle", perUnit: 1, bomPerUnit: 0 }], closings: [] },
      ],
    }));
    expect(rows.map((r) => r.code)).toEqual(["C-SHR-005", "C-SHR-008", "C-SAB-1"]);
    expect(rows[0]).toMatchObject({ perUnit: null, mixed: true, closedUnits: 4, used: 8.8, name: "Sheet 5" });
    expect(rows[0].variance).toBeCloseTo(0.1);
    expect(rows[2]).toMatchObject({ bomPerUnit: null, perUnit: null, mixed: true, variance: null });
  });
  it("gives no row for a part with no BOM, nothing set and nothing closed", () => {
    expect(partMaterialRows(part({ bom: null }))).toEqual([]);
  });
});
