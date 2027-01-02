import { describe, expect, it } from "vitest";
import "@/tests/in2026";
import type { FinishRow } from "./componentFlow";
import type { NeedPart, NeedRow, NeedStage } from "./orderNeeds";
import type { OrderEnd } from "@/lib/domain/orderEnd";
import { expectedOf, missingWords, orderSentence, saysOf } from "./orderSays";

const part = (label: string, done: number, plan: number, short: number, at: NeedStage = "Cut"): NeedPart => ({ label, perUnit: 1, key: true, cells: { [at]: { done, plan, short } } });
const row = (name: string, need: number, stages: NeedRow["stages"], parts: NeedPart[] = []): NeedRow => ({
  key: name, name, need, stages, parts, words: "", holds: stages.find((s) => s.done < need)?.stage ?? null, left: need - Math.min(need, stages.at(-1)!.done),
});
const tank = row("Tank", 10, [{ stage: "Cut", done: 7 }, { stage: "Weld", done: 7 }, { stage: "Blast", done: 2 }], [part("#5 Wall", 7, 10, 1), part("#6 Wall", 7, 10, 1), part("#3 Base", 10, 10, 0)]);
const cover = row("Top cover", 10, [{ stage: "Cut", done: 10 }, { stage: "Weld", done: 8 }]);
const finish = (component: string, day: string | null, over: Partial<FinishRow> = {}): FinishRow => ({
  line: "TR", mo: "MO/1", component, planned: 10, left: 1, holdStage: "Shot Blasting", queue: 1, pace: 1, workdays: 1, basis: day ? "pace" : "no pace", finish: day, due: "2026-12-10", lateBy: day ? 3 : null, late: !!day, href: "", ...over,
});

const end = (day: string | null): OrderEnd => ({ day, component: "Tank", at: "Welding", unknown: [] });
describe("one order's words", () => {
  it("names the missing parts with what is made of them, once when they are alike", () => {
    expect(missingWords(tank)).toBe("Missing parts 5 and 6, 7 of 10 each");
    expect(missingWords(row("Tank", 10, [{ stage: "Cut", done: 7 }], [part("#5 Wall", 7, 10, 1), part("#6 Rib", 14, 20, 2)]))).toBe("Missing parts 5 (7 of 10) and 6 (14 of 20)");
    expect(missingWords(cover)).toBe("");
  });
  it("says what waits after them", () => {
    expect(saysOf(tank)).toBe("Missing parts 5 and 6, 7 of 10 each. 3 still to cut. 5 are welded, waiting for shot blasting");
    expect(saysOf(cover)).toBe("2 are cut, waiting for welding");
  });
  it("puts the order in one sentence with the last component's day", () => {
    expect(orderSentence({ ordered: 10, left: 8 }, [tank, cover], end("2026-12-14"), 4)).toEqual({
      lead: "8 of 10 still to finish, 4 days late", rest: "Tank: missing parts 5 and 6, 7 of 10 each. 3 still to cut. 5 are welded, waiting for shot blasting. Expected finish 14 Dec",
    });
  });
  it("speaks of the component furthest behind, not of the one with the most pieces", () => {
    const hinge = row("Hinge cover", 30, [{ stage: "Cut", done: 21 }]), door = row("Door", 10, [{ stage: "Cut", done: 4 }]);
    expect(orderSentence({ ordered: 10, left: 6 }, [hinge, door], null, null).rest).toBe("Door: 6 still to cut");
  });
  it("speaks of the component Orders names, when several are as far behind (R031)", () => {
    const hinge = row("Hinge cover", 30, [{ stage: "Cut", done: 30 }, { stage: "Bend", done: 0 }]), door = row("Door", 10, [{ stage: "Cut", done: 4 }, { stage: "Bend", done: 0 }]);
    expect(orderSentence({ ordered: 10, left: 10 }, [hinge, door], null, null).rest).toContain("Hinge cover:");
    expect(orderSentence({ ordered: 10, left: 10 }, [hinge, { ...door, holdsOrder: true }], null, null).rest).toContain("Door: 6 still to cut");
  });
  it("says so when a component has too few papers: no day, or the soonest it can be", () => {
    const blind = [{ component: "Mono Box", at: "Cutting" }], says = (day: string | null) => orderSentence({ ordered: 10, left: 8 }, [tank], { ...end(day), unknown: blind }, null).rest;
    expect(says(null)).toContain("No expected finish: mono box has too few papers at cutting to say");
    expect(says("2026-12-14")).toContain("Not before 14 Dec: mono box has too few papers at cutting to say");
  });
  it("each component keeps its own day: of a BoM's orders the last, with no day when one has none", () => {
    const e = expectedOf([tank, cover], ["mo/1", "MO/2"], [finish("Tank", "2026-12-14"), finish("Top Cover", null), finish("Tank", "2027-01-01", { mo: "MO/2" })]);
    expect(Object.values(e).map((x) => x.day)).toEqual(["2027-01-01", null]);
  });
  it("a finished order has no more to say", () => {
    expect(orderSentence({ ordered: 10, left: 0 }, [row("Tank", 10, [{ stage: "Cut", done: 10 }])], null, null)).toEqual({ lead: "All 10 finished", rest: "" });
  });
});
