import { describe, expect, it } from "vitest";
import { barsOf, findingOf, metOf } from "./against";

const r = (label: string, actual: number | null, plan: number | null) => ({ label, actual, plan });

describe("ADR 0132: actual against plan", () => {
  it("says only what the figures show", () => {
    expect(findingOf([r("TR", 24, 23), r("LV", 0, 4), r("MB", 150, 300)])).toBe("TR met the target; LV and MB did not");
    expect(findingOf([r("A", 5, 5), r("B", 6, 5)])).toBe("Both met the target");
    expect(findingOf([r("A", 1, 5), r("B", 2, 5), r("C", 3, 5)])).toBe("None of the 3 met the target");
    expect(findingOf([r("A", 1, 5), r("B", null, 5)])).toBe("A did not meet the target; B not recorded");
    expect(findingOf([r("A", null, 5), r("B", 3, null)])).toBe("");
    expect(findingOf([r("Stops", 130, 120)], "less", "limit")).toBe("Stops went past the limit");
    expect(findingOf([r("Stops", 100, 120), r("Scrap", 6, 5)], "less", "limit")).toBe("Stops stayed within the limit; Scrap did not");
    expect(findingOf("abcdefg".split("").map((x, i) => r(x, i, 3)))).toBe("4 of 7 met the target");
  });
  it("0 made is a miss, not recorded is not judged, a plan met exactly is met", () => {
    expect([metOf(r("", 0, 4)), metOf(r("", null, 4)), metOf(r("", 4, 4)), metOf(r("", 4, 4), "less"), metOf(r("", 3, null))]).toEqual([false, null, true, true, null]);
  });
  it("every plan has one length; a bar past twice its plan is cut", () => {
    expect(barsOf([r("A", 24, 24), r("B", 12, 24)])).toEqual([{ plan: 1, actual: 1, over: false }, { plan: 1, actual: 0.5, over: false }]);
    expect(barsOf([r("A", 90, 30), r("B", 30, 30), r("C", null, 30), r("D", 5, 0)])).toEqual([{ plan: 0.5, actual: 1, over: true }, { plan: 0.5, actual: 0.5, over: false }, { plan: 0.5, actual: null, over: false }, { plan: 0, actual: null, over: false }]);
  });
});
