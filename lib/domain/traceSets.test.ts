import { describe, expect, it } from "vitest";
import { setsThrough } from "./traceSets";

describe("setsThrough", () => {
  it("is the least among the components the order needs", () => {
    expect(setsThrough(10, [{ done: 10, osp: 0 }, { done: 7, osp: 0 }, { done: 9, osp: 0 }])).toBe(7);
  });
  it("counts outsourced pieces as covered and never passes the order's quantity", () => {
    expect(setsThrough(10, [{ done: 4, osp: 6 }, { done: 12, osp: 0 }])).toBe(10);
  });
  it("is none for an order that needs no component, and never negative", () => {
    expect(setsThrough(10, [])).toBe(0);
    expect(setsThrough(10, [{ done: -2, osp: 0 }])).toBe(0);
  });
});
