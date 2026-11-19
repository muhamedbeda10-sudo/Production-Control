import { describe, expect, it } from "vitest";
import { buildDepartmentRows, buildItemRows, itemTrend, itemsSummary, statusOf, trendChange, type ItemsCatalogueItem, type ItemsEntry } from "./consumablesItems";

const entry = (id: number, over: Partial<ItemsEntry> = {}): ItemsEntry => ({ id, itemId: 1, item: "Gloves", qty: 10, uom: "PAIR", department: "WeldingTX", ...over });
const gloves: ItemsCatalogueItem = {
  id: 1, name: "Gloves", code: "C-GLV", uom: "PAIR", active: true,
  limits: [{ id: 11, qty: 100, period: "month", basis: "pool", departments: "*", departmentsLabel: "All departments" }],
};

describe("statusOf", () => {
  const w = (used: number, limit: number, over = 0) => ({ used, limit, ratio: used / limit, windowLabel: "Nov 2026", text: "", covers: "", coversTitle: null, scope: null, over });
  it("reads over, close, within, not used — and no limit", () => {
    expect(statusOf(w(120, 100), true)).toBe("over");
    expect(statusOf(w(50, 100, 1), true)).toBe("over");
    expect(statusOf(w(80, 100), true)).toBe("near");
    expect(statusOf(w(10, 100), true)).toBe("ok");
    expect(statusOf(w(0, 100), true)).toBe("idle");
    expect(statusOf(null, false)).toBe("none");
  });
});

describe("buildItemRows", () => {
  it("adds up an item's hand-outs and reads its fullest limit", () => {
    const rows = buildItemRows(
      [entry(1), entry(2, { department: "PaintingTX", qty: 5 })],
      [{ ...gloves, limits: [...gloves.limits, { id: 12, qty: 2, period: "month", basis: "person", departments: ["PaintingTX", "WeldingTX", "Cut", "Bend"], departmentsLabel: "Painting TX + Welding TX + Cut + Bend" }] }],
      {
        11: { windowLabel: "Nov 2026", used: 15, limit: 100, worstRatio: 0.15, over: 0 },
        // a per-worker limit: the departments added up, and each one's own
        12: { windowLabel: "Nov 2026", used: 5, limit: 80, worstRatio: 0.5, over: 0, departments: [{ label: "Painting TX", used: 5, limit: 10 }, { label: "Welding TX", used: 0, limit: 70 }] },
      },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: "1", handOuts: 2, qty: 15, departments: 2, entryIds: [1, 2], limits: 2, status: "ok" });
    // the fullest department's figures, so 5 / 10 reads as the 50% it is
    expect(rows[0].worst).toMatchObject({
      used: 5, limit: 10, ratio: 0.5, scope: "Painting TX",
      text: "2 PAIR per worker a month", covers: "4 departments", coversTitle: "Painting TX + Welding TX + Cut + Bend",
    });
  });

  it("keeps an item not in the catalogue by its name, with no limit", () => {
    const rows = buildItemRows([entry(3, { itemId: null, item: "Powder X", uom: null }), entry(4, { itemId: null, item: " powder x " })], [], {});
    expect(rows).toEqual([expect.objectContaining({ key: "n:powder x", itemId: null, handOuts: 2, status: "none", worst: null })]);
  });

  it("lists a limited item nothing went out of, and leaves a retired item's limits out", () => {
    const rows = buildItemRows([entry(5, { itemId: 2, item: "Old" })], [gloves, { ...gloves, id: 2, name: "Old", active: false }], {});
    expect(rows.map((r) => [r.name, r.status, r.handOuts])).toEqual([["Old", "none", 1], ["Gloves", "idle", 0]]);
  });

  it("puts the over and the close first", () => {
    const cat = [gloves, { ...gloves, id: 2, name: "Masks", limits: [{ ...gloves.limits[0], id: 21 }] }];
    expect(buildItemRows([], [gloves], {})[0].worst).toMatchObject({ text: "100 PAIR a month", covers: "All departments", coversTitle: null, scope: null });
    const rows = buildItemRows([entry(1), entry(2, { itemId: 2, item: "Masks" })], cat, {
      11: { windowLabel: "", used: 10, limit: 100, worstRatio: 0.1, over: 0 },
      21: { windowLabel: "", used: 130, limit: 100, worstRatio: 1.3, over: 1 },
    });
    expect(rows.map((r) => r.name)).toEqual(["Masks", "Gloves"]);
    expect(itemsSummary(rows)).toEqual({ handedOut: 2, handOuts: 2, over: 1, near: 0, within: 1, noLimit: 0, overNames: ["Masks"], nearNames: [] });
  });
});

