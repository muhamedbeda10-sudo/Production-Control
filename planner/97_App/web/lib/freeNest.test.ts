// Run: npm test (node --test). #378 the free nesting list: units of a model, loose parts, the same part twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addLines, partLine, piecesValue, unitLines } from "./freeNest.ts";
import type { FreePart } from "./api.ts";

const part = (part: string, per_unit: number, thk = 3): FreePart => ({ model: "M1", assy: "CB", part, thk, mat: "MS HR", size: "1500x3000", per_unit, L: 100, W: 50 });
const P = [part("Front cover", 1), part("Gland plate", 2)];

test("n units of a model: every part times n, with its units", () => {
  assert.deepEqual(unitLines(P, 3).map((l) => [l.part, l.qty, l.units]), [["Front cover", 3, 3], ["Gland plate", 6, 3]]);
});

test("the same part twice is one line: pieces added, units kept only when they agree", () => {
  const a = addLines(unitLines(P, 3), unitLines(P, 3));
  assert.deepEqual(a.map((l) => [l.qty, l.units]), [[6, 3], [12, 3]]);
  const b = addLines(a, [partLine(P[0], 1)]);
  assert.deepEqual([b.length, b[0].qty, b[0].units, b[1].units], [2, 7, 0, 3]);
  assert.equal(addLines([], [partLine(part("Front cover", 1, 5), 2)]).length, 1);
  assert.equal(addLines(unitLines(P, 1), [partLine(part("Front cover", 1, 5), 2)]).length, 3);    // another thickness = another part
});

test("pieces typed by hand: whole numbers 1 to 10000", () => {
  assert.deepEqual(["4", "0", "2.5", "", "abc", "10001", "10000"].map(piecesValue), [4, null, null, null, null, null, 10000]);
});
