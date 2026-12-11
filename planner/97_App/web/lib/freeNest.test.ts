// Run: npm test (node --test). #378 the free nesting list: units of a model, loose parts, the same part twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addLines, countValue, leftWords, MAX_UNITS, ordersMatching, partLine, unitLines } from "./freeNest.ts";
import type { FreeOrder, FreePart } from "./api.ts";

const part = (part: string, per_unit: number, thk = 3): FreePart => ({ model: "M1", assy: "CB", part, thk, mat: "MS HR", size: "1500x3000", per_unit, L: 100, W: 50 });
const P = [part("Front cover", 1), part("Gland plate", 2)];

test("n units of a model: every part times n, with its units", () => {
  assert.deepEqual(unitLines(P, 3).map((l) => [l.part, l.qty, l.units]), [["Front cover", 3, 3], ["Gland plate", 6, 3]]);
});

test("the same part twice is one line: pieces and whole units added, loose pieces make it loose", () => {
  const a = addLines(unitLines(P, 3), unitLines(P, 3));
  assert.deepEqual(a.map((l) => [l.qty, l.units]), [[6, 6], [12, 6]]);
  const b = addLines(a, [partLine(P[0], 1)]);
  assert.deepEqual([b.length, b[0].qty, b[0].units, b[1].units], [2, 7, 0, 6]);
  assert.equal(addLines([partLine(P[0], 9000)], [partLine(P[0], 3000)])[0].qty, 12000);      // kept: the server names the part it refuses
  assert.equal(addLines([], [partLine(part("Front cover", 1, 5), 2)]).length, 1);
  assert.equal(addLines(unitLines(P, 1), [partLine(part("Front cover", 1, 5), 2)]).length, 3);    // another thickness = another part
});

test("pieces and units typed by hand: whole numbers 1 to the limit", () => {
  assert.deepEqual(["4", "0", "2.5", "", " ", "abc", "10001", "10000"].map((v) => countValue(v)), [4, null, null, null, null, null, null, 10000]);
  assert.deepEqual(["1000", "1001"].map((v) => countValue(v, MAX_UNITS)), [1000, null]);
});

const order = (mo: string, so: string, bom: string): FreeOrder => ({ key: mo, so, mo, bom, month: "Dec-2026", qty: 5, status: "In Progress", components: [{ component: "Cable Box", plan: 5, cut: 2, left: 3 }, { component: "Tank", plan: 5, cut: 4, left: 1 }] });

test("#392 orders found by SO, MO, BoM or month, every word", () => {
  const O = [order("PF01/MO/46492", "S01260-6", "12007E15M13"), order("PF01/MO/49333", "S01328-25", "12015E13M15")];
  assert.deepEqual(ordersMatching(O, "s01328").map((o) => o.mo), ["PF01/MO/49333"]);
  assert.deepEqual(ordersMatching(O, "12007 dec").map((o) => o.mo), ["PF01/MO/46492"]);
  assert.equal(ordersMatching(O, "  ").length, 2);
  assert.equal(ordersMatching(O, "nov").length, 0);
  assert.equal(leftWords(O[0]), "Cable Box 3 · Tank 1");
});
