import { describe, expect, it } from "vitest";
import { firstDueByMo, firstPlanMonth, groupByBomInFillOrder, inFillOrder, planMonthRank, sheetPlacement, sortInFillOrder, type SheetPlaced } from "./sheetOrder";

const order = (id: number, months: string, sheetMonth: string | null, sheetRow: number | null, extra: Partial<SheetPlaced> = {}): SheetPlaced & { mo: string } => ({
  id, mo: `MO${id}`, months, source: months.split(",")[0], family: "", sheetMonth, sheetRow, ...extra,
});

describe("sheetPlacement", () => {
  it("places an order no sheet placed yet", () => {
    expect(sheetPlacement({ sheetMonth: null, sheetRow: null }, "November 2026", 12)).toEqual({ sheetMonth: "November 2026", sheetRow: 12 });
  });

  it("moves an order to its new row when the same month's sheet is revised", () => {
    const nov = { months: "November 2026" };
    expect(sheetPlacement({ ...nov, sheetMonth: "November 2026", sheetRow: 12 }, "November 2026", 4)).toEqual({ sheetMonth: "November 2026", sheetRow: 4 });
    expect(sheetPlacement({ ...nov, sheetMonth: "November 2026", sheetRow: 4 }, "November 2026", 4)).toBeNull();
  });

  it("never moves an order when a later month's sheet carries it", () => {
    expect(sheetPlacement({ months: "October 2026,November 2026", sheetMonth: "October 2026", sheetRow: 40 }, "November 2026", 2)).toBeNull();
  });

  it("places again an order whose sheet's month was taken off it", () => {
    expect(sheetPlacement({ months: "November 2026", sheetMonth: "October 2026", sheetRow: 40 }, "November 2026", 2)).toEqual({ sheetMonth: "November 2026", sheetRow: 2 });
  });

  it("lets an older month's sheet take the order back to its place there", () => {
    expect(sheetPlacement({ months: "November 2026,October 2026", sheetMonth: "November 2026", sheetRow: 2 }, "October 2026", 40)).toEqual({ sheetMonth: "October 2026", sheetRow: 40 });
  });
});

describe("inFillOrder", () => {
  it("puts a group's MOs in the sheet's order, whatever order they came in", () => {
    const orders = [order(1, "November 2026", "November 2026", 9), order(2, "October 2026", "October 2026", 30), order(3, "November 2026", "November 2026", 2)];
    expect(inFillOrder(["MO1", "MO3", "MO2"], orders)).toEqual(["MO2", "MO3", "MO1"]);
  });

  it("keeps an MO the registry does not hold after the rest, in its given place", () => {
    const orders = [order(1, "November 2026", "November 2026", 9), order(2, "November 2026", "November 2026", 1)];
    expect(inFillOrder(["GHOST-B", "MO1", "GHOST-A", "MO2"], orders)).toEqual(["MO2", "MO1", "GHOST-B", "GHOST-A"]);
  });
});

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

describe("the weekly plan first", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();

  it("keeps the monthly sheet's order between MOs promised on the same day, and without a weekly plan", () => {
    const list = [order(1, "November 2026", "November 2026", 9), order(2, "November 2026", "November 2026", 3)];
    const same = new Map([["MO1", day("2026-11-05")], ["MO2", day("2026-11-05")]]);
    expect(sortInFillOrder(list, same).map((o) => o.mo)).toEqual(["MO2", "MO1"]);
    expect(sortInFillOrder(list).map((o) => o.mo)).toEqual(["MO2", "MO1"]);
  });

  it("reads each MO's FIRST promise across every weekly plan", () => {
    const due = firstDueByMo([
      { mo: "A", ovenDate: new Date("2026-11-12T00:00:00Z") },
      { mo: "A", ovenDate: new Date("2026-11-05T00:00:00Z") },
      { mo: "B", ovenDate: null },
    ]);
    expect(due.get("A")).toBe(day("2026-11-05"));
    expect(due.has("B")).toBe(false);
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
