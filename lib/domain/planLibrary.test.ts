import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LASER_MATERIALS, PLANNER_FILES, groupOf, libTable, PLAN_GROUPS, fromCsv, toCsv, readCell, writeCell, unknownModels, parseCsv, numberParts } from "./planLibrary";

// ADR 0043 (#418): the library moves into the app's database, and the planner reads it back as its files. The files
// written back must be the files that came in, byte for byte, or a plan built on them could differ.
const file = (rel: string) => readFileSync(join(process.cwd(), "planner", rel), "utf8");

describe("ADR 0043: the planning library's files, in and out", () => {
  for (const spec of PLANNER_FILES) {
    it(`${spec.file}: every row reads, and is written back as it was`, () => {
      const text = file(spec.file);
      const { rows, issues } = fromCsv(spec, text);
      expect(issues).toEqual([]);
      expect(rows.length).toBe(parseCsv(text).length - 1);
      expect(toCsv(spec, rows)).toBe(text);
    });
  }

  it("names the parts and gaps of models the library does not list (the file's own gaps, kept as they are)", () => {
    const models = fromCsv(PLANNER_FILES[0], file(PLANNER_FILES[0].file)).rows.map((r) => String(r.modelId));
    const parts = fromCsv(PLANNER_FILES[1], file(PLANNER_FILES[1].file)).rows;
    const gaps = fromCsv(PLANNER_FILES[2], file(PLANNER_FILES[2].file)).rows;
    expect(unknownModels(models, parts)).toEqual(["14007E14M13"]);
    expect(unknownModels(models, gaps)).toEqual([]);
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
  it("takes a cut part's plan group only from the planner's list (ADR 0053: any other text would drop the part from the plan)", () => {
    const group = PLANNER_FILES.find((s) => s.id === "parts")!.columns.find((c) => c.header === "plan_group")!;
    expect(readCell(group, "TN")).toEqual({ value: "TN" });
    expect(readCell(group, "tn")).toEqual({ error: 'plan_group: "tn" is not one of TN, TC, CF, CB' });
    const planner = readFileSync("planner/97_App/engine/plan_build/plan/parts_source.py", "utf8").match(/^PLAN_GROUPS = \(([^)]*)\)/m)![1];
    expect(planner.match(/[A-Z]+/g)).toEqual([...PLAN_GROUPS]);
  });
  it("takes a 3D shape's cells only in their form (#758), in the planner tables with no planner file", () => {
    const spec = libTable("shapes")!, col = (h: string) => spec.columns.find((c) => c.header.startsWith(h))!;
    expect(groupOf(spec)).toBe("planner");
    expect(PLANNER_FILES.some((s) => s.id === "shapes")).toBe(false);
    expect(readCell(col("at"), "-595 22 -106.5")).toEqual({ value: "-595 22 -106.5" });
    expect(readCell(col("at"), "1 2")).toEqual({ error: 'at (x y z): "1 2" is not three numbers "x y z" (mm)' });
    expect(readCell(col("outline"), "0 0; 1 0")).toMatchObject({ error: expect.stringMatching(/three points or more/) });
    expect(readCell(col("holes"), "30 35 18; 1160 35 18")).toEqual({ value: "30 35 18; 1160 35 18" });
  });
  it("refuses a file whose header is not the table's, and a repeated key", () => {
    const spec = PLANNER_FILES.find((s) => s.id === "finRates")!;
    expect(fromCsv(spec, "band,x\n").issues[0].message).toMatch(/header/);
    const head = spec.columns.map((c) => c.header).join(",");
    const { issues } = fromCsv(spec, `${head}\nA,1,,2,,,,\nA,3,,4,,,,\n`);
    expect(issues).toEqual([{ row: 3, message: "bandId A is repeated" }]);
  });
  it("keeps a laser's parameters one row per machine + material + thickness, the material Carbon or Stainless (#493, ADR 0057)", () => {
    const spec = PLANNER_FILES.find((s) => s.id === "laserParams")!;
    const head = spec.columns.map((c) => c.header).join(",");
    expect(fromCsv(spec, `${head}\nBOD1,Carbon,5,40,1,,\nBOD2,Carbon,5,26,0.33,,\nBOD1,Stainless,5,75,,,\n`).issues).toEqual([]);
    expect(fromCsv(spec, `${head}\nBOD1,Carbon,5,40,1,,\nBOD1,Carbon,5.0,38,,,\n`).issues)
      .toEqual([{ row: 3, message: "machineCode + material + thkMm BOD1 Carbon 5 is repeated" }]);
    expect(fromCsv(spec, `${head}\nBOD1,Mild,5,40,1,,\n`).issues).toEqual([{ row: 2, message: 'material: "Mild" is not one of Carbon, Stainless' }]);
    expect(fromCsv(spec, `${head}\nBOD1,Carbon,5,0,1,,\n`).issues).toEqual([{ row: 2, message: "cut_speed_mm_s: 0 is below 0.1" }]);
    // the planner reads the same two classes (cut_time.py)
    const planner = readFileSync("planner/97_App/engine/plan_build/plan/cut_time.py", "utf8").match(/^CARBON, STAINLESS = '(\w+)', '(\w+)'/m)!;
    expect([planner[1], planner[2]]).toEqual([...LASER_MATERIALS]);
  });
  it("numbers a BoM's new cut parts after its group's highest number, keeping an id a part names (ADR 0075)", () => {
    const parts = [{ partId: "", planGroup: "TN" }, { partId: "B-TN-007", planGroup: "TN" }, { partId: "", planGroup: "TN" }, { partId: "", planGroup: "CB" }];
    expect(numberParts("B", parts, ["B-TN-002", "B-CF-010", "OTHER-TN-050"])).toEqual(["B-TN-008", "B-TN-007", "B-TN-009", "B-CB-001"]);
    expect(numberParts("B", [{ partId: "", planGroup: "TC" }], [])).toEqual(["B-TC-001"]);
  });
});
