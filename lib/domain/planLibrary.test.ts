import { describe, it, expect } from "vitest";
import { libTable, readCell, writeCell } from "./planLibrary";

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
  it("takes a oneOf cell only from its list", () => {
    const line = libTable("lineTargets")!.columns.find((c) => c.oneOf)!;
    expect(readCell(line, line.oneOf![0])).toEqual({ value: line.oneOf![0] });
    expect("error" in readCell(line, "nope")).toBe(true);
  });
});
