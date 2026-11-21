import { describe, it, expect } from "vitest";
import { inHouseCeiling, owedAcrossDays, promiseCeiling, promiseStart } from "@/lib/domain/planPromises";

describe("promiseCeiling", () => {
  it("is the order's quantity", () => {
    expect(promiseCeiling({ planQty: 2 }, "CB")).toBe(2);
  });
  it("does not cap what it cannot know", () => {
    expect(promiseCeiling(null, "CB")).toBe(Infinity); // not in the registry
    expect(promiseCeiling({ planQty: 0 }, "CB")).toBe(Infinity); // no quantity on it
  });
  it("leaves an N/A component alone — it is already out of the work owed", () => {
    expect(promiseCeiling({ planQty: 2, excludedItems: "CB,TN" }, "CB")).toBe(Infinity);
    expect(promiseCeiling({ planQty: 2, excludedItems: "CB,TN" }, "TC")).toBe(2);
  });
});

describe("owedAcrossDays", () => {
  it("owes the order's quantity once, earliest promise first", () => {
    expect(owedAcrossDays([2, 2], 2)).toEqual([2, 0]);
  });
  it("splits a day that partly repeats and partly adds", () => {
    expect(owedAcrossDays([3, 4], 5)).toEqual([3, 2]);
  });
  it("leaves a genuine split alone", () => {
    expect(owedAcrossDays([15, 13], 28)).toEqual([15, 13]);
  });
  it("does nothing without a ceiling", () => {
    expect(owedAcrossDays([2, 2], Infinity)).toEqual([2, 2]);
  });
});

describe("promiseCeiling with outsourced pieces", () => {
  it("stays the whole order: the weekly tracker counts the bought-out pieces as made against it", () => {
    const order = { planQty: 10, ospTN: 4 };
    expect(promiseCeiling(order, "TN")).toBe(10);
  });
});

describe("inHouseCeiling", () => {
  it("owes only the in-house share — the bought-out pieces are never made here", () => {
    expect(inHouseCeiling({ planQty: 10, ospTN: 4 }, "TN")).toBe(6);
    expect(inHouseCeiling({ planQty: 10, ospTN: 4 }, "TC")).toBe(10);
    expect(inHouseCeiling({ planQty: 10, ospTN: 4 }, "tn")).toBe(6);
  });
  it("never goes below zero when the outsourced count exceeds the order", () => {
    expect(inHouseCeiling({ planQty: 3, ospCF: 5 }, "CF")).toBe(0);
  });
  it("ignores a negative or missing outsourced count", () => {
    expect(inHouseCeiling({ planQty: 3, ospCB: -2 }, "CB")).toBe(3);
    expect(inHouseCeiling({ planQty: 3, ospCB: null }, "CB")).toBe(3);
  });
  it("applies no ceiling where the order gives none", () => {
    expect(inHouseCeiling(null, "TN")).toBe(Infinity);
    expect(inHouseCeiling({ planQty: 10, ospTN: 4, excludedItems: "TN" }, "TN")).toBe(Infinity);
  });
});

describe("promiseStart", () => {
  it("starts a plan's pieces after the ones earlier plans asked for", () => {
    expect(promiseStart(0, 20, 40)).toBe(0); // the first plan to ask
    expect(promiseStart(20, 20, 40)).toBe(20); // the next slice of the order
    expect(promiseStart(5, 1, 6)).toBe(5); // 5 last week, the last 1 this week
  });
  it("reads the order's last pieces when the plan asks again for what was already asked", () => {
    expect(promiseStart(52, 43, 60)).toBe(17); // 52 + 43 run past 60: the 43 are pieces 18 to 60
    expect(promiseStart(20, 10, 20)).toBe(10); // a balance carried over
    expect(promiseStart(1, 1, 1)).toBe(0); // the whole order asked again
  });
  it("never starts below the order's first piece, and cannot tell a repeat without a quantity", () => {
    expect(promiseStart(3, 5, 4)).toBe(0);
    expect(promiseStart(-2, 5, 40)).toBe(0);
    expect(promiseStart(20, 10, Infinity)).toBe(20);
  });
});
