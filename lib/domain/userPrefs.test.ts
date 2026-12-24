import { describe, it, expect } from "vitest";
import { isUserPrefKey } from "./userPrefs";

describe("isUserPrefKey", () => {
  it("keeps what the pages set under the names Hadi gives, and no other", () => {
    for (const k of ["new:table.orders-station", "new:views.orders-station", "new:zoom.table.orders-station", "new:menu.narrow"]) expect(isUserPrefKey(k)).toBe(true);
    for (const k of ["new:", "new:table.", "new:other.thing", "new:table.A b", `new:table.${"x".repeat(61)}`, "table.orders", "isAdmin"]) expect(isUserPrefKey(k)).toBe(false);
  });
});
