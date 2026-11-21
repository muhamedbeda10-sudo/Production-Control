import { describe, expect, it } from "vitest";
import { OUTPUT_SOURCE, countsFor } from "./productivity";
import { ROSTER_DEPTS } from "./shifts";

describe("OUTPUT_SOURCE", () => {
  it("counts the blasters' own records — and the panels they blast, under their own line", () => {
    expect([countsFor("ShotBlast", "ShotBlast", false), countsFor("ShotBlast", "Painting", false), countsFor("ShotBlast", "Painting", true)]).toEqual([true, false, true]);
    expect(countsFor("ShotBlast", "Welding", true)).toBe(false);
    expect([countsFor("PaintingLV", "Painting", true), countsFor("PaintingLV", "Painting", false), countsFor("Painting", "Painting", true)]).toEqual([true, false, false]);
  });
  it("has a source for every roster department, and none for the panels' welding — it is nobody's output", () => {
    expect(Object.keys(OUTPUT_SOURCE)).toEqual([...ROSTER_DEPTS]);
    expect(Object.keys(OUTPUT_SOURCE)).not.toContain("WeldingLV");
    expect(ROSTER_DEPTS.some((d) => countsFor(d, "Welding", true))).toBe(false);
    expect(ROSTER_DEPTS.filter((d) => countsFor(d, "Welding", false))).toEqual(["Welding"]);
  });
});
