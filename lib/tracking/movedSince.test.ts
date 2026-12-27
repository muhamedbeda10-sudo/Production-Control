import { describe, expect, it } from "vitest";
import { AWAY_MS, keptAfter, movesOf, seenKept, seenOf, type StageRow } from "./movedSince";

const r = (mo: string, component: string, stage: string, done: number): StageRow => ({ mo, component, stage, done });
const was = seenOf([r("MO/1", "Tank", "Cutting", 5), r("MO/1", "Tank", "Welding", 2), r("MO/2", "Core", "Cutting", 0), r("MO/3", "BODY", "Bending", 4)]);

describe("what moved since the last look", () => {
  it("gives the furthest stage that changed, the old figure and the new one, by the part's full name", () => {
    const now = seenOf([r("mo/1", "Tank", "Cutting", 6), r("mo/1", "Tank", "Welding", 1300), r("MO/2", "Core", "Cutting", 1), r("MO/3", "BODY", "Bending", 3), r("MO/4", "Tank", "Cutting", 9)]);
    expect(movesOf(was, now)).toEqual({
      "MO/1": [{ part: "Tank", was: "2", now: "1,300 welded", back: false }], "MO/2": [{ part: "Core", was: "0", now: "1 cut", back: false }], "MO/3": [{ part: "Box assy", was: "4", now: "3 bent", back: true }],
    });
  });
  it("says nothing of an order that stood still, and names a finished or a reopened component", () => {
    expect(movesOf(was, was)).toEqual({});
    const done = seenOf([r("MO/1", "Tank", "", 5)]);
    expect(movesOf(was, done)["MO/1"]).toEqual([{ part: "Tank", was: "", now: "finished", back: false }]);
    expect(movesOf(done, was)["MO/1"][0].back).toBe(true);
    expect(movesOf(done, done)).toEqual({});
  });
  it("keeps the same base through a visit, and moves it to the last look on the next one", () => {
    const t0 = new Date("2026-01-02T05:00:00Z"), later = (ms: number) => new Date(t0.getTime() + ms), b = seenOf([r("MO/1", "Tank", "Cutting", 6)]), c = seenOf([r("MO/1", "Tank", "Cutting", 7)]);
    const first = keptAfter(null, was, t0, false);
    expect(first.from).toBe(was);
    const same = keptAfter(first, b, later(60_000), false);
    expect([same.from, same.last]).toEqual([was, b]);
    const next = keptAfter(same, c, later(60_000 + AWAY_MS + 1), false);
    expect([next.from, next.fromAt]).toEqual([b, same.lastAt]);
    expect(keptAfter(next, c, later(0), true).from).toBe(c);
  });
  it("reads back what it kept, and nothing broken", () => {
    const kept = keptAfter(null, was, new Date(), false);
    expect(seenKept(JSON.stringify(kept))).toEqual(kept);
    for (const bad of [undefined, "", "{", "null", "{}", '{"from":{},"last":{},"fromAt":"x","lastAt":"y"}']) expect(seenKept(bad)).toBeNull();
  });
});
