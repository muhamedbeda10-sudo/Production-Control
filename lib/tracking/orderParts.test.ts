import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, orderPartsOf, type Grid } from "./engine";
import { blocksOfBom, bomOfMo, partsOfBom, partsOfMo } from "./orderParts";
import type { OrderParts } from "./engine/types";
import { partsSummary } from "./orderPartsSummary";

// The Parts window (#390) reads the engine's Details tab blocks by name: the same pass builds both, so they never differ.
const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const out = ENG.computeAll({ ...inp, rd: ENG.logDays(inp)[0], shift: "" });
const all = orderPartsOf(out);

describe("orderPartsOf", () => {
  it("has a block per MO the Details tab lists, on every line", () => {
    const det = (out.det as { rows: Grid }).rows;
    expect(all.length).toBe(det.filter((r) => r[0] === "M").length);
    expect(new Set(all.map((b) => b.line))).toEqual(new Set(["TX", "MB", "LV"]));
  });

  it("gives the Details tab's part lines of the open stages, figure for figure", () => {
    const det = (out.det as { rows: Grid }).rows.filter((r) => r[0] === "D");
    const parts = all.flatMap((b) => b.components.flatMap((c) => c.stages.filter((s) => s.stage && s.left > 0).flatMap((s) => s.parts)));
    expect(parts.length).toBe(det.length);
    parts.forEach((p, i) => expect([p.perUnit, p.needed, p.done, p.left]).toEqual(det[i].slice(8, 12)));
  });

  it("lists a finished stage's parts (its key parts made), so a BoM's part rows sum the MOs its stage sums (#1195)", () => {
    let seen = 0;
    for (const b of all) for (const c of b.components) for (const s of c.stages) {
      if (s.left > 0 || !s.parts.length) continue;
      seen++;
      for (const p of s.parts) if (p.key) expect(p.done).toBe(p.needed); // a not-key part keeps its own papers (partPieces.ts)
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("needs plan qty x pieces per unit of every part, and stage figures add up", () => {
    for (const b of all) for (const c of b.components) for (const s of c.stages) {
      expect(s.left).toBe(Math.max(s.plan - s.done, 0));
      for (const p of s.parts) expect(p.needed).toBe(s.plan * p.perUnit);
    }
  });

  it("marks missing only key parts at the units made, once another key part is ahead", () => {
    let seen = 0;
    for (const b of all) for (const c of b.components) for (const s of c.stages) {
      const miss = s.parts.filter((p) => p.missing);
      if (!miss.length) continue;
      seen++;
      expect(s.done).toBeLessThan(s.plan);
      for (const p of miss) { expect(p.key).toBe(true); expect(Math.floor(p.done / p.perUnit)).toBeLessThanOrEqual(s.done); }
      expect(s.parts.some((p) => p.key && Math.floor(p.done / p.perUnit) > s.done)).toBe(true);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("gives every missing part the pieces short for the next unit, and none to a part ahead", () => {
    for (const b of all) for (const c of b.components) for (const s of c.stages) for (const p of s.parts) {
      if (p.missing) expect(p.next).toBeGreaterThan(0);
      if (!p.key || s.done >= s.plan || p.perUnit <= 0) expect(p.next).toBeNull();
      else expect(p.next).toBe(Math.max((s.done + 1) * p.perUnit - p.done, 0));
    }
    for (const b of all) for (const c of b.components) for (const s of c.stages) {
      expect(s.nextUnit).toBe(s.stage !== "" && s.done < s.plan ? s.done + 1 : null);
    }
  });
});

describe("partsOfMo", () => {
  const tx = all.find((b) => b.line === "TX" && b.mo)!;
  it("finds an MO on its line only, whatever its case and spaces", () => {
    expect(partsOfMo(all, "TR", ` ${tx.mo.toLowerCase()} `).map((b) => b.key)).toContain(tx.key);
    expect(partsOfMo(all, "LV", tx.mo)).toEqual([]);
    expect(partsOfMo(all, "TR", "")).toEqual([]);
  });
  it("sums what is left and missing", () => {
    const s = partsSummary(tx);
    expect(s.left).toBeGreaterThanOrEqual(0);
    expect(s.missing).toBeLessThanOrEqual(s.partLines);
  });
});

// a block as the engine gives it, small enough to sum by hand
const block = (mo: string, plan: number, units: number, d1: number, d2: number): OrderParts => ({
  key: mo, line: "TX", mo, soi: "", fgBom: "FG-1", bom: "B1", month: "Dec", plannedQty: plan, status: "", outside: [],
  components: [{ component: "Core frame", stages: [{ stage: "Cutting", plan, done: units, left: plan - units, nextUnit: units < plan ? units + 1 : null, madeDay: 0, madeNight: 0, parts: [
    { no: 1, name: "Leg", key: true, perUnit: 2, needed: plan * 2, done: d1, left: plan * 2 - d1, next: null, missing: false, loose: 0 },
    { no: 2, name: "Yoke", key: true, perUnit: 4, needed: plan * 4, done: d2, left: plan * 4 - d2, next: null, missing: false, loose: 0 },
  ] }] }],
});

describe("partsOfBom", () => {
  it("sums the MOs and marks the next unit over the BoM's pieces pooled", () => {
    const t = partsOfBom("B1", [block("MO-A", 4, 4, 8, 16), block("MO-B", 6, 1, 5, 6)])!;
    const s = t.components[0].stages[0];
    expect([t.plannedQty, s.plan, s.done, s.left]).toEqual([10, 10, 5, 5]);
    const [leg, yoke] = s.parts;
    expect([leg.needed, leg.done, leg.left]).toEqual([20, 13, 7]);
    // unit 6 of the BoM: Leg has 13 >= 12 pieces, Yoke 22 of 24
    expect([leg.next, leg.missing, yoke.next, yoke.missing, s.nextUnit]).toEqual([0, false, 2, true, null]);
  });
  it("keeps the MOs that finished a component at every stage on its own line, out of the pool", () => {
    const done: OrderParts = { ...block("MO-C", 3, 3, 6, 12), components: [{ component: "Core frame", stages: [{ stage: "", plan: 3, done: 3, left: 0, nextUnit: null, parts: [], madeDay: 0, madeNight: 0 }] }] };
    const [cut, all] = partsOfBom("B1", [done, block("MO-B", 6, 1, 5, 6)])!.components[0].stages;
    expect([cut.stage, cut.plan, cut.done, all.stage, all.plan]).toEqual(["Cutting", 6, 1, "", 3]);
    expect(cut.parts[1].next).toBe(2); // MO-B alone: unit 2 needs 8 Yoke pieces, 6 made
  });
  it("caps an MO recorded past its plan, never lets one MO's extra pieces hide another's left", () => {
    const t = partsOfBom("B1", [block("MO-A", 4, 5, 12, 16), block("MO-B", 6, 1, 1, 6)])!;
    const [leg, yoke] = t.components[0].stages[0].parts;
    expect([leg.left, leg.next, leg.missing]).toEqual([11, 0, false]); // MO-A 0 (4 over), MO-B 11; pool unit 6 needs 12, 13 made
    expect([yoke.next, yoke.missing]).toEqual([2, true]);
  });
  it("judges a part only over the MOs that list it", () => {
    const b = block("MO-B", 6, 1, 5, 6);
    const onlyLeg: OrderParts = { ...b, key: "MO-D", mo: "MO-D", components: [{ component: "Core frame", stages: [{ ...b.components[0].stages[0], parts: [b.components[0].stages[0].parts[0]] }] }] };
    const [leg, yoke] = partsOfBom("B1", [block("MO-A", 4, 4, 8, 16), onlyLeg])!.components[0].stages[0].parts;
    expect([yoke.needed, yoke.next, yoke.missing]).toEqual([16, null, false]); // MO-A's Yoke is complete (its plan made)
    expect(leg.needed).toBe(20);
  });
  it("puts the stages in the engine's order", () => {
    const b = block("MO-A", 4, 4, 8, 16), weld = { ...b.components[0].stages[0], stage: "Welding", parts: [] };
    const t = partsOfBom("B1", [{ ...b, components: [{ component: "Core frame", stages: [weld] }] }, block("MO-B", 6, 1, 5, 6)])!;
    expect(t.components[0].stages.map((s) => s.stage)).toEqual(["Cutting", "Welding"]);
  });
  it("is null with no MO", () => expect(partsOfBom("B1", [])).toBeNull());
});

describe("blocksOfBom / bomOfMo", () => {
  const tx = all.find((b) => b.line === "TX" && b.mo)!;
  const rows = [{ mo: tx.mo, bom: "B-9" }, { mo: "nobody", bom: "B-9" }, { mo: "other", bom: "B-1" }];
  it("takes a BoM's MOs from the tracker rows, on its line only", () => {
    expect(blocksOfBom(all, "TR", " b-9 ", rows).map((b) => b.key)).toEqual(partsOfMo(all, "TR", tx.mo).map((b) => b.key));
    expect(blocksOfBom(all, "LV", "B-9", rows)).toEqual([]);
    expect(blocksOfBom(all, "TR", "", rows)).toEqual([]);
  });
  it("finds an MO's BoM", () => {
    expect(bomOfMo(rows, tx.mo.toLowerCase())).toBe("B-9");
    expect(bomOfMo(rows, "missing")).toBeNull();
  });
});

describe("partsOfBom: what the unit does not count (#871)", () => {
  it("sums each outside component over the MOs, apart from the stages", () => {
    const a = { ...block("MO-A", 4, 4, 8, 16), outside: [{ component: "Mono Frame", stage: "Delivery", plan: 4, done: 1 }] };
    const b = { ...block("MO-B", 6, 1, 5, 6), outside: [{ component: "Mono Frame", stage: "Delivery", plan: 6, done: 0 }] };
    const t = partsOfBom("B1", [a, b])!;
    expect(t.outside).toEqual([{ component: "Mono Frame", stage: "Delivery", plan: 10, done: 1 }]);
    expect(t.components.map((c) => c.component)).toEqual(["Core frame"]);
  });
});
