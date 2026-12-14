import { describe, expect, it } from "vitest";
import { paperPieces, partNos } from "@/lib/domain/rules/partNumbers";
import { nextUnitMarks } from "@/lib/domain/rules/nextUnit";
import { pieceBucketsOf } from "./engine/pieceBuckets";
import type { Bucket, LogView, PartsMap } from "./engine/types";

// The production-control brief's acceptance examples (docs/audit/2026-12-14/README.md), run against the rules the app
// already has. Each example's numbers are the brief's own; a change that breaks one changes a factory rule.

/** A Parts # bucket of one component stage: one paper row per part # with its pieces, all on one day shift. */
function bucket(map: PartsMap, pieces: Record<number, number>[]) {
  const log: LogView["log"] = [], logX: LogView["logX"] = [], rows: number[] = [];
  pieces.forEach((paper, day) => Object.entries(paper).forEach(([n, q]) => {
    rows.push(log.length);
    log.push({ date: 46000 + day, shift: "Day", qty: q } as unknown as LogView["log"][number]);
    logX.push({ partNos: [Number(n)], counts: [[Number(n), 1]] } as unknown as LogView["logX"][number]);
  }));
  const b = { rows, map, fg: "", stage: "Cutting", part: "Tank", line: "TX", pinMO: "", pinBOM: "", model: "M", ref: "" } as Bucket;
  return pieceBucketsOf({ log, logX }).bucketState(b, Infinity);
}
const sixKeyParts = (pcs: (n: number) => number = () => 1): PartsMap =>
  Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [n, { pcs: pcs(n), key: true }]));

describe("brief 03 / 05: part numbers on a paper", () => {
  it("reads Arabic and English digits, spaces, commas, ranges, repeats once each", () => {
    expect(partNos("١-٦")).toEqual([1, 2, 3, 4, 5, 6]);
    expect(partNos("1, 2 ، 3-4 4 5/6")).toEqual([1, 2, 3, 4, 5, 6]);
    expect(partNos("3 - 1")).toBeNull(); // a backwards range is malformed: refused, not guessed
  });
  it("10 each x 6 part numbers = 60 pieces", () => {
    expect(paperPieces(10, partNos("1-6")!)).toBe(60);
  });
});

describe("brief 03: 30 sets of six one-per-unit key parts", () => {
  const before = { 1: 20, 2: 15, 3: 20, 4: 20, 5: 20, 6: 20 };
  const paper = { 1: 10, 2: 10, 3: 10, 4: 10, 5: 10, 6: 10 };
  it("complete sets rise from 15 to 25; part 2 holds the next set", () => {
    expect(bucket(sixKeyParts(), [before]).units).toBe(15);
    const after = bucket(sixKeyParts(), [before, paper]);
    expect(after.units).toBe(25);
    expect(after.missing).toEqual([2]);
  });
  it("five units remain and part 2 needs five more pieces for the order", () => {
    const done = [30, 25, 30, 30, 30, 30];
    const marks = nextUnitMarks(done.map((d) => ({ key: true, perUnit: 1, done: d, units: 25, plan: 30 })));
    expect(marks.map((m) => m.next)).toEqual([0, 1, 0, 0, 0, 0]);
    expect(30 * 1 - done[1]).toBe(5);
  });
});

describe("brief 05: whole sets = min over key parts of floor(pieces / pieces per unit)", () => {
  const ten = { 1: 10, 2: 10, 3: 10, 4: 10, 5: 10, 6: 10 };
  it("ten pieces each at one per set make ten sets", () => {
    expect(bucket(sixKeyParts(), [ten]).units).toBe(10);
  });
  it("part 2 at two per set makes five sets, and the sixth needs two more of part 2", () => {
    const map = sixKeyParts((n) => (n === 2 ? 2 : 1));
    expect(bucket(map, [ten]).units).toBe(5);
    const marks = nextUnitMarks([1, 2, 3, 4, 5, 6].map((n) => ({ key: true, perUnit: n === 2 ? 2 : 1, done: 10, units: 5, plan: 30 })));
    expect(marks[1].next).toBe(2);
  });
  it("a critical part with no pieces makes zero sets", () => {
    expect(bucket(sixKeyParts(), [{ ...ten, 6: 0 }]).units).toBe(0);
  });
  it("a map without key flags counts every part (the all-parts fallback)", () => {
    const map: PartsMap = { 1: { pcs: 1 }, 2: { pcs: 1 }, 3: { pcs: 1 } };
    expect(bucket(map, [{ 1: 9, 2: 4, 3: 9 }]).units).toBe(4);
  });
  it("a secondary part's shortage does not hold the set back", () => {
    const map: PartsMap = { 1: { pcs: 1, key: true }, 2: { pcs: 1, key: true }, 3: { pcs: 1 } };
    expect(bucket(map, [{ 1: 8, 2: 8, 3: 0 }]).units).toBe(8);
  });
});
