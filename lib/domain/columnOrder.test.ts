import { describe, expect, it } from "vitest";
import {
  cellStarts, columnKeys, isIdentity, mergeOrder, moveColumn, nearestValidMove, normalizePath, orderPref, ordersFromPrefs, orderValid, hiddenColumns, withHidden,
  pageHasOrders, pinLocked, savedOrderFor, hiddenFor, renameColumns, sameTable, spreadHidden, tableKey, TABLE_KEY_MAX, withOrder,
} from "./columnOrder";

describe("columnKeys", () => {
  it("names each column by its head, a blank head by its place, a repeated one by its count", () => {
    expect(columnKeys(["MO", " Qty  kg ", "", "Qty kg", "MO"])).toEqual(["MO", "Qty kg", "#3", "Qty kg~2", "MO~2"]);
  });
});

describe("tableKey / normalizePath", () => {
  it("drops record ids from the page", () => {
    expect(normalizePath("/orders/1234/")).toBe("/orders/:id");
    expect(normalizePath("/trace/3f2a9c1e-77b0-4c4f-9a1e-0f5b1c2d3e4f")).toBe("/trace/:id");
    expect(normalizePath("/floor/cut")).toBe("/floor/cut");
    expect(normalizePath("/")).toBe("/");
  });
  it("is the same for the same columns in any order, on the same page", () => {
    expect(tableKey("/orders/1", ["MO", "Qty"])).toBe(tableKey("/orders/2", ["Qty", "MO"]));
    expect(tableKey("/orders/1", ["MO", "Qty"])).not.toBe(tableKey("/tracker", ["MO", "Qty"]));
    expect(tableKey("/a", ["MO", "Qty"])).not.toBe(tableKey("/a", ["MO", "Qty", "BOM"]));
  });
});

describe("mergeOrder", () => {
  const keys = ["MO", "BOM", "Qty", "Left"];
  it("reads the saved order", () => {
    expect(mergeOrder(["Left", "MO", "Qty", "BOM"], keys)).toEqual([3, 0, 2, 1]);
  });
  it("puts a column the saved order does not know after the one it follows", () => {
    expect(mergeOrder(["Qty", "MO", "Left"], keys)).toEqual([2, 0, 1, 3]);
    expect(mergeOrder(["Left", "Qty"], ["MO", "Qty", "Left"])).toEqual([0, 2, 1]);
  });
  it("leaves out saved columns the table no longer has, and repeats", () => {
    expect(mergeOrder(["Gone", "BOM", "BOM", "MO"], keys)).toEqual([1, 2, 3, 0]);
  });
  it("is the table's own order when nothing is saved", () => {
    expect(isIdentity(mergeOrder([], keys))).toBe(true);
  });
});

describe("pinLocked", () => {
  it("keeps locked columns at their own places", () => {
    expect(pinLocked([2, 0, 3, 1], new Set([0]))).toEqual([0, 2, 3, 1]);
    expect(pinLocked([3, 2, 1, 0], new Set([0, 1]))).toEqual([0, 1, 3, 2]);
  });
});

describe("moveColumn", () => {
  it("moves a column before a place, or to the end", () => {
    expect(moveColumn([0, 1, 2, 3], 0, 2)).toEqual([1, 0, 2, 3]);
    expect(moveColumn([0, 1, 2, 3], 3, 0)).toEqual([3, 0, 1, 2]);
    expect(moveColumn([0, 1, 2, 3], 1, 4)).toEqual([0, 2, 3, 1]);
  });
});

describe("orderValid", () => {
  it("keeps a merged cell's columns side by side", () => {
    const spans = [{ start: 0, len: 3 }];
    expect(orderValid([4, 0, 1, 2, 3], spans)).toBe(true);
    expect(orderValid([2, 1, 0, 3, 4], spans)).toBe(true);
    expect(orderValid([0, 2, 3, 4, 1], spans)).toBe(false);
  });
  it("refuses an order that moves a locked column", () => {
    expect(orderValid([1, 0, 2], [], new Set([0]))).toBe(false);
    expect(orderValid([0, 2, 1], [], new Set([0]))).toBe(true);
  });
});

describe("nearestValidMove", () => {
  const spans = [{ start: 1, len: 2 }]; // columns 1 and 2 under one band
  it("steps past a place that would split a merged cell", () => {
    // column 3 moving left lands before the band, not inside it
    expect(nearestValidMove([0, 1, 2, 3], 3, 2, spans, new Set(), -1)).toEqual([0, 3, 1, 2]);
  });
  it("has nowhere to go past a locked column", () => {
    expect(nearestValidMove([0, 1, 2], 1, 0, [], new Set([0]), -1)).toBeNull();
  });
  it("moves within a band", () => {
    expect(nearestValidMove([0, 1, 2, 3], 2, 1, spans, new Set(), -1)).toEqual([0, 2, 1, 3]);
  });
});

