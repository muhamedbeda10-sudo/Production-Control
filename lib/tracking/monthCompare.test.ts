import { describe, expect, it } from "vitest";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { deptSides, deptTitle, deptsCompared, handedOver, handedTitle, lastSides, leftWords, monthSides, sidesWords } from "./monthCompare";

// Friday off, as the plant's calendar
const works = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 5;
const range = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDaysISO(from, i));

describe("the two sides", () => {
  it("puts the month to date beside as many working days of the month before", () => {
    const s = monthSides("2026-12-12", works)!; // 1 to 12 December has two Fridays (4, 11); November's first ten working days end on the 11th (one Friday, the 6th)
    expect(s).toEqual({ now: { from: "2026-12-01", to: "2026-12-12" }, before: { from: "2026-11-01", to: "2026-11-11" }, days: 10, month: true });
    expect(sidesWords(s)).toBe("1 to 12 Dec beside 1 to 11 Nov, 10 working days each");
  });
  it("cuts a longer month at the working days of the shorter one", () => {
    const s = monthSides("2027-03-31", works)!;
    expect(range(s.now.from, 31).filter((d) => d <= s.now.to && works(d))).toHaveLength(s.days);
    expect(s.before.to).toBe("2027-02-28");
  });
  it("has no side on a month that begins with a day off", () => expect(monthSides("2027-01-01", works)).toBeNull());
  it("puts the last ten working days beside the ten before them", () => {
    expect(lastSides("2026-12-26", works)).toEqual({ now: { from: "2026-12-15", to: "2026-12-26" }, before: { from: "2026-12-03", to: "2026-12-14" }, days: 10, month: false });
  });
  it("compares departments by month only once the papers hold the month before", () => {
    expect(deptSides("2026-12-26", "2026-12-01", works)?.month).toBe(false);
    expect(deptSides("2027-01-05", "2026-12-01", works)?.month).toBe(false); // four working days are too few to compare
    expect(deptSides("2027-01-20", "2026-12-01", works)?.month).toBe(true);
    expect(deptSides("2026-12-20", "2026-12-01", works)).toBeNull(); // the ten before the last ten began before the papers
  });
});

describe("what is compared", () => {
  const sides = lastSides("2026-12-26", works), days = [...range("2026-12-03", 24)].filter(works);
  const cell = (day: string, line: "TR" | "LV" | "MB", dept: string, units: number | null, pieces = 0) => ({ day, line, dept, units, pieces });
  it("sums what was handed over on each side, a day outside both left out", () => {
    const rows = handedOver([{ day: "2026-12-03", component: "Tank", qty: 4 }, { day: "2026-12-26", component: "Tank", qty: 5 }, { day: "2026-12-02", component: "Tank", qty: 9 }, { day: "2026-12-20", component: "Fins", qty: 7 }], sides);
    expect(rows).toEqual([{ key: "fins", name: "Fins", line: "TR", before: 0, now: 7, share: null }, { key: "tank", name: "Tank", line: "TR", before: 4, now: 5, share: 0.25 }]);
    expect(handedTitle(rows, "December", "November")).toBe("December hands over more than November");
  });
  it("compares a department with papers on 8 days of both sides, in pieces where it has no units, and names the others", () => {
    const cells = [
      ...days.map((d) => cell(d, "TR", "Welding", d >= "2026-12-15" ? 12 : 10)),
      ...days.map((d) => cell(d, "MB", "Cutting", null, d >= "2026-12-15" ? 50 : 100)),
      ...days.slice(5).map((d) => cell(d, "LV", "Painting", 3)),
      ...days.map((d) => cell(d, "TR", "Delivery", 3)),
      ...days.map((d) => cell(d, "LV", "Bending", 0)), // no paper on any day
    ];
    const got = deptsCompared(cells, sides, ["TR", "LV", "MB"]);
    expect(got.rows.map((r) => [r.key, r.before, r.now, r.share, r.pieces])).toEqual([["TR|Welding", 100, 120, 0.2, false], ["MB|Cutting", 1000, 500, -0.5, true]]);
    expect(leftWords(got.left, sides.days)).toBe("Not compared, papers on fewer than 8 days of one side: LV panels painting (5 and 10 of 10).");
    expect(deptTitle(got.rows)).toBe("Welding of the transformers rose most, +20%; cutting of the meter boxes fell most, −50%");
    expect(deptsCompared(cells, sides, ["LV"]).rows).toEqual([]);
  });
});
