import { describe, expect, it } from "vitest";
import { movedByDay } from "./dayMoves";
import type { NeedRow } from "./orderNeeds";
import { holdOf, needsOn, onlyKept, paperPartOf, pushOf, stagesOf, type DayStage } from "./panelSays";

const row = (key: string, name: string, need: number, stages: NeedRow["stages"]): NeedRow => ({ key, name, need, stages, parts: [], words: "", holds: stages.find((s) => s.done < need)?.stage ?? null, left: need - Math.min(need, stages.at(-1)!.done) });
const tank = row("tank", "Tank", 10, [{ stage: "Cut", done: 10 }, { stage: "Weld", done: 6 }, { stage: "Blast", done: 2 }]);
const cover = row("cover", "Top cover", 10, [{ stage: "Cut", done: 3 }, { stage: "Weld", done: 0 }]);
const f = { ordered: 10, left: 8, delivered: null };

describe("what to push on an order", () => {
  it("names the component and the station the lists name, and whom to call", () => {
    const push = pushOf([tank, cover], f, { held: "Welding", heldPart: "Tank", facts: [] }, true);
    expect(push).toMatchObject({ title: "Weld the tanks: 4 of 10 left", call: "Welding", tone: "bad", key: "tank" });
    expect(push.says).toContain("4 are cut and waiting for it.");
  });
  it("falls back to the one furthest behind, and says none when nothing is done", () => {
    expect(holdOf([tank, cover], null)?.row.name).toBe("Top cover");
    expect(pushOf([row("t", "Tank", 2, [{ stage: "Cut", done: 0 }])], { ...f, left: 2 }, null, false)).toMatchObject({ title: "Cut the tanks: none of 2 is cut", tone: "mid" });
  });
  it("calls no one for a closed or a held order", () => {
    expect(pushOf([tank], f, { held: "closed", heldPart: "", facts: [] }, false).call).toBeNull();
    expect(pushOf([tank], f, { held: "hold", heldPart: "", facts: [] }, false).call).toBeNull();
  });
  it("a made order waits for Area 2 only while some of it is still here", () => {
    const made = [row("t", "Tank", 2, [{ stage: "Cut", done: 2 }])];
    expect(pushOf(made, { ordered: 2, left: 0, delivered: 1 }, null, false)).toMatchObject({ call: "Area 2" });
    expect(pushOf(made, { ordered: 2, left: 0, delivered: 2 }, null, false).call).toBeNull();
  });
});

describe("an order on an earlier day", () => {
  const facts: DayStage[] = [{ day: "d1", component: "Tank", stage: "Cutting", done: 4 }, { day: "d1", component: "Tank", stage: "Welding", done: 1 }];
  it("reads each stage off the day's facts, a component through all of its own as full", () => {
    expect(needsOn([tank], "TR", facts)[0].stages.map((s) => s.done)).toEqual([4, 1, 0]);
    expect(needsOn([tank], "TR", [{ day: "d1", component: "Tank", stage: "", done: 10 }])[0].stages.map((s) => s.done)).toEqual([10, 10, 10]);
  });
  it("leaves out a stage no day keeps, instead of a column of zeros", () => {
    expect(stagesOf(onlyKept([tank], facts))).toEqual(["Cut", "Weld"]);
    expect(stagesOf(onlyKept([tank], []))).toEqual(["Cut", "Weld", "Blast"]);
  });
  it("adds what each day moved; a correction adds nothing", () => {
    const at = (day: string, done: number): DayStage => ({ day, component: "Tank", stage: "Cutting", done });
    expect(movedByDay(["a", "b", "c"], [at("a", 2), at("b", 5), at("c", 4)])).toEqual([null, 3, 0]);
  });
  it("names a box's part as its paper does", () => {
    expect(paperPartOf("MB", { key: "BOX", name: "Box assy" })).toBe("BODY");
  });
});