describe("cellStarts", () => {
  it("places cells after the ones reaching down from above", () => {
    // row 0: A (2 rows tall), B (2 wide); row 1: C, D under B
    expect(cellStarts([[[1, 2], [2, 1]], [[1, 1], [1, 1]]])).toEqual([[0, 1], [1, 2]]);
  });
  it("handles a tall cell in the middle", () => {
    expect(cellStarts([[[1, 1], [1, 3], [1, 1]], [[1, 1], [1, 1]], [[1, 1], [1, 1]]])).toEqual([[0, 1, 2], [0, 2], [0, 2]]);
  });
});

describe("the saved settings", () => {
  it("reads back what it saved, one setting a table, and nothing malformed", () => {
    const a = orderPref("/a|x", { o: ["B", "A"], h: ["A"] });
    expect(a.key).toBe("tables:order:/a|x");
    expect(ordersFromPrefs([a])).toEqual({ "/a|x": { o: ["B", "A"], h: ["A"] } });
    // an order saved alone, as a list
    expect(ordersFromPrefs([{ key: "tables:order:/a|x", value: JSON.stringify(["B", "A"]) }])).toEqual({ "/a|x": { o: ["B", "A"], h: [] } });
    expect(ordersFromPrefs([
      { key: "tables:order:/a|y", value: "not json" },
      { key: "tables:order:/a|z", value: JSON.stringify([1, "a", "b"]) },
      { key: "tables:order:nopipe", value: JSON.stringify(["a", "b"]) },
      { key: "tracker:cols", value: JSON.stringify(["a", "b"]) },
      { key: "tables:order:/a|w", value: JSON.stringify({ o: ["a", "b"], h: "a" }) },
    ])).toEqual({ "/a|z": { o: ["a", "b"], h: [] }, "/a|w": { o: ["a", "b"], h: [] } });
  });
  it("is empty for a table back in its own order", () => {
    expect(orderPref("/a|x", undefined).value).toBe("");
    expect(ordersFromPrefs([orderPref("/a|x", undefined)])).toEqual({});
    expect(withOrder({ "/a|x": { o: ["B", "A"], h: [] } }, "/a|x", null)).toEqual({});
  });
  it("keeps a long page's key within its size", () => {
    expect(tableKey(`/${"p".repeat(400)}`, ["A", "B"]).length).toBeLessThanOrEqual(TABLE_KEY_MAX);
  });
});

const L = (o: string[], h: string[] = []) => ({ o, h });

describe("savedOrderFor", () => {
  const keys = ["MO", "BOM", "Qty", "Left"];
  const key = tableKey("/t", keys);
  it("finds the table's own order", () => {
    expect(savedOrderFor({ [key]: L(["Qty", "MO"]) }, key, keys)).toEqual(L(["Qty", "MO"]));
  });
  it("falls back to the same page's table sharing most of its columns", () => {
    const other = tableKey("/t", ["MO", "BOM", "Qty"]);
    expect(savedOrderFor({ [other]: L(["Qty", "BOM", "MO"]) }, key, keys)).toEqual(L(["Qty", "BOM", "MO"]));
    expect(savedOrderFor({ [tableKey("/u", ["MO", "BOM", "Qty"])]: L(["Qty", "BOM", "MO"]) }, key, keys)).toBeNull();
    expect(savedOrderFor({ [tableKey("/t", ["MO", "X", "Y", "Z", "W"])]: L(["X", "MO"]) }, key, keys)).toBeNull();
  });
  it("says whether a page has any", () => {
    expect(pageHasOrders({ [key]: L(["Qty", "MO"]) }, "/t")).toBe(true);
    expect(pageHasOrders({ [key]: L(["Qty", "MO"]) }, "/u")).toBe(false);
  });
});

describe("hidden columns", () => {
  it("are read by name", () => {
    expect([...hiddenColumns(L(["A", "B", "C"], ["C", "Gone"]), ["A", "B", "C"])]).toEqual([2]);
    expect(hiddenColumns(null, ["A", "B"]).size).toBe(0);
  });
  it("hide and show, never a locked column nor every column", () => {
    expect([...withHidden(new Set([1]), [2], true, new Set(), 4)!]).toEqual([1, 2]);
    expect([...withHidden(new Set([1, 2]), [1], false, new Set(), 4)!]).toEqual([2]);
    expect(withHidden(new Set(), [0], true, new Set([0]), 4)).toBeNull();
    expect(withHidden(new Set([0, 1]), [2], true, new Set(), 3)).toBeNull();
  });
});

