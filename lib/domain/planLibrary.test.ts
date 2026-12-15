import { describe, it, expect } from "vitest";
import { libTable, readCell, writeCell, unknownModels, numberParts } from "./planLibrary";

describe("the BoM tables (ADR 0043)", () => {
  it("names the parts and gaps of models the library does not list (\"ALL\" names every model)", () => {
    const parts = [{ modelId: "A1" }, { modelId: "Z9" }, { modelId: "ALL" }, { modelId: "Z9" }];
    expect(unknownModels(["A1", "B2"], parts)).toEqual(["Z9"]);
    expect(unknownModels(["A1"], [{ modelId: "A1" }])).toEqual([]);
  });
});

describe("a cell", () => {
  const f = { header: "kva", field: "kva", kind: "float" as const, min: 0 };
  const n = { header: "thk_mm", field: "thkMm", kind: "num" as const, required: true, min: 0.1 };
  it("writes a float column's whole number as pandas does, a hand-written number as short as it reads", () => {
    expect(writeCell(f, 1500)).toBe("1500.0");
    expect(writeCell(f, 1.414)).toBe("1.414");
    expect(writeCell(n, 2)).toBe("2");
    expect(writeCell(n, null)).toBe("");
  });
  it("refuses what is not of its kind, a blank required cell and a value below its floor", () => {
    expect(readCell(f, "abc")).toEqual({ error: 'kva: "abc" is not a number' });
    expect(readCell(n, "")).toEqual({ error: "thk_mm is empty" });
    expect(readCell(n, "0")).toEqual({ error: "thk_mm: 0 is below 0.1" });
    expect(readCell({ header: "q", field: "q", kind: "int" }, "2.5")).toEqual({ error: 'q: "2.5" is not a whole number' });
  });
  it("takes a cut part's plan group only from its list (ADR 0053)", () => {
    const group = libTable("parts")!.columns.find((c) => c.header === "plan_group")!;
    expect(readCell(group, "TN")).toEqual({ value: "TN" });
    expect(readCell(group, "tn")).toEqual({ error: 'plan_group: "tn" is not one of TN, TC, CF, CB' });
  });
  it("numbers a BoM's new cut parts after its group's highest number, keeping an id a part names (ADR 0075)", () => {
    const parts = [{ partId: "", planGroup: "TN" }, { partId: "B-TN-007", planGroup: "TN" }, { partId: "", planGroup: "TN" }, { partId: "", planGroup: "CB" }];
    expect(numberParts("B", parts, ["B-TN-002", "B-CF-010", "OTHER-TN-050"])).toEqual(["B-TN-008", "B-TN-007", "B-TN-009", "B-CB-001"]);
    expect(numberParts("B", [{ partId: "", planGroup: "TC" }], [])).toEqual(["B-TC-001"]);
  });
});
