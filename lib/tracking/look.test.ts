import { describe, expect, it } from "vitest";
import type { NeedRow } from "./orderNeeds";
import { addedByDay, orderWords, roadOf, roadWords, ROAD_ROWS, usualWords } from "./look";

const row = (name: string, need: number, done: number[], at = (["Cut", "Weld", "Paint"] as const)): NeedRow => {
  const stages = at.slice(0, done.length).map((stage, i) => ({ stage, done: done[i] }));
  return { key: name, name, need, stages, holds: stages.find((s) => s.done < need)?.stage ?? null, left: Math.max(0, need - done.at(-1)!), words: "", parts: [] };
};

describe("an order's way through its stations", () => {
  it("puts the component that holds it first and marks where", () => {
    const road = roadOf([row("Cover", 10, [10, 10, 10]), row("Tank", 10, [10, 4, 2])])!;
    expect(road.stages).toEqual(["Cut", "Weld", "Paint"]);
    expect(road.rows.map((r) => [r.name, r.worst])).toEqual([["Tank", true], ["Cover", false]]);
    expect(road.rows[0].cells.map((c) => c?.holds)).toEqual([false, true, false]);
  });
  it("never draws more done than is needed, and leaves out a stage a component does not have", () => {
    const road = roadOf([row("Tank", 10, [14, 10, 10]), { ...row("Rod", 10, [3]), stages: [{ stage: "Paint", done: 3 }], holds: "Paint" }])!;
    expect(road.rows.find((r) => r.name === "Tank")!.cells[0]).toEqual({ done: 10, need: 10, holds: false });
    expect(road.rows.find((r) => r.name === "Rod")!.cells.slice(0, 2)).toEqual([null, null]);
  });
  it("counts the components it has no room for", () => {
    expect(roadOf(Array.from({ length: ROAD_ROWS + 2 }, (_, i) => row(`C${i}`, 5, [1])))!.more).toBe(2);
    expect(roadOf([])).toBeUndefined();
  });
});

describe("what a look says first", () => {
  it("an order: what is left, how late, what holds it", () => {
    const w = orderWords({ ordered: 10, left: 8 }, [row("Tank", 10, [10, 4, 2])], {}, 3);
    expect(w).toMatchObject({ lead: "8 of 10 still to finish, 3 days late", tone: "danger", expected: null });
    expect(w.holds).toMatch(/^Tank: /);
  });
  it("an order is expected on its last component's day, and on no day when one has no pace", () => {
    const rows = [row("Tank", 10, [2]), row("Cover", 10, [4])], day = (d: string | null) => ({ day: d, lateBy: null, at: null, byTarget: false });
    expect(orderWords({ ordered: 10, left: 8 }, rows, { Tank: day("2026-12-30"), Cover: day("2026-12-28") }, null).expected).toBe("2026-12-30");
    expect(orderWords({ ordered: 10, left: 8 }, rows, { Tank: day("2026-12-30"), Cover: day(null) }, null).expected).toBeNull();
    expect(orderWords({ ordered: 10, left: 0 }, [], {}, null)).toMatchObject({ lead: "All 10 finished", tone: "success", expected: null });
  });
  it("a machine against its usual day", () => {
    expect(usualWords(40, 100)).toEqual({ lead: "40 pieces that day, 40% of a usual 100", tone: "danger" });
    expect(usualWords(120, 100).tone).toBe("success");
    expect(usualWords(null, 100).lead).toBe("Nothing written that day");
    expect(usualWords(5, null).lead).toMatch(/Too few/);
  });
  it("a line's plan of the month", () => {
    const r = { line: "TR" as const, month: "December 2026", planned: 100, done: 60, left: 40, workDays: 4, state: "short" as const, pace: 5, needs: 10, end: 80 };
    expect(roadWords(r)).toEqual({ lead: "40 left in 4 working days: needs 10 a day, makes 5", tone: "danger" });
    expect(roadWords({ ...r, left: 0, state: "finished" }).tone).toBe("success");
    expect(roadWords({ ...r, needs: null, workDays: 0 }).lead).toBe("40 left and no working day of the month");
  });
});

it("a day's own units are what it added to those done to date, never under zero", () => {
  expect(addedByDay([{ day: "1", done: 5 }, { day: "2", done: 9 }, { day: "3", done: 8 }])).toEqual([{ day: "2", n: 4 }, { day: "3", n: 0 }]);
});
