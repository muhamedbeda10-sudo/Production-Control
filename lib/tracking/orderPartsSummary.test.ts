import { describe, expect, it } from "vitest";
import { partsSummary, progressGrid } from "./orderPartsSummary";
import type { OrderParts } from "./engine/types";

describe("the Parts window's head (#1156)", () => {
  const st = (stage: string, plan: number, done: number) => ({ stage, plan, done, left: plan - done, nextUnit: null, parts: [], madeDay: 0, madeNight: 0 });
  const block = { components: [
    { component: "ENCLOSURE", stages: [st("Cutting", 25, 10), st("Welding", 25, 10), st("Delivery", 25, 0)] },
    { component: "SKID BASE", stages: [st("Cutting", 25, 5), st("Delivery", 25, 3)] },
  ] } as unknown as OrderParts;
  it("reads whole units left at the component furthest behind when no part line is listed", () => {
    expect(partsSummary(block)).toEqual({ partLines: 0, left: 0, missing: 0, unitsLeft: 25 });
  });
});

describe("Trace's Progress grid (#1172)", () => {
  const st = (stage: string, plan: number, done: number, parts: unknown[] = []) => ({ stage, plan, done, left: plan - done, nextUnit: null, parts, madeDay: 0, madeNight: 0 });
  const part = (no: number, needed: number, done: number, missing = false) => ({ key: `k${no}`, no, name: `P${no}`, perUnit: 2, needed, done, left: needed - done, loose: 0, next: missing ? 1 : 0, missing });
  const block = { components: [
    { component: "Core", stages: [st("", 26, 26)] },
    { component: "Cable Box", stages: [st("Cutting", 18, 18, [part(1, 36, 36)]), st("Painting", 18, 10, [part(1, 36, 20, true)]), st("Delivery", 18, 10), st("", 8, 8)] },
    { component: "Fins", stages: [st("Welding", 26, 26)] },
  ] } as unknown as OrderParts;
  const g = progressGrid(block);
  it("merges the stage columns in route order", () => {
    expect(g.stages).toEqual(["Cutting", "Welding", "Painting", "Delivery"]);
  });
  it("adds the units done at every stage to each stage, and keeps a component done everywhere as one cell", () => {
    const cable = g.rows[1];
    expect(cable.cells.Painting).toEqual({ plan: 26, done: 18, left: 8 });
    expect(cable.cells.Welding).toBeUndefined();
    expect(g.rows[0].allDone).toEqual({ plan: 26, done: 26, left: 0 });
    expect(g.rows[0].state).toBe("done");
  });
  it("lays a part's pieces by stage, and reads the row's first wait and state", () => {
    const cable = g.rows[1];
    expect(cable.parts).toHaveLength(1);
    expect(cable.parts[0].cells.Painting).toMatchObject({ plan: 36, done: 20, missing: true });
    expect(cable.wait).toEqual({ kind: "ready", units: 8, from: "Cutting" });
    expect(cable.state).toBe("missing");
    expect(cable.left).toBe(8);
  });
  it("adds the parts of the MOs done at every stage to each stage that lists the part (#1195)", () => {
    const done = { components: [
      { component: "Cable Box", stages: [st("Cutting", 18, 18, [part(1, 36, 36)]), st("Painting", 18, 10, [part(1, 36, 20)]), st("", 8, 8, [part(1, 16, 16), part(9, 16, 16)])] },
    ] } as unknown as OrderParts;
    const [p, only] = progressGrid(done).rows[0].parts;
    expect(only.cells.Painting).toMatchObject({ plan: 16, done: 16, left: 0 });
    expect(p.cells.Cutting).toMatchObject({ plan: 52, done: 52 });
    expect(p.cells.Painting).toMatchObject({ plan: 52, done: 36, left: 16 });
  });
});
