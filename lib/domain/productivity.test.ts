import { describe, expect, it } from "vitest";
import { OUTPUT_SOURCE, countsFor, efficiencyTone, productivityOf } from "./productivity";
import { ROSTER_DEPTS } from "./shifts";

describe("productivityOf", () => {
  it("adds the recorded days up: man-hours per piece and earned over worked", () => {
    const s = productivityOf([
      { dateISO: "2026-09-21", hours: 272, people: 28, pieces: 205, earned: 250 },
      { dateISO: "2026-09-22", hours: 275, people: 28, pieces: 90, earned: 110 },
    ]);
    expect(s).toMatchObject({ days: 2, manHours: 547, people: 28, pieces: 295, mhPerPiece: 1.85, earned: 360 });
    expect(s.efficiency).toBeCloseTo(360 / 547, 5);
  });
  it("has no efficiency where there are no standard times, and no rate with no pieces", () => {
    const s = productivityOf([{ dateISO: "2026-09-21", hours: 150, people: 16, pieces: 0, earned: null }]);
    expect(s.efficiency).toBeNull();
    expect(s.earned).toBeNull();
    expect(s.mhPerPiece).toBeNull();
  });
  it("ignores days with no hours and a net-negative correction day", () => {
    const s = productivityOf([
      { dateISO: "2026-09-19", hours: 0, people: 0, pieces: 40, earned: 30 },
      { dateISO: "2026-09-20", hours: 100, people: 10, pieces: -3, earned: 0 },
      { dateISO: "2026-09-21", hours: 100, people: 12, pieces: 50, earned: 80 },
    ]);
    expect(s).toMatchObject({ days: 2, manHours: 200, people: 11, pieces: 50, mhPerPiece: 4, earned: 80 });
  });
  it("is empty with nothing recorded", () => {
    expect(productivityOf([])).toEqual({ days: 0, manHours: 0, people: 0, pieces: 0, mhPerPiece: null, earned: null, efficiency: null });
  });
});

describe("OUTPUT_SOURCE / efficiencyTone", () => {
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
  it("judges the efficiency", () => {
    expect([efficiencyTone(0.95), efficiencyTone(0.75), efficiencyTone(0.5)]).toEqual(["ok", "warn", "bad"]);
  });
});
