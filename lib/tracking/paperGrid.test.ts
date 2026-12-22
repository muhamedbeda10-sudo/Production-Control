import { describe, expect, it } from "vitest";
import type { ExpectedPaper, PaperSlot } from "./engine";
import { deptLabel, paperKey, paperOfKey } from "@/lib/domain/paperCells";
import { paperGridOf, rowDept } from "./paperGrid";

const slot = (state: PaperSlot["state"], rows = 0) => ({ state, rows }) as PaperSlot;
const paper = (line: string, dept: string, day: PaperSlot, night: PaperSlot, listed = true) => ({ line, dept, day, night, listed }) as unknown as ExpectedPaper;

describe("the papers of a day by department and shift (#1257)", () => {
  it("adds a department's papers of two lines into one row, and counts what is in", () => {
    const [tr, lv] = paperGridOf([
      paper("TX", "Laser Cutting TX", slot("received", 4), slot("missing")),
      paper("USS", "Bending LV/MB", slot("received", 2), slot("zero")), paper("MB", "Bending LV/MB", slot("missing"), slot("zero")),
      paper("MB", "Robot Press Machine", slot("notExpected"), slot("notExpected")), paper("MB", "Old", slot("received"), slot("received"), false),
    ]);
    expect([tr.title, tr.got, tr.due]).toEqual(["Transformers", 1, 2]);
    expect(lv.rows).toHaveLength(1);
    expect(lv.rows[0]).toMatchObject({ label: "Bending", day: { due: 2, got: 1, rows: 2, word: "" }, night: { due: 2, got: 2, word: "No production" } });
  });
  it("names a department without its line, and keeps a cell in the address", () => {
    expect(["Laser Cutting TX", "Welding USS/LV", "Transformer Painting", "USS/MB Painting", "Robot Press Machine", "Fin Folding"].map(deptLabel)).toEqual(["Laser cutting", "Welding", "Painting", "Painting", "Robot press", "Fin folding"]);
    expect(paperOfKey(paperKey("Bending LV/MB", "Night"))).toEqual({ dept: "Bending LV/MB", shift: "Night" });
    expect(paperOfKey("x")).toBeNull();
  });
  it("puts a row under the department that hands its paper in", () => {
    expect(rowDept({ stage: "Welding", machine: "", part: "Tank", line: "TR" })).toBe("Welding TX");
    expect(rowDept({ stage: "Bending", machine: "", part: "BODY", line: "MB" })).toBe("Bending LV/MB");
  });
});
