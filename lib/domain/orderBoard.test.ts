import { expect, it } from "vitest";
import { boardGroups, closestToFinished, lateByHeld, type BoardRow } from "./orderBoard";
import { dayHref } from "./pageDay";

const r = (mo: string, held: BoardRow["held"], left: number, daysLate: number | null, due: string | null = null) => ({ line: "TR", mo, held, left, required: 10, daysLate, late: daysLate !== null, due, planWeek: null, months: [], cells: {}, progress: null }) as unknown as BoardRow & { line: "TR" };
const rows = [r("A", "Cut", 5, 3), r("B", "idle", 10, null), r("C", "Cut", 1, 9), r("D", "made", 0, 2), r("E", "ShotBlast", 1, 12)];

it("ADR 0130: groups the orders by the station they wait at, in the route's order, the late counted", () => {
  const g = boardGroups(rows, "held");
  expect(g.map((x) => [x.key, x.rows.length, x.late])).toEqual([["idle", 1, 0], ["Cut", 2, 2], ["ShotBlast", 1, 1], ["made", 1, 1]]);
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
