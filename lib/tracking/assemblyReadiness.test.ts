import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, orderPartsOf, type OrderParts } from "./engine";
import { assemblyReadinessOf, kitBlocker } from "./assemblyReadiness";

const comp = (component: string, stages: [string, number][], parts: OrderParts["components"][number]["stages"][number]["parts"] = []) =>
  ({ component, stages: stages.map(([stage, done]) => ({ stage, plan: 6, done, left: Math.max(6 - done, 0), nextUnit: null, parts, madeDay: 0, madeNight: 0 })) });
const order = (...components: ReturnType<typeof comp>[]): OrderParts =>
  ({ key: "k", line: "TX", mo: "M", soi: "", fgBom: "", month: "", plannedQty: 6, status: "", bom: "B", components, outside: [] });

describe("brief 09: six sets of Tank, Top Cover, Core Frame, Cable Box", () => {
  it("cutting 6,6,6,5: five sets, Cable Box cutting holds the sixth", () => {
    const o = order(comp("Tank", [["Cutting", 6]]), comp("Top Cover", [["Cutting", 6]]), comp("Core Frame", [["Cutting", 6]]), comp("Cable Box", [["Cutting", 5]]));
    expect(kitBlocker(o, 5, 6)).toMatchObject({ component: "Cable Box", stage: "Cutting", wholeOrder: 1, releases: 1 });
  });
  it("welding 5,6,6,5: five sets, two components hold the sixth so one alone releases none", () => {
    const o = order(comp("Tank", [["Cutting", 6], ["Welding", 5]]), comp("Top Cover", [["Cutting", 6], ["Welding", 6]]), comp("Core Frame", [["Cutting", 6], ["Welding", 6]]), comp("Cable Box", [["Cutting", 6], ["Welding", 5]]));
    expect(kitBlocker(o, 5, 6)).toMatchObject({ component: "Tank", stage: "Welding", releases: 0 });
  });
  it("the earliest stage at the kits made is the cause, not a later stage not started", () => {
    const o = order(comp("Tank", [["Cutting", 5], ["Welding", 2], ["Painting", 0]]), comp("Top Cover", [["Cutting", 6], ["Welding", 6], ["Painting", 6]]));
    expect(kitBlocker(o, 0, 6)).toMatchObject({ component: "Tank", stage: "Painting" });
    expect(kitBlocker(o, 2, 6)).toMatchObject({ component: "Tank", stage: "Welding", releases: 4 });
  });
  it("names the key parts short for the next kit", () => {
    const parts = [{ no: 2, name: "", key: true, perUnit: 2, needed: 12, done: 10, left: 2, next: 2, missing: true, loose: 0 }, { no: 3, name: "", key: true, perUnit: 1, needed: 6, done: 6, left: 0, next: 0, missing: false, loose: 0 }];
    expect(kitBlocker(order(comp("Tank", [["Cutting", 5]], parts)), 5, 6)!.parts).toEqual([{ part: "#2", nextKit: 2, wholeOrder: 2 }]);
  });
  it("an order made in full has no blocker", () => {
    expect(kitBlocker(order(comp("Tank", [["Cutting", 6]])), 6, 6)).toBeNull();
  });
});

describe("on the recorded inputs", () => {
  const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
  const out = ENG.computeAll({ ...inp, rd: ENG.logDays(inp)[0], shift: "" });
  const r = assemblyReadinessOf(out, orderPartsOf(out), ENG.logDays(inp)[0]);
  it("lists open orders of all three lines with free = kits made less transferred", () => {
    for (const l of ["TR", "LV", "MB"] as const) expect(r.byLine[l].length).toBeGreaterThan(0);
    for (const o of r.byLine.TR) expect(o.free).toBe(Math.max(o.kits - (o.transferred ?? 0), 0));
    expect(r.byLine.LV.every((o) => o.transferred === null && o.free === o.kits)).toBe(true);
    expect([...r.byLine.TR, ...r.byLine.LV, ...r.byLine.MB].every((o) => o.kits < o.planned)).toBe(true);
  });
});

describe("#1109: a component is ready at its finish step, never at Delivery", () => {
  const finishOf = (_l: string, c: string) => (c === "Core" ? "Welding" : "Painting");
  it("a meter box component painted in full is ready though Delivery is never recorded", () => {
    const o = { ...order(comp("BODY", [["Cutting", 6], ["Welding", 6], ["Painting", 6], ["Delivery", 0]]), comp("M. D.", [["Cutting", 6], ["Welding", 6], ["Painting", 4], ["Delivery", 0]])), line: "MB" as const };
    expect(kitBlocker(o, 4, 6, finishOf)).toMatchObject({ component: "M. D.", stage: "Painting", releases: 2 });
  });
  it("the core is ready at welding", () => {
    const o = order(comp("Core", [["Cutting", 6], ["Welding", 6], ["Painting", 0], ["Delivery", 0]]), comp("Tank", [["Cutting", 6], ["Welding", 6], ["Painting", 5], ["Delivery", 0]]));
    expect(kitBlocker(o, 5, 6, finishOf)).toMatchObject({ component: "Tank", stage: "Painting" });
  });
});
