import { describe, it, expect } from "vitest";
import { LV_TRACKER_PREF_KEYS, TRACKER_PREF_KEYS, USER_PREF_MAX, isUserPrefKey, userPrefMax } from "./userPrefs";

describe("isUserPrefKey", () => {
  it("accepts only the settings an account keeps", () => {
    for (const k of [...TRACKER_PREF_KEYS, ...LV_TRACKER_PREF_KEYS]) expect(isUserPrefKey(k)).toBe(true);
    expect(isUserPrefKey("lvtracker:collapsed")).toBe(true); // the parts folded to Made % (#619)
    // the Columns ▾ menu's component and stage hiding is gone
    expect(isUserPrefKey("tracker:hiddenItems")).toBe(false);
    expect(isUserPrefKey("lvtracker:hiddenStages")).toBe(false);
    expect(isUserPrefKey("tracker:open")).toBe(false);
    expect(isUserPrefKey("material:filters")).toBe(false);
    expect(isUserPrefKey("isAdmin")).toBe(false);
  });
});

describe("a table's column order", () => {
  it("is kept one setting a table, under its key", () => {
    expect(isUserPrefKey("tables:order:/tracker|1abc")).toBe(true);
    expect(isUserPrefKey("tables:order:no-key")).toBe(false);
    expect(isUserPrefKey(`tables:order:/${"x".repeat(300)}|1`)).toBe(false);
    expect(isUserPrefKey("tables:order:/a|1\n")).toBe(false);
  });
  it("may hold more than a short setting", () => {
    expect(userPrefMax("tracker:cols")).toBe(USER_PREF_MAX);
    expect(userPrefMax("tables:order:/tracker|1abc")).toBeGreaterThan(USER_PREF_MAX);
  });
});

describe("what is set on a page under /new", () => {
  it("is kept under the names Hadi gives, and no other", () => {
    for (const k of ["new:table.orders-station", "new:views.orders-station", "new:zoom.table.orders-station", "new:menu.narrow"]) expect(isUserPrefKey(k)).toBe(true);
    for (const k of ["new:", "new:table.", "new:other.thing", "new:table.A b", `new:table.${"x".repeat(61)}`, "table.orders"]) expect(isUserPrefKey(k)).toBe(false);
    expect(userPrefMax("new:views.orders-station")).toBeGreaterThan(USER_PREF_MAX);
  });
});