describe("a hidden column in every shape of its table", () => {
  const cut = ["BOM", "Required", "CF:Cut", "CF:closeout", "TC:Cut", "TC:closeout", "Status"];
  const weld = ["BOM", "Required", "CF:Welding", "CF:closeout", "TC:Welding", "TC:closeout", "Status"];
  const all = ["BOM", "Required", "CF:Cut", "CF:Welding", "CF:closeout", "CF:Delivered", "TC:Cut", "TC:Welding", "TC:Painting", "TC:closeout", "TC:Delivered", "Achv.", "Status"];
  const kCut = tableKey("/tracker", cut);
  const kWeld = tableKey("/tracker", weld);
  const kAll = tableKey("/tracker", all);
  const saved = { [kCut]: { o: cut, h: ["CF:closeout", "TC:closeout"] } };

  it("tells one table in two shapes from another table", () => {
    expect(sameTable(cut, all)).toBe(true);
    expect(sameTable(cut, weld)).toBe(true);
    expect(sameTable(["Name", "Status", "Phone", "Role"], all)).toBe(false);
    expect(sameTable(["Status"], ["Status"])).toBe(false);
  });

  it("hides it where the table has no layout of its own, on the same page only", () => {
    expect(hiddenFor(saved, kWeld, weld)).toEqual(["CF:closeout", "TC:closeout"]);
    expect(hiddenFor(saved, kAll, all)).toEqual(["CF:closeout", "TC:closeout"]);
    expect(hiddenFor(saved, tableKey("/closeout", all), all)).toEqual([]);
    expect(hiddenFor({ ...saved, [kAll]: { o: all, h: [] } }, kAll, all)).toEqual([]);
  });

  it("hides and shows it in the other shapes when it is hidden or shown in one", () => {
    const orders = { ...saved, [kAll]: { o: all, h: ["Achv."] }, [tableKey("/closeout", all)]: { o: all, h: [] } };
    const hid = spreadHidden(orders, kWeld, weld, ["Status", "CF:Welding"], ["CF:closeout"]);
    expect(hid.orders[kCut].h).toEqual(["TC:closeout", "Status"]); // no CF:Welding there to hide
    expect(hid.orders[kAll].h).toEqual(["Achv.", "Status", "CF:Welding"]);
    expect(hid.changed.sort()).toEqual([kCut, kAll].sort());
    expect(hid.orders[tableKey("/closeout", all)].h).toEqual([]);
    expect(spreadHidden(orders, kWeld, weld, [], ["Fins"]).changed).toEqual([]);
  });

  it("renames the columns a layout knew by their heads' text", () => {
    const old = { [tableKey("/tracker", ["BOM", "Fab", "Close-out", "Fab~2", "Close-out~2", "Status"])]: { o: ["BOM", "Fab", "Close-out", "Fab~2", "Close-out~2", "Status"], h: ["Close-out", "Close-out~2"] } };
    const now = ["BOM", "CF:Cut", "CF:closeout", "TC:Cut", "TC:closeout", "Status"];
    const r = renameColumns(old, tableKey("/tracker", now), ["BOM", "Fab", "Close-out", "Fab~2", "Close-out~2", "Status"], now);
    expect(Object.values(r.orders)[0]).toEqual({ o: now, h: ["CF:closeout", "TC:closeout"] });
    expect(r.changed).toHaveLength(1);
    expect(renameColumns(r.orders, tableKey("/tracker", now), ["BOM", "Fab", "Close-out", "Fab~2", "Close-out~2", "Status"], now).changed).toEqual([]);
    expect(renameColumns(old, tableKey("/closeout", now), ["BOM", "Fab", "Close-out", "Fab~2", "Close-out~2", "Status"], now).changed).toEqual([]);
    // another table on the page that only shares a head's word keeps its names
    const lv = { [tableKey("/tracker", ["MO", "Product", "Punch", "Bend", "Close-out", "Left"])]: { o: ["MO", "Product", "Punch", "Bend", "Close-out", "Left"], h: ["Close-out"] } };
    expect(renameColumns(lv, tableKey("/tracker", now), ["BOM", "Fab", "Close-out", "Fab~2", "Close-out~2", "Status"], now).changed).toEqual([]);
  });
});
