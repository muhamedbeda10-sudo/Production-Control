import { describe, expect, it } from "vitest";
import { figureTitle, sameFigure } from "./figureTitle";

describe("the figure a report's link names", () => {
  it("is found by the components' one name, on every line", () => {
    const at = (c: string, l: string) => `${c}  ·  ${l}  ·  Cutting  ·  Tue 08-12-2026  ·  Day`;
    expect(sameFigure(at("TANK", "TX"), at("TANK", "TX"))).toBe(true);
    expect(sameFigure(at("BODY", "MB"), at("Box assy", "MB"))).toBe(true);
    expect(sameFigure(at("SKID BASE", "LV"), at("Skid", "LV"))).toBe(true);
    expect(sameFigure(at("BODY", "MB"), at("Main doors", "MB"))).toBe(false);
  });
});

describe("a report figure's title", () => {
  it("gives the day and the shift it holds", () => {
    const of = (shift: string) => figureTitle(`TANK  ·  TX  ·  Cutting  ·  Tue 08-12-2026  ·  ${shift}`);
    expect(of("Day + Night").day).toBe("2026-12-08");
    expect(of("Day").shift.toLowerCase()).toBe("day");
    expect(of("Night").shift.toLowerCase()).toBe("night");
  });
});
