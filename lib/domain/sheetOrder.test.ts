import { describe, expect, it } from "vitest";
import { firstPlanMonth, groupByBomInFillOrder, planMonthRank } from "./sheetOrder";

describe("groupByBomInFillOrder", () => {
  it("keeps the groups in the rows' order and each group's MOs in the sheet's", () => {
    const sheet = [{ bom: "B1", mo: "A" }, { bom: "B2", mo: "X" }, { bom: "B1", mo: "B" }, { bom: "B1", mo: "C" }];
    const headSorted = [sheet[1], sheet[3], sheet[0], sheet[2]];
    expect(groupByBomInFillOrder(headSorted, sheet).map(([bom, ms]) => [bom, ms.map((m) => m.mo)])).toEqual([["B2", ["X"]], ["B1", ["A", "B", "C"]]]);
  });
});

describe("groupByBomInFillOrder by plan month (Beda 09-12 17:08: a group row never sums two months)", () => {
  const sheet = [
    { bom: "B1", mo: "A", months: ["December 2026"] }, { bom: "B2", mo: "X", months: ["December 2026"] },
    { bom: "B1", mo: "B", months: ["November 2026"] }, { bom: "B1", mo: "C", months: ["December 2026"] },
    { bom: "B1", mo: "D", months: ["November 2026"] },
  ];
  const monthOf = (r: { months: string[] }) => r.months[0] ?? "";
  it("splits a BOM over two months into one group per month, the older month first, each in the sheet's order", () => {
    const got = groupByBomInFillOrder(sheet, sheet, monthOf);
    expect(got.map(([bom, ms, key, month]) => [bom, ms.map((m) => m.mo), key, month])).toEqual([
      ["B1", ["B", "D"], "B1|November 2026", "November 2026"],
      ["B1", ["A", "C"], "B1|December 2026", "December 2026"],
      ["B2", ["X"], "B2|December 2026", "December 2026"],
    ]);
  });
  it("keeps every MO once: the split groups hold exactly the rows of the unsplit group", () => {
    const split = groupByBomInFillOrder(sheet, sheet, monthOf).filter(([bom]) => bom === "B1").flatMap(([, ms]) => ms.map((m) => m.mo)).sort();
    const whole = groupByBomInFillOrder(sheet, sheet).find(([bom]) => bom === "B1")![1].map((m) => m.mo).sort();
    expect(split).toEqual(whole);
  });
  it("without a month reader it groups by BOM alone, the key the BOM", () => {
    expect(groupByBomInFillOrder(sheet, sheet).map(([bom, , key]) => [bom, key])).toEqual([["B1", "B1"], ["B2", "B2"]]);
  });
});

describe("plan months", () => {
  it("ranks a month label in time, named or numbered", () => {
    expect(planMonthRank("October 2026")).toBe(202610);
    expect(planMonthRank("September 2026")).toBeLessThan(planMonthRank("October 2026"));
    expect(planMonthRank("not a month")).toBe(Infinity);
  });

  it("gives a carried order the plan that first brought it", () => {
    expect(firstPlanMonth({ months: "October 2026,September 2026" })).toBe("September 2026");
    expect(firstPlanMonth({ source: "October 2026", months: "September 2026,October 2026" })).toBe("October 2026");
    expect(firstPlanMonth({ months: "" })).toBeNull();
  });
});
