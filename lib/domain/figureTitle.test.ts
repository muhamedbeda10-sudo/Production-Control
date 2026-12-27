import { describe, expect, it } from "vitest";
import { figureTitle } from "./figureTitle";

describe("a report figure's title", () => {
  it("gives the day and the shift it holds", () => {
    const of = (shift: string) => figureTitle(`TANK  ·  TX  ·  Cutting  ·  Tue 08-12-2026  ·  ${shift}`);
    expect(of("Day + Night").day).toBe("2026-12-08");
    expect(of("Day").shift.toLowerCase()).toBe("day");
    expect(of("Night").shift.toLowerCase()).toBe("night");
  });
});
