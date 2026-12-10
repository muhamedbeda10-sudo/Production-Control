import { describe, expect, it } from "vitest";
import {
  applySheet, sheetValueText, columnKind, compareCells, EMPTY_SHEET, filterRows, isSheetActive, isSheetFiltered, optionLabel, optionMatches,
  sheetOptions, sortRows, withFilter, withSort, type SheetCols,
} from "./sheet";

interface Row { mo: string; qty: number | null; day: Date | null; ok: boolean; status: string }
const rows: Row[] = [
  { mo: "MO-10", qty: 5, day: new Date("2026-10-03T00:00:00Z"), ok: true, status: "open" },
  { mo: "MO-2", qty: 12, day: new Date("2026-10-01T00:00:00Z"), ok: false, status: "done" },
  { mo: "mo-1", qty: null, day: null, ok: true, status: "open" },
  { mo: "MO-3", qty: 5, day: new Date("2026-09-30T00:00:00Z"), ok: false, status: "" },
];
const cols: SheetCols<Row> = {
  mo: (r) => r.mo,
  qty: (r) => r.qty,
  day: (r) => r.day,
  ok: (r) => r.ok,
  status: { get: (r) => r.status, text: (v) => (v === "open" ? "Open" : v === "done" ? "Done" : "") },
};

describe("sheetValueText", () => {
  it("writes a blank for nothing, a day for a date, Yes/No for a flag", () => {
    expect(sheetValueText(null)).toBe("");
    expect(sheetValueText(undefined)).toBe("");
    expect(sheetValueText("  x ")).toBe("x");
    expect(sheetValueText(new Date("2026-10-03T10:00:00Z"))).toBe("2026-10-03");
    expect(sheetValueText(new Date("nope"))).toBe("");
    expect(sheetValueText(true)).toBe("Yes");
    expect(sheetValueText(NaN)).toBe("");
    expect(sheetValueText(3.5)).toBe("3.5");
  });
});

describe("compareCells", () => {
  it("orders figures by size, words as a person reads them, blanks last", () => {
    expect(compareCells(2, 10)).toBeLessThan(0);
    expect(compareCells("MO-2", "MO-10")).toBeLessThan(0);
    expect(compareCells("mo-1", "MO-2")).toBeLessThan(0);
    expect(compareCells(null, "a")).toBeGreaterThan(0);
    expect(compareCells("a", undefined)).toBeLessThan(0);
    expect(compareCells(null, "")).toBe(0);
    expect(compareCells(new Date("2026-01-02"), new Date("2026-01-01"))).toBeGreaterThan(0);
    expect(compareCells(false, true)).toBeLessThan(0);
    expect(compareCells(3, "x")).toBeLessThan(0);
  });
});

describe("sortRows", () => {
  it("sorts a column each way, keeps blanks last both ways, and is stable", () => {
    expect(sortRows(rows, cols, { col: "qty", dir: "asc" }).map((r) => r.mo)).toEqual(["MO-10", "MO-3", "MO-2", "mo-1"]);
    expect(sortRows(rows, cols, { col: "qty", dir: "desc" }).map((r) => r.mo)).toEqual(["MO-2", "MO-10", "MO-3", "mo-1"]);
    expect(sortRows(rows, cols, { col: "mo", dir: "asc" }).map((r) => r.mo)).toEqual(["mo-1", "MO-2", "MO-3", "MO-10"]);
    expect(sortRows(rows, cols, { col: "day", dir: "desc" }).map((r) => r.mo)).toEqual(["MO-10", "MO-2", "MO-3", "mo-1"]);
  });
  it("leaves the rows as they came without a sort or on an unknown column", () => {
    expect(sortRows(rows, cols, null)).toBe(rows);
    expect(sortRows(rows, cols, { col: "nope", dir: "asc" })).toEqual(rows);
  });
  it("sorts words with the column's own wording left out of it, and a mixed column by its text", () => {
    const mixed: Row[] = [{ ...rows[0], mo: "b" }, { ...rows[1], mo: "A" }, { ...rows[2], mo: "c" }];
    expect(sortRows(mixed, cols, { col: "mo", dir: "desc" }).map((r) => r.mo)).toEqual(["c", "b", "A"]);
  });
});

