import { describe, expect, it } from "vitest";
import { programWord, programsState, projectOf, projectsOf, type ProgramRow } from "./cuttingPrograms";

// A made-up project of four programs: two of thin sheet whose papers write no number, a door and a canopy.
const row = (no: number, name: string, x: Partial<ProgramRow> = {}): ProgramRow => ({ fg: "FG-X-1", no, name, also: "", thickness: 2, minutes: 10, machine: "Punch 1", fromDay: "2026-12-27", ...x });
const LIST = [row(1, "THIN SHEET-001", { also: "Thin sheet, 1.5 mm" }), row(2, "THIN SHEET-002", { also: "Thin sheet, 1.5 mm" }), row(3, "LEFT DOOR-003", { also: "Left door" }), row(4, "CANOPY-005", { also: "Canopy" })];
const p = projectOf(projectsOf(LIST), "fg-x-1")!;
const state = (...papers: [string, number][]) => programsState(4, papers.map(([w, runs]) => ({ of: p.named(w), runs })));

describe("ADR 0150: a panel's units from its cutting programs", () => {
  it("every program once is one unit; the one run least says how many", () => {
    expect(state(["1", 1], ["2", 1], ["3", 1], ["4", 1])).toEqual({ units: 1, runs: [1, 1, 1, 1], lacking: [0, 1, 2, 3] });
    expect(state(["THIN SHEET-001", 7], ["THIN SHEET-002", 6], ["Left door", 3], ["canopy", 8])).toEqual({ units: 3, runs: [7, 6, 3, 8], lacking: [2] });
  });
  it("a program with no run: no whole unit, and it is what is lacking", () => {
    expect(state(["1", 5], ["2", 5], ["3", 5])).toMatchObject({ units: 0, lacking: [3] });
  });
  it("runs under a name two programs share are spread evenly over what each has", () => {
    expect(state(["thin sheet", 13]).runs).toEqual([7, 6, 0, 0]);
    expect(state(["THIN SHEET-002", 5], ["1.5 mm", 3], ["Thin Sheet", 1]).runs).toEqual([4, 5, 0, 0]);
    expect(state(["THIN SHEET-002", 5], ["1.5 mm", 8]).runs).toEqual([7, 6, 0, 0]);
  });
  it("a name of no program of the project names none; a program's own name is its own even when another is also called so", () => {
    expect(p.named("right door")).toEqual([]);
    expect(p.named("")).toEqual([]);
    const q = projectOf(projectsOf([row(1, "BACK"), row(2, "TOP", { also: "Back" })]), "FG-X-1")!;
    expect(q.named("back")).toEqual([0]);
  });
  it("one program under its number, its name or another name is one word when two papers are compared", () => {
    const all = projectsOf(LIST), word = (part: string, stage = "Cutting", fg = "fg-x-1") => programWord(all, stage, fg, part);
    expect(["3", "Program 3", "LEFT DOOR-003", "left door"].map((w) => word(w))).toEqual(Array(4).fill("program 3"));
    expect(word("Thin sheet")).toBe("program 1, 2");
    expect([word("right door"), word("3", "Bending"), word("3", "Cutting", "FG-Y-1")]).toEqual([null, null, null]);
  });
  it("a project counts from the earliest day of its rows; none with no day", () => {
    expect(projectOf(projectsOf([row(1, "A", { fromDay: "" }), row(2, "B", { fromDay: "2026-12-30" })]), "FG-X-1")?.from).toBe("2026-12-30");
    expect(projectsOf([row(1, "A", { fromDay: "" })]).size).toBe(0);
  });
  it("runs never come out other than they went in", () => {
    for (let q = 0; q < 40; q++) {
      const runs = programsState(4, [{ of: [0], runs: 9 }, { of: [2], runs: 4 }, { of: [0, 1, 2, 3], runs: q }]).runs;
      expect(runs.reduce((a, b) => a + b, 0)).toBe(13 + q);
      expect(Math.max(...runs) - Math.min(...runs)).toBeLessThanOrEqual(q >= 23 ? 1 : 9);
    }
  });
});
