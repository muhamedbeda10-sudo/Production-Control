import { expect, it } from "vitest";
import { missingCells, type PaperGroup } from "./paperCells";

const c = (due: number, got: number) => ({ due, got, rows: got, word: "" as const });
const grid: PaperGroup[] = [{ shop: "TR", title: "Transformers", due: 4, got: 1, rows: [
  { dept: "Laser Cutting TX", label: "Laser cutting", day: c(2, 1), night: c(1, 0) }, { dept: "Bending TX", label: "Bending", day: c(1, 1), night: c(0, 0) },
] }];

it("names the department shifts that still owe a paper, of the shift shown", () => {
  expect(missingCells(grid, "full").map((m) => [m.key, m.left])).toEqual([["Laser Cutting TX~Day", 1], ["Laser Cutting TX~Night", 1]]);
  expect(missingCells(grid, "night").map((m) => m.shift)).toEqual(["night"]);
});