describe("filterRows / applySheet", () => {
  it("never asks a column's own wording about a blank", () => {
    const loud: SheetCols<Row> = { qty: { get: (r) => r.qty, text: (v) => `#${Number(v) * 2}` } };
    expect(sheetOptions(rows, loud, EMPTY_SHEET, "qty")).toEqual([{ text: "#10", count: 2 }, { text: "#24", count: 1 }, { text: "", count: 1 }]);
  });
  it("keeps the rows whose wording is ticked, matching on the column's own wording", () => {
    const state = withFilter(EMPTY_SHEET, "status", ["Open"], ["Open", "Done", ""]);
    expect(filterRows(rows, cols, state).map((r) => r.mo)).toEqual(["MO-10", "mo-1"]);
    expect(isSheetFiltered(state)).toBe(true);
  });
  it("keeps blanks when the blank is ticked", () => {
    const state = withFilter(EMPTY_SHEET, "qty", [""], ["5", "12", ""]);
    expect(filterRows(rows, cols, state).map((r) => r.mo)).toEqual(["mo-1"]);
  });
  it("combines columns, then sorts", () => {
    let state = withFilter(EMPTY_SHEET, "ok", ["Yes", "No"], ["Yes", "No"]);
    expect(isSheetFiltered(state)).toBe(false); // every value ticked is no filter
    state = withFilter(state, "qty", ["5"], ["5", "12", ""]);
    state = withSort(state, "day", "asc");
    expect(applySheet(rows, cols, state).map((r) => r.mo)).toEqual(["MO-3", "MO-10"]);
    expect(isSheetActive(state)).toBe(true);
  });
  it("lifts a filter with null and ignores a column it does not know", () => {
    let state = withFilter(EMPTY_SHEET, "qty", ["5"], ["5", "12", ""]);
    state = withFilter(state, "qty", null);
    expect(isSheetActive(state)).toBe(false);
    expect(filterRows(rows, cols, state)).toBe(rows); // nothing filtered: the rows as they came
    state = { sort: null, filters: { nope: ["x"] } };
    expect(filterRows(rows, cols, state)).toHaveLength(4);
  });
});

describe("sheetOptions", () => {
  it("lists each value once with its count, in sorting order, the blank last", () => {
    expect(sheetOptions(rows, cols, EMPTY_SHEET, "qty")).toEqual([{ text: "5", count: 2 }, { text: "12", count: 1 }, { text: "", count: 1 }]);
    expect(sheetOptions(rows, cols, EMPTY_SHEET, "status")).toEqual([{ text: "Done", count: 1 }, { text: "Open", count: 2 }, { text: "", count: 1 }]);
  });
  it("counts within the other columns' filters but not its own", () => {
    const state = withFilter(withFilter(EMPTY_SHEET, "ok", ["Yes"], ["Yes", "No"]), "qty", ["12"], ["5", "12", ""]);
    expect(sheetOptions(rows, cols, state, "qty")).toEqual([{ text: "5", count: 1 }, { text: "", count: 1 }]);
    expect(sheetOptions(rows, cols, state, "nope")).toEqual([]);
  });
});

describe("columnKind / optionMatches / optionLabel", () => {
  it("tells figures, days and words apart by what the column mostly holds", () => {
    expect(columnKind(rows, cols, "qty")).toBe("number");
    expect(columnKind(rows, cols, "day")).toBe("date");
    expect(columnKind(rows, cols, "mo")).toBe("text");
    expect(columnKind([], cols, "qty")).toBe("text");
  });
  it("matches a search anywhere in the value, case aside, and names a blank", () => {
    expect(optionMatches("MO-10", "o-1")).toBe(true);
    expect(optionMatches("MO-10", "  ")).toBe(true);
    expect(optionMatches("MO-10", "x")).toBe(false);
    expect(optionLabel("")).toBe("(Blanks)");
    expect(optionLabel("a")).toBe("a");
  });
});
