import { describe, expect, it } from "vitest";
import { tableKey } from "./columnOrder";
import { clampWidth, MAX_COL_PX, MIN_COL_PX, pageHasWidths, widthPref, widthsFor, widthsFromPrefs, withoutWidths, withWidths, type WidthStore } from "./columnWidths";

const cols = ["Day", "Stage", "Parts #", "Qty"];
const key = tableKey("/records", cols);

describe("columnWidths", () => {
  it("keeps a width within the bounds", () => {
    expect(clampWidth(3)).toBe(MIN_COL_PX);
    expect(clampWidth(99999)).toBe(MAX_COL_PX);
    expect(clampWidth(80.6)).toBe(81);
  });

  it("reads back what it saves, and leaves the malformed out", () => {
    const { store } = withWidths({}, key, cols, { "Parts #": 60 });
    const p = widthPref(key, store[key]);
    expect(p.key).toBe(`tables:width:${key}`);
    expect(widthsFromPrefs([p, { key: "tables:width:/x|1", value: "nope" }, { key: "tables:order:/x|1", value: p.value }])).toEqual(store);
  });

  it("gives a column its width in every shape of the table on the page", () => {
    let store: WidthStore = withWidths({}, key, cols, { "Parts #": 60, Qty: 50 }).store;
    // a filter adds a column: the others keep their widths
    const wider = [...cols, "Machine"];
    const k2 = tableKey("/records", wider);
    expect(widthsFor(store, k2, wider)).toEqual({ "Parts #": 60, Qty: 50 });
    // set there, it reaches the first shape too
    const r = withWidths(store, k2, wider, { Qty: 70, Machine: 120 });
    store = r.store;
    expect(r.changed.sort()).toEqual([k2, key].sort());
    expect(widthsFor(store, key, cols)).toEqual({ "Parts #": 60, Qty: 70 });
    // another page's table is another table
    expect(widthsFor(store, tableKey("/trace", cols), cols)).toEqual({});
    expect(pageHasWidths(store, "/records")).toBe(true);
    expect(pageHasWidths(store, "/trace")).toBe(false);
  });

  it("takes a column's width off, and every width with Reset", () => {
    const a = withWidths({}, key, cols, { "Parts #": 60, Qty: 50 }).store;
    const b = withWidths(a, key, cols, { Qty: null }).store;
    expect(widthsFor(b, key, cols)).toEqual({ "Parts #": 60 });
    const c = withWidths(b, key, cols, { "Parts #": null });
    expect(c.store).toEqual({});
    expect(widthPref(key, c.store[key]).value).toBe("");
    const r = withoutWidths(a, key, cols);
    expect(r.store).toEqual({});
    expect(r.changed).toEqual([key]);
  });
});
