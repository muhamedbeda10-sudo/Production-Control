import { describe, expect, it } from "vitest";
import { moWaitsOn, stageWaits, type WaitStage } from "./stageWaits";

const st = (stage: string, plan: number, done: number, parts: WaitStage["parts"] = []): WaitStage => ({ stage, plan, done, parts });
const part = (no: number, missing: boolean, next: number | null) => ({ no, name: `P${no}`, missing, next });

describe("stageWaits (#475)", () => {
  it("a stage takes what the stage before made beyond its own units", () => {
    expect(stageWaits([st("Cutting", 10, 6), st("Welding", 10, 4)])[1]).toEqual({ kind: "ready", units: 2, from: "Cutting" });
  });
  it("nothing ready: it waits on the stage before and the parts holding that stage's next unit back", () => {
    const w = stageWaits([st("Cutting", 10, 4, [part(1, false, 0), part(3, true, 2)]), st("Welding", 10, 4)]);
    expect(w[1]).toEqual({ kind: "waits", on: "Cutting", parts: [{ no: 3, name: "P3", short: 2 }] });
  });
  it("the first stage waits on its own missing parts; a done stage waits on nothing", () => {
    const w = stageWaits([st("Cutting", 5, 2, [part(2, true, 1)]), st("Painting", 5, 5), st("", 5, 5)]);
    expect(w[0]).toEqual({ kind: "waits", on: "Cutting", parts: [{ no: 2, name: "P2", short: 1 }] });
    expect(w[1]).toEqual({ kind: "done" });
    expect(w[2]).toEqual({ kind: "done" });
  });
  it("what is ready never passes the stage's plan", () => {
    expect(stageWaits([st("Cutting", 12, 12), st("Welding", 10, 7)])[1]).toEqual({ kind: "ready", units: 3, from: "Cutting" });
  });
  it("no part marked missing (all even): every part still short for the next unit holds it back", () => {
    const w = stageWaits([st("Cutting", 21, 14, [part(1, false, 1), part(6, false, null), part(7, false, 2)])]);
    expect(w[0]).toEqual({ kind: "waits", on: "Cutting", parts: [{ no: 1, name: "P1", short: 1 }, { no: 7, name: "P7", short: 2 }] });
  });
});

describe("moWaitsOn (#1078)", () => {
  const comp = (component: string, ...st: [string, number, number][]) => ({ component, stages: st.map(([stage, plan, done]) => ({ stage, plan, done })) });
  it("groups the components by the stage they wait at, the earliest stage first", () => {
    expect(moWaitsOn([
      comp("Tank", ["Cutting", 1, 1], ["Painting", 1, 1], ["Delivery", 1, 0]),
      comp("Core", ["Cutting", 1, 0], ["Welding", 1, 0]),
      comp("Top Cover", ["Cutting", 1, 1], ["Delivery", 1, 0]),
      comp("Fins", ["Welding", 1, 1]),
    ], ["Cutting", "Welding", "Painting", "Delivery"])).toBe("Cutting: Core 0/1 | Delivery: Tank 0/1 · Top Cover 0/1");
  });
  it("is null when every component is done", () => {
    expect(moWaitsOn([comp("Tank", ["", 1, 1])], [])).toBeNull();
  });
});
