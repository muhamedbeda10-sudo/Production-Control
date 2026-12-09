import { describe, expect, it } from "vitest";
import { groupAchievement } from "./achievement";

describe("a BOM group's Achv.", () => {
  it("is its MO rows' Achv. weighted by quantity (MOs at 86% read 86%, not 0%)", () => {
    expect(groupAchievement([{ required: 2, complete: 0, achievement: 0.86 }, { required: 1, complete: 0, achievement: 0.86 }])).toBeCloseTo(0.86);
    expect(groupAchievement([{ required: 3, complete: 3, achievement: 1 }, { required: 1, complete: 0, achievement: 0 }])).toBeCloseTo(0.75);
    expect(groupAchievement([{ required: 4, complete: 1, achievement: null }])).toBeCloseTo(0.25);
    expect(groupAchievement([{ required: 0, complete: 0, achievement: null }])).toBeNull();
  });
});
