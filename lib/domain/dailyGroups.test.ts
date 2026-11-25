import { describe, expect, it } from "vitest";
import { dailyGid, dailyGroups, isLeftOut, issueSummary, liveLines, placeDaily, retypeLine, setOff, stuckGids, type LineMark } from "./dailyGroups";
import { dailyMoIssue } from "./dailySheet";
import type { PhotoOrder } from "./photoOutput";

interface Line extends LineMark { key: string; sheet: string; rowNum: number; mo: string; item: string; dept: string; qty: number }
const line = (key: string, rowNum: number, mo: string, item: string, dept: string, qty = 1, sheet = "TR"): Line => ({ key, sheet, rowNum, mo, item, dept, qty });
const place = (ls: Line[]) => placeDaily(ls, (l) => l.item, (l) => l.dept);

describe("the daily report's lines as cards", () => {
  const lines = place([
    line("a", 5, "PF01/MO/1", "CF", "Cut", 3),
    line("b", 5, "PF01/MO/1", "CF", "Welding", 2),
    line("c", 5, "PF01/MO/1", "TC", "Painting", 10),
    line("d", 6, "PF01/MO/2", "TN", "Cut", 4),
    line("e", 9, "pf01/mo/1 ", "TN", "Delivered", 1),
  ]);

  it("one card per MO on a sheet, in the report's order, a row per component", () => {
    const groups = dailyGroups(lines);
    expect(groups.map((g) => g.lines.map((l) => l.key).join(""))).toEqual(["abce", "d"]);
    expect(groups[0].rows.map((r) => r.lines.map((l) => l.key).join(""))).toEqual(["ab", "c", "e"]);
  });

  it("the same MO on another sheet is a card of its own", () => {
    expect(dailyGid({ sheet: "TR", mo: "PF01/MO/1" })).not.toBe(dailyGid({ sheet: "LV", mo: "PF01/MO/1" }));
    expect(dailyGroups(place([line("a", 5, "M1", "CF", "Cut"), line("b", 5, "M1", "CF", "Cut", 1, "Other")]))).toHaveLength(2);
  });

  it("a card stays put while its MO is retyped", () => {
    const edited = lines.map((l) => (l.gid === lines[0].gid ? { ...l, mo: "PF01/MO/2" } : l));
    expect(dailyGroups(edited).map((g) => g.lines.length)).toEqual([4, 1]);
  });

  it("two lines read into the same cell get rows of their own", () => {
    const twice = place([line("a", 5, "M1", "CF", "Cut", 3), line("b", 5, "M1", "CF", "Cut", 4), line("c", 5, "M1", "CF", "Welding", 1)]);
    const [g] = dailyGroups(twice);
    expect(g.rows.map((r) => r.lines.map((l) => l.key).join(""))).toEqual(["ac", "b"]);
  });

  it("a typed cell changes its line; an emptied one leaves it out until typed again", () => {
    const l = lines[0];
    expect(retypeLine(l, 7)).toMatchObject({ qty: 7, off: false });
    const emptied = retypeLine({ ...l, error: "refused" }, 0);
    expect(emptied).toMatchObject({ qty: 0, off: true, error: undefined });
    expect(retypeLine(emptied, 2.9)).toMatchObject({ qty: 2, off: false });
    expect(retypeLine({ ...l, saved: true }, 9).qty).toBe(3);
  });

  it("an order left out and kept again: its unsaved lines, an emptied cell staying empty", () => {
    const card = [lines[0], { ...lines[1], saved: true }, retypeLine(lines[2], 0)];
    const out = card.map((l) => setOff(l, true));
    expect(out.map((l) => !!l.off)).toEqual([true, false, true]);
    const back = out.map((l) => setOff(l, false));
    expect(back.map((l) => !!l.off)).toEqual([false, false, true]);
    expect(liveLines(back).map((l) => l.key)).toEqual(["a"]);
    expect(isLeftOut([lines[0], lines[2]].map((l) => setOff(l, true)))).toBe(true);
    expect(isLeftOut([retypeLine(lines[0], 0)])).toBe(false); // only emptied cells: nothing was left out as a whole
    expect(isLeftOut(out)).toBe(false); // one line is saved
  });

  it("a reason is said once, with how many lines it holds back", () => {
    const why = (l: Line) => (l.dept === "Painting" ? "You do not record Painting." : l.item === "CF" ? "CF first." : null);
    expect(issueSummary(lines, why)).toEqual([{ text: "CF first.", n: 2 }, { text: "You do not record Painting.", n: 1 }]);
  });

  it("the cards to fix: those with a line still to save that cannot be", () => {
    const why = (l: Line) => (l.mo.trim().toUpperCase() === "PF01/MO/2" ? "no open order" : null);
    expect([...stuckGids(lines, why)]).toEqual([lines[3].gid]);
    expect(stuckGids(lines.map((l) => setOff(l, true)), why).size).toBe(0);
    expect([...stuckGids([{ ...lines[0], error: "refused" }], () => null)]).toEqual([lines[0].gid]);
  });
});

describe("what stops an order as a whole", () => {
  const orders: PhotoOrder[] = [
    { mo: "PF01/MO/1", bom: "BOM-A", kva: null, required: 24, onHold: false },
    { mo: "PF01/MO/3", bom: "BOM-C", kva: null, required: 5, onHold: true },
  ];
  it("no MO, no such open order, an order on hold", () => {
    expect(dailyMoIssue(" ", orders, "transformer")).toBe("Type the MO.");
    expect(dailyMoIssue("PF01/MO/9", orders, "LV")).toBe('"PF01/MO/9" is no open LV order — type the right MO.');
    expect(dailyMoIssue("PF01/MO/3", orders, "transformer")).toMatch(/on hold/);
    expect(dailyMoIssue("PF01/MO/1", orders, "transformer")).toBeNull();
  });
});
