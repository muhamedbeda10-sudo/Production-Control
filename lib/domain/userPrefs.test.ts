import { describe, it, expect } from "vitest";
import { cardsShown, isUserPrefKey, sizesOf, USUAL_SIZES } from "./userPrefs";

describe("isUserPrefKey", () => {
  it("keeps what the pages set under the names Hadi gives, and no other", () => {
    for (const k of ["new:table.orders-station", "new:views.orders-station", "new:zoom.table.orders-station", "new:menu.narrow", "new:panel.today", "new:sizes", "new:cards", "new:speaks", "new:view.orders.now", "new:view.records.attendance"]) expect(isUserPrefKey(k)).toBe(true);
    for (const k of ["new:", "new:table.", "new:other.thing", "new:sizes.x", "new:panel.", "new:table.A b", `new:table.${"x".repeat(61)}`, "table.orders", "isAdmin"]) expect(isUserPrefKey(k)).toBe(false);
  });
});

it("a kept size that is no longer offered reads as the usual one", () => {
  expect(sizesOf({ text: "large", density: "comfortable" })).toEqual({ text: "large", density: "comfortable" });
  expect(sizesOf({ text: "huge", density: "board" })).toEqual(USUAL_SIZES);
  for (const odd of [undefined, null, "large", 3]) expect(sizesOf(odd)).toEqual(USUAL_SIZES);
});

it("the cards are shown until they are turned off", () => {
  expect(cardsShown(false)).toBe(false);
  for (const on of [undefined, null, true, "off"]) expect(cardsShown(on)).toBe(true);
});