describe("itemTrend / trendChange", () => {
  it("adds each item up month by month, keyed as the rows are", () => {
    const t = itemTrend([
      { itemId: 1, item: "Gloves", qty: 10, month: "2026-09" },
      { itemId: 1, item: "Gloves", qty: 5, month: "2026-09" },
      { itemId: 1, item: "Gloves", qty: 30, month: "2026-11" },
      { itemId: null, item: "Rag", qty: 2, month: "2026-08" },
      { itemId: 1, item: "Gloves", qty: 99, month: "2026-01" },
    ], ["2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(t).toEqual({ "1": [0, 15, 0, 30], "n:rag": [2, 0, 0, 0] });
  });
  it("sets the last month against the months before", () => {
    expect(trendChange([10, 20, 30, 40])).toBeCloseTo(1);
    expect(trendChange([0, 0, 0, 5])).toBeNull();
    expect(trendChange([5])).toBeNull();
    // a month a fifth run, at the pace of the months before
    expect(trendChange([100, 100, 100, 20], 0.2)).toBeCloseTo(0);
  });
});

describe("buildDepartmentRows", () => {
  it("reads each department's own limits and leaves the shared ones to the items", () => {
    const cat: ItemsCatalogueItem[] = [{ ...gloves, limits: [...gloves.limits, { id: 12, qty: 2, period: "month", basis: "person", departments: ["WeldingTX", "PaintingTX"], departmentsLabel: "Welding TX + Painting TX" }] }];
    const st = {
      11: { windowLabel: "", used: 30, limit: 100, worstRatio: 0.3, over: 0 },
      12: { windowLabel: "", used: 30, limit: 40, worstRatio: 1.25, over: 1, departments: [{ department: "WeldingTX", label: "Welding TX", used: 25, limit: 20 }, { department: "PaintingTX", label: "Painting TX", used: 5, limit: 20 }] },
    };
    const rows = buildDepartmentRows([
      { ...entry(1, { qty: 25 }), departmentLabel: "Welding TX" },
      { ...entry(2, { department: "PaintingTX", qty: 5 }), departmentLabel: "Painting TX" },
      { ...entry(3, { department: "Store", itemId: null, item: "Rag" }), departmentLabel: "Store" },
    ], cat, st);
    expect(rows.map((r) => [r.label, r.status, r.limits, r.over])).toEqual([["Welding TX", "over", 1, 1], ["Painting TX", "ok", 1, 0], ["Store", "none", 0, 0]]);
    expect(rows[0].worst).toEqual({ item: "Gloves", used: 25, limit: 20, ratio: 1.25 });
    // a limit set on one department alone is that department's own, shared or not
    const solo = buildDepartmentRows([{ ...entry(4, { department: "Store", qty: 30 }), departmentLabel: "Store" }],
      [{ ...gloves, limits: [{ id: 13, qty: 20, period: "month", basis: "pool", departments: ["Store"], departmentsLabel: "Store" }] }],
      { 13: { windowLabel: "", used: 30, limit: 20, worstRatio: 1.5, over: 1 } });
    expect(solo[0]).toMatchObject({ limits: 1, over: 1, status: "over" });
  });
});
