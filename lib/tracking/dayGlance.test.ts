import { describe, expect, it } from "vitest";
import { lateGlance, machineToLookAt, standing, type LateRow } from "./dayGlance";
import type { DayMachine } from "./dayMachines";

const row = (type: string, x: Partial<LateRow> = {}): LateRow => ({ line: "TR", type, left: 2, daysLate: 3, to: "Cut", reason: true, ...x });
const machine = (key: string, x: Partial<DayMachine> = {}) => ({ key, machine: key, station: null, usual: 100, diff: 0, state: "usual", stood: 0, days: [{ day: "2026-01-01", pieces: 100, far: null }], ...x }) as unknown as DayMachine;

describe("the late orders on Today's card", () => {
  it("adds up to every late order, the types past the sixth as one", () => {
    const rows = ["a", "a", "b", "c", "d", "e", "f", "g", "h"].map((t) => row(t)), g = lateGlance(rows, ["TR"]);
    expect(g.types.reduce((n, t) => n + t.orders, 0)).toBe(g.orders);
    expect(g.types.at(-1)).toEqual({ label: "Other types", orders: 2, rest: true });
    expect(g.units).toBe(18);
  });
  it("names a seventh type that stands alone", () => expect(lateGlance(["a", "b", "c", "d", "e", "f", "g"].map((t) => row(t)), ["TR"]).types.map((t) => t.label)).toEqual(["a", "b", "c", "d", "e", "f", "g"]));
  it("names a box's line and who holds most", () => {
    const g = lateGlance([row("DMB", { line: "MB", daysLate: 9, to: "Painting", left: 5, reason: false }), row("300 kVA"), row("300 kVA")], ["TR", "LV", "MB"]);
    expect(g.types[1].label).toBe("Meter boxes, DMB");
    expect(g.first).toEqual({ title: "Ask cutting", orders: 2, units: 4 });
    expect([g.oldest, g.noReason, g.lines]).toEqual([9, 1, [{ line: "TR", orders: 2 }, { line: "MB", orders: 1 }]]);
  });
  it("says nothing of a day with none", () => expect(lateGlance([], ["TR"])).toMatchObject({ orders: 0, units: 0, oldest: 0, types: [], first: null }));
});

describe("the machines on Today's cards", () => {
  it("looks at the first one that asks, never a station or one with no usual day", () => {
    expect(machineToLookAt([machine("s", { state: "little", station: { stage: "Welding", line: "TR" } }), machine("n", { state: "over", usual: null }), machine("a", { state: "stood" })])?.key).toBe("a");
    expect(machineToLookAt([machine("a", { diff: 0.1 }), machine("b", { diff: -0.4 })])?.key).toBe("b");
    expect(machineToLookAt([])).toBeNull();
  });
  it("sums the hours of every machine that stood", () => expect(standing([machine("a", { stood: 2 }), machine("b", { stood: 5.5 }), machine("c")])).toMatchObject({ hours: 7.5, machines: [{ key: "b" }, { key: "a" }] }));
});
