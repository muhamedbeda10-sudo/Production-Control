import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, orderPartsOf, PMAP_COLS, type Cell, type OrderParts } from "./engine";
import { cuttingOrders } from "./cuttingOrders";

// Free nesting from orders (#392): what is left to cut per MO and part #, from the engine's Parts window blocks (#390)
// and the parts map's drawings (#391). A real day of the factory, and small cases for the rules.
const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const out = ENG.computeAll({ ...inp, rd: ENG.logDays(inp)[0], shift: "" });
const all = orderPartsOf(out);

const pmapRow = (model: string, component: string, no: number, pcs: number, libNames: string, name = ""): Cell[] => {
  const r: Cell[] = Array(12).fill("");
  r[PMAP_COLS.line] = "TX"; r[PMAP_COLS.model] = model; r[PMAP_COLS.component] = component; r[PMAP_COLS.partNo] = no; r[PMAP_COLS.name] = name; r[PMAP_COLS.pcs] = pcs; r[PMAP_COLS.libNames] = libNames;
  return r;
};
const block = (o: Partial<OrderParts>): OrderParts => ({ key: "TX-1", line: "TX", mo: "PF01/MO/1", soi: "S1-1", fgBom: "FG-M1", bom: "M1", month: "Dec-2026", plannedQty: 3, status: "In Progress", components: [], ...o });

describe("cuttingOrders", () => {
  it("lists the TR orders with pieces left at Cutting, and only those", () => {
    const list = cuttingOrders(all, inp.pmap);
    expect(list.length).toBeGreaterThan(10);
    for (const o of list) {
      expect(o.bom).not.toBe("");
      for (const c of o.components) { expect(c.left).toBeGreaterThan(0); expect(c.parts).toEqual([]); }
    }
    const tx = all.filter((b) => b.line === "TX");
    const open = tx.filter((b) => b.components.some((c) => c.stages.some((s) => s.stage === "Cutting" && s.left > 0)));
    expect(list.map((o) => o.mo)).toEqual(open.map((b) => b.mo));
  });

  it("gives a picked MO's part lines with the engine's figures, loose pieces included", () => {
    const [got] = cuttingOrders(all, inp.pmap, ["pf01/mo/46492 "]);
    expect(got.mo).toBe("PF01/MO/46492");
    const cb = got.components.find((c) => c.component === "Cable Box")!;
    expect([cb.plan, cb.cut, cb.left]).toEqual([21, 14, 7]);
    const gland = cb.parts.find((p) => p.no === 7)!;
    expect([gland.perUnit, gland.needed, gland.cut, gland.left]).toEqual([2, 42, 28, 14]);
    expect(gland.libNames.length).toBeGreaterThan(0); // its drawings in the cutting library (the parts map's links)
    const engine = all.find((b) => b.mo === got.mo)!.components.find((c) => c.component === "Cable Box")!.stages.find((s) => s.stage === "Cutting")!;
    expect(cb.parts.map((p) => [p.no, p.cut, p.left])).toEqual(engine.parts.map((p) => [p.no, p.done, p.left]));
  });

  it("links a part # to its drawings by BoM, component and part #; a part # with none has none", () => {
    const b = block({ components: [{ component: "Core Frame", stages: [{ stage: "Cutting", plan: 3, done: 1, left: 2, nextUnit: 2, parts: [
      { no: 1, name: "Upper beam", key: true, perUnit: 2, needed: 6, done: 3, left: 3, next: null, missing: false },
      { no: 2, name: "Lower beam", key: true, perUnit: 2, needed: 6, done: 6, left: 0, next: null, missing: false },
      { no: 3, name: "Stiffener", key: false, perUnit: 4, needed: 12, done: 0, left: 12, next: null, missing: false },
    ] }] }] });
    const pmap = [pmapRow("m1", "Core", 1, 2, "HV beam / LV beam", "Upper beam"), pmapRow("M1", "Core", 2, 2, "Lower beam", "Lid"), pmapRow("M2", "Core", 3, 4, "Stiffener", "Stiffener")];
    const [o] = cuttingOrders([b], pmap, ["PF01/MO/1"]);
    // #2: the papers name another part under that number (another map): no drawings rather than the wrong ones
    expect(o.components[0].parts.map((p) => [p.no, p.left, p.libNames])).toEqual([[1, 3, ["HV beam", "LV beam"]], [2, 0, []], [3, 12, []]]);
  });

  it("leaves out an order cut in full, a component past Cutting, and the box lines", () => {
    const noMo = block({ mo: "", components: [{ component: "Tank", stages: [{ stage: "Cutting", plan: 3, done: 0, left: 3, nextUnit: null, parts: [] }] }] });
    expect(cuttingOrders([noMo], [])).toEqual([]); // a plan row with no MO cannot be picked
    const done = block({ components: [{ component: "Tank", stages: [{ stage: "", plan: 3, done: 3, left: 0, nextUnit: null, parts: [] }] }] });
    const later = block({ mo: "PF01/MO/2", components: [{ component: "Tank", stages: [{ stage: "Cutting", plan: 3, done: 3, left: 0, nextUnit: null, parts: [] }, { stage: "Welding", plan: 3, done: 1, left: 2, nextUnit: null, parts: [] }] }] });
    const lv = block({ line: "LV", mo: "PF01/MO/3", components: [{ component: "Panel", stages: [{ stage: "Cutting", plan: 3, done: 0, left: 3, nextUnit: null, parts: [] }] }] });
    expect(cuttingOrders([done, later, lv], [])).toEqual([]);
  });
});
