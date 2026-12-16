import { describe, expect, it } from "vitest";
import { nextToReview, placeOf, reviewReasons } from "./logReview";
import { nameAtStage, partsNamesOf } from "./partsMap";
import { NO_PICK, pickRow, stepPaper, stepRow, sumOf } from "@/lib/domain/rowPick";

describe("Log review (#931)", () => {
  it("names why a row needs a look, and none for a voided one", () => {
    expect(reviewReasons({ check: "✓", note: "", voided: false })).toEqual([]);
    expect(reviewReasons({ check: "⚠ No such MO", note: "conf Low", voided: false, offRoute: "Welding on B5-23" })).toEqual(["No such MO", "Hard to read on the paper", "Off route: Welding on B5-23"]);
    expect(reviewReasons({ check: "✓ · no parts map for X Tank: not counted in units", note: "", voided: false })).toEqual(["no parts map for X Tank: not counted in units"]);
    expect(reviewReasons({ check: "⚠ x", note: "conf Low", voided: true })).toEqual([]);
    expect(reviewReasons({ check: "✓", note: "conf Low", voided: false, fixed: true })).toEqual([]);
    expect(reviewReasons({ check: "", note: "", voided: false, extra: true })).toEqual(["On no plan (extra work)"]);
  });
  it("keeps a place only as a band inside the photo", () => {
    expect(placeOf({ top: 0.4, bottom: 0.5 })).toEqual({ file: 0, top: 0.4, bottom: 0.5 });
    expect(placeOf({ top: 0.5, bottom: 0.4 })).toBeNull();
    expect(placeOf({ file: 1, top: -1, bottom: 2 })).toEqual({ file: 1, top: 0, bottom: 1 });
  });
  it("goes to the next paper not reviewed, wrapping", () => {
    const ps = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(nextToReview(ps, { 2: { at: "", by: null } }, 1)?.id).toBe(3);
    expect(nextToReview(ps, { 3: { at: "", by: null } }, 2)?.id).toBe(1);
    expect(nextToReview(ps, { 1: { at: "", by: null }, 2: { at: "", by: null }, 3: { at: "", by: null } }, null)).toBeNull();
  });
  it("picks rows as Excel: click, Ctrl + click, Shift + click, the arrows", () => {
    const order = [10, 11, 12, 13];
    const one = pickRow(NO_PICK, order, 11);
    expect(one.picked).toEqual([11]);
    expect(pickRow(one, order, 13, { add: true }).picked).toEqual([11, 13]);
    expect(pickRow(one, order, 13, { run: true }).picked).toEqual([11, 12, 13]);
    expect(stepRow(one, order, 1)).toBe(12);
    expect(stepRow(NO_PICK, order, -1)).toBe(13);
    expect(stepPaper([5, 5, 6, 7], 7, 1)).toBe(5);
    expect(sumOf([{ q: 2 }, { q: null }, { q: 3 }], (r) => r.q)).toBe(5);
  });
  it("names each Parts # off the row's own map first, else its component's", () => {
    const pmap = [
      ["TX", "BOM-A", "Tank", 3, "Top plate", 1],
      ["TX", "BOM-B", "Tank", 3, "Cover", 1],
      ["TX", "BOM-B", "Tank", 5, "Side wall", 2],
    ];
    const named = partsNamesOf(pmap);
    expect(named({ bom: "BOM-B", fg: "", part: "Tank", partsNo: "3, 5" })).toBe("3 Cover · 5 Side wall");
    expect(named({ bom: "BOM-C", fg: "", part: "tank", partsNo: "3-4" })).toBe("3 Top plate · 4");
    expect(named({ bom: "BOM-A", fg: "", part: "Tank", partsNo: "" })).toBe("");
  });
  it("names a part by the code of the row's stage: the blank when cut, the pressed part after", () => {
    const n = "DM box · 402-07-MB-00072 (blank) / 401-01-MB-00009 (pressed)";
    expect(nameAtStage(n, "Cutting")).toBe("DM box · 402-07-MB-00072");
    expect(nameAtStage(n, "Bending")).toBe("DM box · 401-01-MB-00009");
    expect(nameAtStage("Top plate", "Cutting")).toBe("Top plate");
  });
});
