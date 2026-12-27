import { describe, expect, it } from "vitest";
import { DAYS_KEPT, walk, type FlowItem, type Standing } from "./finishFlow";

const item = (key: string, plan: number, cut: number, weld: number, standing: Standing = 1, rank = 1, pace = { cut: 4, weld: 2 }): FlowItem =>
  ({ key, standing, rank, plan, stations: [{ stage: "Cutting", done: cut, perDay: pace.cut }, { stage: "Welding", done: weld, perDay: pace.weld }] });

describe("R035: the open work walked through its stations", () => {
  it("a unit goes through one station a day, and the station it waits its turn at sets the day", () => {
    // 4 units, none cut: cut on day 1, welded 2 on day 2 and 2 on day 3
    const e = walk([item("a", 4, 0, 0)]).get("a")!;
    expect(e).toMatchObject({ days: 3, at: "Welding" });
    expect(e.made.slice(0, 4)).toEqual([0, 2, 4, 4]);
    expect(e.made).toHaveLength(DAYS_KEPT);
  });
  it("what is being worked on goes first, then what has begun, whatever the plan's order", () => {
    // 2 to weld on the order being worked on, 4 on the one begun, 4 to cut and weld on the one the plan has first
    const got = walk([item("new", 4, 0, 0, 2, 1), item("begun", 4, 4, 0, 1, 2), item("now", 4, 4, 2, 0, 3)]);
    expect(["now", "begun", "new"].map((k) => got.get(k)!.days)).toEqual([1, 3, 5]);
  });
  it("of the same standing the one with the least left goes first, then the plan's order", () => {
    const got = walk([item("large", 6, 6, 0, 0, 1), item("small", 2, 2, 0, 0, 2)]);
    expect([got.get("small")!.days, got.get("large")!.days]).toEqual([1, 4]);
    const even = walk([item("second", 2, 2, 0, 0, 2), item("first", 2, 2, 0, 0, 1)]);
    expect([even.get("first")!.days, even.get("second")!.days]).toEqual([1, 2]);
  });
  it("a station free of the first order's work takes the next one's the same day", () => {
    // nothing of the first is ready to weld on day 1: the second is welded instead
    const got = walk([item("first", 2, 0, 0, 0), item("second", 2, 2, 0, 1)]);
    expect([got.get("first")!.days, got.get("second")!.days]).toEqual([2, 1]);
  });
  it("a pace of part of a unit adds up over the days, and an end far off is still an end", () => {
    expect(walk([item("a", 1, 1, 0, 0, 1, { cut: 1, weld: 0.3 })]).get("a")!.days).toBe(4);
    expect(walk([item("a", 1, 1, 0, 0, 1, { cut: 1, weld: 1e-9 })]).get("a")!.days).toBeGreaterThan(1000);
  });
});
