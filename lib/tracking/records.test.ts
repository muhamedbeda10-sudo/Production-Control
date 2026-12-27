import { describe, expect, it } from "vitest";
import { inSheets, machineRowsOf, medianOf } from "./machineDays";
import { outsideOf, sumWent, wentOf } from "./rowPlaces";

const on = (mo: string, units: number | null) => ({ mo, mos: [mo], units });

describe("where a row's pieces went (R021)", () => {
  it("reads the engine's verdict", () => {
    expect(wentOf({ check: "✓", placed: "PF01/MO/1 ×5 units", placements: [on("PF01/MO/1", 5)] }, 10)).toMatchObject({ orders: 10, at: "orders" });
    expect(wentOf({ check: "✓", placed: "PF01/MO/1 · unit not complete yet", placements: [on("PF01/MO/1", null)] }, 8)).toMatchObject({ waiting: 8, at: "waiting" });
    expect(wentOf({ check: "✓ · no order for X yet", placed: "no order for its model yet", placements: [] }, 6)).toMatchObject({ outside: 6, nothing: 0, at: "outside" });
    expect(wentOf({ check: "✓", placed: "weld step · not on the plan", placements: [] }, 7)).toMatchObject({ step: 7, at: "step" });
    expect(wentOf({ check: "✓", placed: "TX bending = cutting: production counts by the cutting paper", placements: [] }, 9)).toMatchObject({ already: 9, nothing: 0, at: "already" });
    expect(wentOf({ check: "✓", placed: "in the count of 09/12 · not added again", placements: [] }, 9)).toMatchObject({ already: 9, at: "already" });
    expect(wentOf({ check: "✓", placed: "pieces only · not on the plan", placements: [] }, 3)).toMatchObject({ nothing: 3, at: "nothing" });
    expect(wentOf({ check: "⚠ MO not in plan", placed: "", placements: [] }, 3)).toMatchObject({ nothing: 3, at: "nothing" });
    expect(wentOf(undefined, 3).at).toBe("nothing");
  });
  it("parts a row that is partly beyond its orders, losing no piece", () => {
    const r = wentOf({ check: "✓ · 4 of 20 not placed: need less", placed: "A ×10 · B ×6 · 4 not placed", placements: [on("A", 10), on("B", 6)] }, 20);
    expect(r).toMatchObject({ orders: 16, outside: 4, at: "outside" });
    expect(wentOf({ check: "✓ · 1,158 units not placed: x", placed: "1,158 units not placed", placements: [] }, 1158)).toMatchObject({ outside: 1158, orders: 0 });
    const t = sumWent([{ went: r, voided: null }, { went: r, voided: { at: "", by: null, reason: null } }]);
    expect(t.orders + t.outside + t.waiting + t.nothing + t.step).toBe(20);
  });
  it("finds the outside rows by kind", () => {
    const went = wentOf({ check: "✓", placed: "9 not placed", placements: [] }, 9);
    expect(outsideOf({ went, voided: null })).toBe("beyond");
    expect(outsideOf({ extra: "Recut", voided: null })).toBe("rework");
    expect(outsideOf({ extra: "Repair", voided: null })).toBe("repair");
    expect(["Rework", "Repaint", "Scrap", "Extra part", "Other"].map((extra) => outsideOf({ extra, voided: null }))).toEqual(["rework", "rework", "scrap", "parts", "other"]);
    expect(outsideOf({ extra: "Extra part", voided: null })).toBe("parts");
    expect(outsideOf({ extra: "Other", voided: { at: "", by: null, reason: null } })).toBeNull();
  });
});

describe("a machine's usual day (R017)", () => {
  const row = (day: string, qty: number, more = {}) => ({ day, machine: "M1", qty, partsNo: "", voided: null, part: "Tank", note: "", ...more });
  it("is the median of its last 10 worked days before the day, none under 5", () => {
    expect(medianOf([4, 1, 3, 2])).toBe(2.5);
    const before = [10, 20, 30, 40, 50].map((q, i) => row(`2026-03-0${i + 1}`, q));
    const [m] = machineRowsOf([...before, row("2026-03-07", 14), row("2026-03-07", 5, { extra: "Other" }), row("2026-03-07", 3, { extra: "Other", part: "3 sheets of a logo plate" })],
      ["2026-03-06", "2026-03-07"], () => "Cutting", [{ machine: "m1 (doors)", hours: 2 }]);
    expect(m).toMatchObject({ usual: 30, other: { pieces: 5, sheets: 3 }, stopped: 2 });
    expect(m.days).toEqual([{ day: "2026-03-06", pieces: null, far: null }, { day: "2026-03-07", pieces: 14, far: "under" }]);
    expect(machineRowsOf([...before.slice(1), row("2026-03-07", 500)], ["2026-03-07"], () => "", [])[0]).toMatchObject({ usual: null, days: [{ far: null }] });
  });
  it("leaves voided rows out", () => {
    expect(machineRowsOf([row("2026-03-07", 5, { voided: { at: "", by: null, reason: null } })], ["2026-03-07"], () => "", [])).toEqual([]);
    expect(inSheets({ part: "Aluminium sheets", note: "" })).toBe(true);
  });
});
