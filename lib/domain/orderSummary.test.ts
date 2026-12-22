import { describe, expect, it } from "vitest";
import { idleColumns, type OrderSummary } from "./orderSummary";

const row = (x: Partial<OrderSummary>): OrderSummary => ({ mo: "A", bom: "B", customer: "", required: 1, made: 0, left: 1, progress: 0, status: "Open", delivery: "", due: null, waitAt: "", urgent: false, ...x });

describe("the Summary's columns that say nothing (#1254)", () => {
  it("an empty column and a status every order shares are idle, back when one order says more", () => {
    expect([...idleColumns([row({}), row({ mo: "C" })])].sort()).toEqual(["customer", "delivery", "status"]);
    expect([...idleColumns([row({}), row({ customer: "SEC", status: "On hold", delivery: "Delayed" })])]).toEqual([]);
    expect([...idleColumns([row({ delivery: "Delayed" }), row({ delivery: "Delayed" })])].sort()).toEqual(["customer", "status"]); // all late says something
    expect([...idleColumns([])]).toEqual([]);
  });
});
