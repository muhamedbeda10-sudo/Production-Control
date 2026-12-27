import { describe, expect, it } from "vitest";
import { chartInputOf, foldRest } from "./charts";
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

describe("a stack of more things than there are colours", () => {
  const rows = ["A", "B", "C", "D"].flatMap((s, i) => [{ d: "1", s, n: 10 - i }, ...(i > 1 ? [{ d: "2", s, n: 1 }] : [])]);
  const drawn = chartInputOf(rows, { form: "bar", title: "", x: "d", y: ["n"], labels: {}, series: "s", stacked: true }) as { series: string[]; data: Record<string, number>[] };
  it("keeps the largest and sums the rest, so a bar is still its whole", () => {
    const { series, data } = foldRest(drawn as never, 3) as typeof drawn;
    expect(series).toEqual(["A", "B", "Other"]);
    expect(data).toEqual([{ name: "1", A: 10, B: 9, Other: 15 }, { name: "2", Other: 2 }]);
  });
  it("draws the rest neutral", () => expect(seriesSlots(["Core", "Other", "Something"])).toEqual([0, -1, 1]));
  it("leaves one that fits as it is", () => expect(foldRest(drawn as never, 4)).toEqual({ series: drawn.series, data: drawn.data }));
});
