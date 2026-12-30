import { describe, expect, it } from "vitest";
import { onRecordedDay, madeCell, sumDays } from "./days";
import { sourceOf } from "./sources";

describe("ADR 0126: #1212 a day source over a period adds up its days", () => {
  it("adds a department's units, pieces and target, rebuilds its Made cell and Achieved", () => {
    const row = (units: number, pieces: number | null, counted: number, achieved: number, fig: string | null) =>
      ({ line: "TR", lineName: "Transformers", dept: "Cutting", stage: "Cutting", component: "Core", label: "Core Frame", units, pieces, shown: pieces ? `${units} units + ${pieces} pcs` : units, shownFormat: pieces ? "text" : "int", target: 30, counted, achieved, fig, figTitle: fig, behind: fig ? "records" : null });
    const out = sumDays(sourceOf("departments")!, [
      { day: "2026-12-15", rows: [row(20, 4, 20, 0.67, "f15")] },
      { day: "2026-12-14", rows: [row(35, null, 35, 1, "f14")] },
    ])!;
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ units: 55, pieces: 4, shown: "55 units + 4 pcs", shownFormat: "text", target: 60, counted: 55, fig: "f15" });
    expect(out[0].achieved).toBeCloseTo(55 / 60);
  });

  it("keeps a stage no day had empty, sums attendance heads and recomputes a total", () => {
    const d = sumDays(sourceOf("departments")!, [{ day: "2026-12-14", rows: [{ line: "TR", dept: "Painting", stage: "Painting", component: "Fins", label: "Fins", units: null, pieces: null, shown: null, target: 30, counted: null }] }])!;
    expect(d[0].shown).toBeNull();
    const a = sumDays(sourceOf("deptAttendance")!, [
      { day: "2026-12-14", rows: [{ area: "TR", dept: "Welding", present: 10, absent: 1, vacation: 0, total: 11 }] },
      { day: "2026-12-15", rows: [{ area: "TR", dept: "Welding", present: 9, absent: 2, vacation: 1, total: 12 }] },
    ])!;
    expect(a[0]).toMatchObject({ present: 19, absent: 3, vacation: 1, total: 23 });
  });

  it("adds what an MO's stage made, its state the latest day's", () => {
    const r = (madeDay: number, done: number) => ({ line: "TR", month: "2026-12", mo: "M1", component: "Tank", stage: "Welding", madeDay, madeNight: null, today: madeDay, done, left: 10 - done });
    const out = sumDays(sourceOf("moStages")!, [{ day: "2026-12-14", rows: [r(2, 4)] }, { day: "2026-12-15", rows: [r(3, 7)] }])!;
    expect(out[0]).toMatchObject({ madeDay: 5, madeNight: null, today: 5, done: 7, left: 3 });
  });

  it("stacks the records with their day; a state source has no rule", () => {
    const out = sumDays(sourceOf("records")!, [{ day: "2026-12-15", rows: [{ logRow: 2 }] }, { day: "2026-12-14", rows: [{ logRow: 1 }] }])!;
    expect(out).toEqual([{ onDay: "2026-12-14", logRow: 1 }, { onDay: "2026-12-15", logRow: 2 }]);
    expect(sumDays(sourceOf("mtrWeek")!, [])).toBeNull();
  });

  it("writes the Made cell as the engine does", () => {
    expect(madeCell(5, null)).toBe(5);
    expect(madeCell(1200, 3)).toBe("1,200 units + 3 pcs");
    expect(madeCell(0, 4)).toBe("4 pcs");
  });
});

describe("#1450 the day a report stands on", () => {
  it("a single day with no production is read on the recorded day its figures are of", () => {
    expect(onRecordedDay({ day: "2026-12-29", from: "2026-12-30", to: "2026-12-30", shift: "night" })).toEqual({ day: "2026-12-29", from: "2026-12-29", to: "2026-12-29", shift: "night" });
  });
  it("a recorded day and a period of several days stay as asked", () => {
    for (const a of [{ day: "2026-12-29", from: "2026-12-29", to: "2026-12-29" }, { day: "2026-12-29", from: "2026-12-28", to: "2026-12-30" }]) expect(onRecordedDay(a)).toBe(a);
  });
});
