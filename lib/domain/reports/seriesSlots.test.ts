import { describe, expect, it } from "vitest";
import { chartInputOf } from "./charts";
import { inSlotOrder, seriesSlots } from "./seriesSlots";

describe("a series' colour follows what it names", () => {
  it("is the same whichever came first, and by the plans' key or the full name", () => {
    expect(seriesSlots(["Core", "Tank"])).toEqual([0, 2]);
    expect(seriesSlots(["Tank", "Core"])).toEqual([2, 0]);
    expect(seriesSlots(["Main doors", "BODY"])).toEqual([1, 0]);
    expect(seriesSlots(["Night"])).toEqual([1]);
    expect(seriesSlots(["Night", "Day"])).toEqual([1, 0]);
  });
  it("gives no two series of a chart one colour", () => {
    const punch = ["Inner top door assy", "Skid", "Box assy", "Case", "Inner bottom door assy", "Insulation cover"];
    expect(new Set(seriesSlots(punch)).size).toBe(punch.length);
    expect(seriesSlots(["Core", "Box assy", "Something new"])).toEqual([0, 1, 2]);
  });
  it("leaves a chart of other names as it was", () => {
    expect(seriesSlots(["Made", "Target", "Left"])).toEqual([0, 1, 2]);
    expect(inSlotOrder(["Rework", "Repair"])).toEqual(["Rework", "Repair"]);
  });
  it("stacks the parts in the colours' order", () => {
    const rows = [{ day: "1", part: "Tank", n: 3 }, { day: "1", part: "Core", n: 2 }, { day: "2", part: "Other thing", n: 1 }];
    const input = chartInputOf(rows, { form: "bar", title: "", x: "day", y: ["n"], labels: {}, series: "part", stacked: true });
    expect(input.series).toEqual(["Core", "Tank", "Other thing"]);
  });
});
