import { describe, expect, it } from "vitest";
import { partsSummary } from "./orderPartsSummary";
import type { OrderParts } from "./engine/types";

describe("the Parts window's head (#1156)", () => {
  const st = (stage: string, plan: number, done: number) => ({ stage, plan, done, left: plan - done, nextUnit: null, parts: [], madeDay: 0, madeNight: 0 });
  const block = { components: [
    { component: "ENCLOSURE", stages: [st("Cutting", 25, 10), st("Welding", 25, 10), st("Delivery", 25, 0)] },
    { component: "SKID BASE", stages: [st("Cutting", 25, 5), st("Delivery", 25, 3)] },
  ] } as unknown as OrderParts;
  it("reads whole units left at the component furthest behind when no part line is listed", () => {
    expect(partsSummary(block)).toEqual({ partLines: 0, left: 0, missing: 0, unitsLeft: 25 });
  });
});
