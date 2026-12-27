import { describe, expect, it } from "vitest";
import { countedOf, openReasons, rightFor, rightMark, rightReadMark, nextToReview, placeOf, reviewCounts, reviewKindOf, reviewReasons, unusualQtyOf, weekPlanMosOf, oneMapOf, whyWords, missingPartOf, rightQtyMark } from "./logReview";
import { nameAtStage, partsNamesOf } from "./partsMap";
import { stepPaper, stepRow, sumOf } from "@/lib/domain/rowPick";

describe("Log review (#931)", () => {
  it("names why a row needs a look, and none for a voided one", () => {
    expect(reviewReasons({ check: "✓", note: "", voided: false })).toEqual([]);
    expect(reviewReasons({ check: "⚠ No such MO", note: "conf Low", voided: false, offRoute: "Welding on B5-23" })).toEqual(["No such MO", "Hard to read on the paper", "Off route: Welding on B5-23"]);
    expect(reviewReasons({ check: "✓ · no parts map for X Tank: not counted in units", note: "", voided: false })).toEqual(["no parts map for X Tank: not counted in units"]);
    expect(reviewReasons({ check: "⚠ x", note: "conf Low", voided: true })).toEqual([]);
    expect(reviewReasons({ check: "✓", note: "conf Low", voided: false, fixed: true })).toEqual([]);
    expect(reviewReasons({ check: "", note: "", voided: false })).toEqual([]);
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
  it("steps over the rows with the arrows", () => {
    const order = [10, 11, 12, 13];
    expect(stepRow({ picked: [11], anchor: 11 }, order, 1)).toBe(12);
    expect(stepRow({ picked: [], anchor: null }, order, -1)).toBe(13);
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

describe("the Log's review helpers (#1003)", () => {
  it("names a model with no order yet, and asks for its order (ADR 0139)", () => {
    const why = reviewReasons({ check: "✓ · no order for 44007E11M11 yet", note: "", voided: false });
    expect(why).toEqual(["no order for 44007E11M11 yet"]);
    expect([reviewKindOf(why[0]), whyWords(why[0])]).toEqual(["Order not in the plan", "No order for 44007E11M11 yet"]);
  });
  it("says whether a row counts, and why", () => {
    const base = { voided: null, placed: "PF01/MO/1 ×2", placedOk: true, review: [] as string[] };
    expect(countedOf(base).word).toBe("Counted");
    expect(countedOf({ ...base, voided: { reason: "twice" } })).toEqual({ word: "Voided", why: "Voided: twice" });
    expect(countedOf({ ...base, extra: "Repair" }).word).toBe("Extra");
    expect(countedOf({ ...base, review: ["More than the plan needs: 3"] }).word).toBe("Over plan");
    expect(countedOf({ ...base, placed: "" }).word).toBe("Not counted");
    expect(countedOf({ ...base, placedOk: false, review: ["no open MO"] })).toEqual({ word: "Not counted", why: "no open MO" });
  });
  it("flags a quantity far above its machine's usual for the part, only when enough rows make a usual", () => {
    const rows = [10, 12, 11, 9, 10, 13].map((qty, i) => ({ id: i, machine: "Weld 1", part: "Door", qty, voided: null }));
    expect(unusualQtyOf([...rows, { id: 9, machine: "Weld 1", part: "Door", qty: 1294, voided: null }]).get(9)).toMatch(/^Unusual quantity: 1294/);
    expect(unusualQtyOf([...rows, { id: 9, machine: "Weld 1", part: "Door", qty: 30, voided: null }]).size).toBe(0);
    expect(unusualQtyOf([...rows.slice(0, 4), { id: 9, machine: "Weld 1", part: "Door", qty: 1294, voided: null }]).size).toBe(0);
  });
  it("reads the week plan in force on a day", () => {
    const plans = [{ start: "2026-12-06", mos: ["mo/1"] }, { start: "2026-12-13", mos: ["MO/2"] }];
    expect(weekPlanMosOf(plans, "2026-12-14")).toEqual(new Set(["MO/2"]));
    expect(weekPlanMosOf(plans, "2026-12-08")).toEqual(new Set(["MO/1"]));
    expect(weekPlanMosOf(plans, "2026-12-01")).toBeNull();
    expect(weekPlanMosOf(plans, "2026-12-25")).toBeNull();
  });
});

it("counts the rows that need a look once, and by reason (#1256)", () => {
  const c = reviewCounts([{ review: ["Hard to read on the paper"] }, { review: ["Hard to read on the paper"] }, { review: [] }, {}]);
  expect(c.rows).toBe(2);
  expect(c.kinds).toEqual([{ kind: reviewKindOf("Hard to read on the paper"), count: 2 }]);
});

describe("Records' reasons (#1257)", () => {
  const row = (bom: string, ...review: string[]) => ({ bom, review });
  it("counts a row once, under its first reason", () => {
    const rows = [row("A", "Part # 7 not in the parts map of A", "Unusual quantity: 9, Bodor 1 (B4-09) usually writes about 2 of it"), row("A", "Part # 3 not in the parts map of A"), row("B", "Hard to read")];
    expect(reviewCounts(rows)).toEqual({ rows: 3, kinds: [{ kind: "Missing from a parts map", count: 2 }, { kind: "Hard to read", count: 1 }] });
    expect(oneMapOf(rows)).toEqual({ bom: "A", rows: 2 });
    expect(oneMapOf(rows.slice(1))).toBeNull();
  });
  it("says a reason in plain words and reads the missing Parts #", () => {
    expect(whyWords("Part # 7 not in the parts map of A")).toBe("Part 7 is not in the parts map");
    expect(missingPartOf("Part # 7 not in the parts map of A")).toBe(7);
    expect(missingPartOf("Hard to read")).toBeNull();
    expect(rightQtyMark(12, 40)).toBe("right-qty|12|40");
  });
});

describe("a row answered right (#1270)", () => {
  const row = { id: 7, qty: 36, review: reviewReasons({ check: "⚠ Bodor 2 usually writes about 11", note: "conf Low", voided: false }) };
  it("clears the reason answered and keeps the others", () => {
    expect(rightFor("Hard to read")).toBe("read");
    expect(rightFor("Off its route")).toBeNull();
    expect(openReasons(row, new Set())).toEqual(row.review);
    const left = openReasons(row, new Set([rightReadMark(7)]));
    expect(left).toHaveLength(row.review.length - 1);
    expect(left.some((w) => reviewKindOf(w) === "Hard to read")).toBe(false);
  });
  it("an answer on a quantity ends with the quantity", () => {
    expect(rightMark("qty", { id: 7, qty: 36 })).not.toBe(rightMark("qty", { id: 7, qty: 40 }));
    expect(rightMark("read", { id: 7, qty: 36 })).toBe(rightMark("read", { id: 7, qty: 40 }));
  });
});
