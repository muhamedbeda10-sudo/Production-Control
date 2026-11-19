import { describe, expect, it } from "vitest";
import { compareFillOrder, firstDueByMo, firstPlanMonth, groupByBomInFillOrder, inFillOrder, planMonthRank, sheetPlacement, sortInFillOrder, type SheetPlaced } from "./sheetOrder";

const order = (id: number, months: string, sheetMonth: string | null, sheetRow: number | null, extra: Partial<SheetPlaced> = {}): SheetPlaced & { mo: string } => ({
  id, mo: `MO${id}`, months, source: months.split(",")[0], family: "", sheetMonth, sheetRow, ...extra,
});
const sorted = (list: (SheetPlaced & { mo: string })[]) => [...list].sort(compareFillOrder).map((o) => o.mo);

describe("compareFillOrder", () => {
  it("follows the sheet's rows, not the MO numbers or the order they were added in", () => {
    expect(sorted([
      order(1, "November 2026", "November 2026", 9),
      order(2, "November 2026", "November 2026", 3),
      order(3, "November 2026", "November 2026", 5),
    ])).toEqual(["MO2", "MO3", "MO1"]);
  });

  it("puts an older plan month's orders first, even when carried into the newer plan", () => {
    expect(sorted([
      order(1, "November 2026", "November 2026", 2),
      order(2, "October 2026,November 2026", "October 2026", 40),
      order(3, "October 2026", "October 2026", 7),
    ])).toEqual(["MO3", "MO2", "MO1"]);
  });

  it("keeps the order a carried MO takes off its plan month when it is taken off it", () => {
    // source October, but the planner took October off: it belongs to November now
    expect(sorted([
      order(1, "November 2026", "November 2026", 5),
      order(2, "November 2026", "November 2026", 2, { source: "October 2026" }),
    ])).toEqual(["MO2", "MO1"]);
  });

  it("lists orders no sheet placed after the placed ones of their month, by when they were added", () => {
    expect(sorted([
      order(5, "October 2026", null, null),
      order(4, "October 2026", null, null),
      order(9, "October 2026", "October 2026", 30),
      order(8, "November 2026", "November 2026", 1),
    ])).toEqual(["MO9", "MO4", "MO5", "MO8"]);
  });

  it("puts an order placed by a later month's sheet after the ones its own month placed", () => {
    expect(sorted([
      order(1, "October 2026,November 2026", "November 2026", 1),
      order(2, "October 2026", "October 2026", 50),
    ])).toEqual(["MO2", "MO1"]);
  });

  it("lists the main plan before the meter boxes' plan of the same month", () => {
    expect(sorted([
      order(1, "November 2026", "November 2026", 1, { family: "MB" }),
      order(2, "November 2026", "November 2026", 8),
    ])).toEqual(["MO2", "MO1"]);
  });

  it("treats a row read from a month the order no longer carries as unplaced — and as placed again once the month is back", () => {
    const moved = order(1, "November 2026", "October 2026", 1);
    const list = [moved, order(2, "November 2026", "November 2026", 6)];
    expect(sorted(list)).toEqual(["MO2", "MO1"]);
    expect(sorted([{ ...moved, months: "October 2026,November 2026", source: "October 2026" }, order(3, "October 2026", "October 2026", 4)])).toEqual(["MO1", "MO3"]);
  });

  it("sorts a list the same way in one pass", () => {
    const list = [order(1, "November 2026", "November 2026", 9), order(2, "October 2026", null, null), order(3, "November 2026", "November 2026", 2)];
    expect(sortInFillOrder(list).map((o) => o.mo)).toEqual(sorted(list));
  });

  it("puts orders with no plan month last", () => {
    expect(sorted([
      order(1, "", null, null, { source: null }),
      order(2, "December 2026", "December 2026", 4),
    ])).toEqual(["MO2", "MO1"]);
  });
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

describe("the weekly plan first", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();

  it("puts the MO the weekly plans promised first ahead of the monthly sheet's order", () => {
    const list = [order(1, "November 2026", "November 2026", 2), order(2, "November 2026", "November 2026", 9), order(3, "October 2026", "October 2026", 1)];
    const due = new Map([["MO2", day("2026-11-05")], ["MO1", day("2026-11-12")]]);
    expect(sortInFillOrder(list, due).map((o) => o.mo)).toEqual(["MO2", "MO1", "MO3"]);
    expect(inFillOrder(["MO1", "MO3", "MO2"], list, due)).toEqual(["MO2", "MO1", "MO3"]);
    expect(compareFillOrder(list[0], list[1], due)).toBeGreaterThan(0);
  });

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
