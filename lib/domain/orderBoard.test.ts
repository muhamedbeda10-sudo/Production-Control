import { expect, it } from "vitest";
import { boardGroups, closestToFinished, isPlanHeading, lateByHeld, nothingMade, pastNotLate, sumCells, toDeliver, type BoardRow } from "./orderBoard";
import { dayHref } from "./pageDay";

const r = (mo: string, held: BoardRow["held"], left: number, daysLate: number | null, due: string | null = null) => ({ line: "TR", mo, held, left, required: 10, daysLate, late: daysLate !== null, due, planWeek: null, months: [], cells: {}, progress: null }) as unknown as BoardRow & { line: "TR" };
const rows = [r("A", "Cut", 5, 3), r("B", "idle", 10, null), r("C", "Cut", 1, 9), r("D", "made", 0, 2), r("E", "ShotBlast", 1, 12)];

it("ADR 0130: groups the orders by the station they wait at, the stations with late orders first, in the route's order", () => {
  const g = boardGroups(rows, "held");
  expect(g.map((x) => [x.key, x.rows.length, x.late])).toEqual([["Cut", 2, 2], ["ShotBlast", 1, 1], ["made", 1, 1], ["idle", 1, 0]]);
});

it("adds the late orders by station up to every late order", () => {
  expect(lateByHeld(rows).reduce((n, h) => n + h.count, 0)).toBe(rows.filter((x) => x.late).length);
  expect(lateByHeld([...rows, { ...rows[0], line: "LV" as const }] as never).find((h) => h.key === "Cut")?.lines).toEqual([{ line: "TR", count: 2 }, { line: "LV", count: 1 }]);
});

it("lists the late orders with the least left first, none that is already made", () => {
  expect(closestToFinished(rows).map((x) => x.mo)).not.toContain("D");
  expect(closestToFinished(rows).map((x) => x.mo)).not.toContain("B");
});

it("carries the day and shift on a link, the newest day unnamed", () => {
  const d = { day: "2026-12-07", shift: "night" as const, newest: "2026-12-08" };
  expect(dayHref("/orders?line=LV#g-Cut", d)).toBe("/orders?line=LV&day=2026-12-07&shift=night#g-Cut");
  expect(dayHref("/orders", { ...d, day: "2026-12-08", shift: "full" })).toBe("/orders");
  expect(dayHref("/records?day=2026-12-01", { ...d, shift: "full" })).toBe("/records?day=2026-12-01");
});

const cell = (need: number, cut: number, delivered: number) => ({ need, outside: 0, done: delivered, segments: [{ stage: "Cut", done: cut }, { stage: "Delivered", done: delivered }], holds: null });
it("ADR 0132: a BoM's line adds its orders up, the latest BoM first", () => {
  const list = [{ ...r("A", "Cut", 5, 3), bom: "B1" }, { ...r("B", "Cut", 5, 20), bom: "B2" }, { ...r("C", "Cut", 5, null), bom: "B1" }] as BoardRow[];
  expect(boardGroups(list, "bom").map((g) => [g.key, g.rows.length, g.late])).toEqual([["B2", 1, 1], ["B1", 2, 1]]);
  const sum = sumCells([{ ...list[0], cells: { TN: cell(10, 6, 2) } }, { ...list[2], cells: { TN: cell(4, 4, 4) } }]);
  expect([sum.TN.need, sum.TN.segments.map((s) => s.done)]).toEqual([14, [10, 6]]);
});
it("says what is left of an order made in full, and why one past its day is not late", () => {
  const made = { ...r("X", "ShotBlast", 0, 9), cells: { CF: cell(20, 20, 10), TN: cell(20, 20, 20) } };
  expect(toDeliver(made)).toBe(10);
  expect(toDeliver({ ...made, left: 1 })).toBeNull();
  expect(toDeliver({ ...made, cells: { TN: cell(20, 20, 20) } })).toBeNull();
  expect(pastNotLate(r("Y", "Cut", 1, null, "2026-11-25"), "2026-12-22")).toBe(true);
  expect(pastNotLate(r("Y", "Cut", 1, 27, "2026-11-25"), "2026-12-22")).toBe(false);
  expect(pastNotLate(r("Y", "Cut", 1, null, "2026-12-22"), "2026-12-22")).toBe(false);
  expect(nothingMade({ ...r("Z", "idle", 4, null), cells: { TN: cell(4, 0, 0) } })).toBe(true);
  expect(nothingMade(made)).toBe(false);
});
it("reads the plan sheet's own part headings as no order", () => {
  expect(isPlanHeading({ mo: "Required", bom: "Now at" })).toBe(true);
  expect(isPlanHeading({ mo: "2000", bom: "Painting · 1,609 to paint" })).toBe(true);
  expect(isPlanHeading({ mo: "1", bom: "Finished" })).toBe(true);
  expect(isPlanHeading({ mo: "11", bom: "Not started  ·  11 to cut" })).toBe(true);
  expect(isPlanHeading({ mo: "2000", bom: "MEC-LV-B-DMB-000001-2" })).toBe(false);
  expect(isPlanHeading({ mo: "SF01/MO/16535", bom: "FG-SUSA-8569114" })).toBe(false);
});
