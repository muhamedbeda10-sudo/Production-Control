import { describe, expect, it } from "vitest";
import { orderMapOf } from "./orderMap";
import type { NeedRow } from "./orderNeeds";

const need = (key: string, over: Partial<NeedRow>): NeedRow => ({ key, name: key, need: 10, stages: [{ stage: "Cut", done: 4 }, { stage: "Weld", done: 2 }], holds: "Cut", left: 8, words: "", parts: [], ...over });
describe("an order's map", () => {
  const part = (label: string, done: number, short: number) => ({ label, perUnit: 1, key: true, cells: { Cut: { done, plan: 10, short } } });
  const m = orderMapOf("M1", { ordered: 10, finished: 2 }, [
    need("Tank", { parts: [part("#1 wall", 4, 1), part("#2 base", 9, 0)] }), need("Box", { left: 3, holds: "Weld" }), need("Cover", { left: 0, holds: null }), need("Fins", { left: 0, holds: null, stages: [{ stage: "Weld", done: 10 }, { stage: "Delivered", done: 7 }] }),
  ], {}, 5);
  it("leads from the station over the missing part to the order", () => {
    expect(m.title).toBe("The tank holds it the most, at cutting");
    expect(m.pieces.filter((p) => p.worst).map((p) => p.name).sort()).toEqual(["Cutting", "M1", "Part 1", "Tank"]);
    expect(m.ties).toContainEqual({ from: "station|Weld", to: "component|Box", tone: "warning", holds: true });
    expect(m.pieces.find((p) => p.name === "Cover")).toMatchObject({ tone: "success", holds: false, under: "Finished" });
  });
  it("says what is done here and still to be delivered", () => {
    expect(m.pieces.find((p) => p.name === "Fins")).toMatchObject({ holds: false, under: "Done here, 3 to deliver" });
  });
  it("ties only pieces it draws, each drawn once", () => {
    const ids = m.pieces.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(m.ties.filter((t) => !ids.includes(t.from) || !ids.includes(t.to))).toEqual([]);
  });
});
