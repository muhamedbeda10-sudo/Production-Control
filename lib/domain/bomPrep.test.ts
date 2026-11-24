import { describe, expect, it } from "vitest";
import { bomPrepKey, bomPrepRefusal, isBomPrepFilter, matchesPrepFilter, prepFilterOptions, prepStateOf, prepStepWords, type BomPrepMark } from "./bomPrep";

const mark = (state: BomPrepMark["state"], dateISO = "2026-11-20"): BomPrepMark => ({ state, dateISO, by: "Ali", atISO: "2026-11-20T08:00:00.000Z", note: null });
const TODAY = "2026-11-24";

describe("bomPrepKey", () => {
  it("trims and upper-cases the BOM", () => {
    expect(bomPrepKey("  dt-250kva-11 ")).toBe("DT-250KVA-11");
  });
});

describe("prepStateOf / matchesPrepFilter", () => {
  const marks = { "B-1": mark("drawing"), "B-2": mark("nesting") };
  it("reads a BOM's state by its key, none without a mark", () => {
    expect(prepStateOf(marks, " b-1")).toBe("drawing");
    expect(prepStateOf(marks, "B-2")).toBe("nesting");
    expect(prepStateOf(marks, "B-3")).toBe("none");
  });
  it("filters by the picked mark", () => {
    expect(matchesPrepFilter("none", "")).toBe(true);
    expect(matchesPrepFilter("drawing", "drawing")).toBe(true);
    expect(matchesPrepFilter("nesting", "drawing")).toBe(false);
    expect(matchesPrepFilter("none", "notNesting")).toBe(true);
    expect(matchesPrepFilter("drawing", "notNesting")).toBe(true);
    expect(matchesPrepFilter("nesting", "notNesting")).toBe(false);
  });
  it("knows its filters and counts them", () => {
    expect(isBomPrepFilter("nesting")).toBe(true);
    expect(isBomPrepFilter("bogus")).toBe(false);
    expect(prepFilterOptions({ none: 2, drawing: 3, nesting: 1 }).map((o) => o.label)).toEqual(["Not ready (2)", "Drawing only (3)", "Drawing & nesting (1)", "Nesting not ready (5)"]);
  });
});

describe("bomPrepRefusal", () => {
  it("takes a first mark, a step forward and a step back", () => {
    expect(bomPrepRefusal({ state: "drawing", dateISO: TODAY }, null, TODAY)).toBeNull();
    expect(bomPrepRefusal({ state: "nesting", dateISO: "2026-11-01" }, null, TODAY)).toBeNull();
    expect(bomPrepRefusal({ state: "nesting", dateISO: TODAY }, mark("drawing"), TODAY)).toBeNull();
    expect(bomPrepRefusal({ state: "drawing", dateISO: TODAY }, mark("nesting"), TODAY)).toBeNull();
    expect(bomPrepRefusal({ state: "none", dateISO: TODAY }, mark("drawing"), TODAY)).toBeNull();
  });
  it("corrects the day of the same state, but not to the same day", () => {
    expect(bomPrepRefusal({ state: "drawing", dateISO: "2026-11-18" }, mark("drawing", "2026-11-20"), TODAY)).toBeNull();
    expect(bomPrepRefusal({ state: "drawing", dateISO: "2026-11-20" }, mark("drawing", "2026-11-20"), TODAY)).toMatch(/already/);
    expect(bomPrepRefusal({ state: "none", dateISO: TODAY }, null, TODAY)).toMatch(/already/);
  });
  it("refuses a bad state, a bad or future day and a long note", () => {
    expect(bomPrepRefusal({ state: "cut", dateISO: TODAY }, null, TODAY)).toMatch(/Pick what/);
    expect(bomPrepRefusal({ state: "drawing", dateISO: "2026-02-30" }, null, TODAY)).toMatch(/Pick the day/);
    expect(bomPrepRefusal({ state: "drawing", dateISO: "24/11/2026" }, null, TODAY)).toMatch(/Pick the day/);
    expect(bomPrepRefusal({ state: "drawing", dateISO: "2026-11-25" }, null, TODAY)).toMatch(/after today/);
    expect(bomPrepRefusal({ state: "drawing", dateISO: TODAY, note: "x".repeat(301) }, null, TODAY)).toMatch(/note/);
  });
});

describe("prepStepWords", () => {
  it("says what a mark changed", () => {
    expect(prepStepWords("drawing", "nesting")).toBe("Drawing ready → Drawing & nesting ready");
    expect(prepStepWords("drawing", "drawing")).toBe("Drawing ready (day corrected)");
  });
});
