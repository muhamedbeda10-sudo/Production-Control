import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, orderPartsOf, type Grid } from "./engine";
import { partsOfMo } from "./orderParts";
import { partsSummary } from "./orderPartsSummary";

// The Parts window (#390) reads the engine's Details tab blocks by name: the same pass builds both, so they never differ.
const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const out = ENG.computeAll({ ...inp, rd: ENG.logDays(inp)[0], shift: "" });
const all = orderPartsOf(out);
const blocks = all;

describe("orderPartsOf", () => {
  it("has a block per MO the Details tab lists, on every line", () => {
    const det = (out.det as { rows: Grid }).rows;
    expect(blocks.length).toBe(det.filter((r) => r[0] === "M").length);
    expect(new Set(blocks.map((b) => b.line))).toEqual(new Set(["TX", "MB", "LV"]));
  });

  it("gives the Details tab's part lines, figure for figure", () => {
    const det = (out.det as { rows: Grid }).rows.filter((r) => r[0] === "D");
    const parts = blocks.flatMap((b) => b.components.flatMap((c) => c.stages.flatMap((s) => s.parts)));
    expect(parts.length).toBe(det.length);
    parts.forEach((p, i) => expect([p.perUnit, p.needed, p.done, p.left]).toEqual(det[i].slice(8, 12)));
  });

  it("needs plan qty x pieces per unit of every part, and stage figures add up", () => {
    for (const b of blocks) for (const c of b.components) for (const s of c.stages) {
      expect(s.left).toBe(Math.max(s.plan - s.done, 0));
      for (const p of s.parts) expect(p.needed).toBe(s.plan * p.perUnit);
    }
  });

  it("marks missing only key parts at the units made, once another key part is ahead", () => {
    let seen = 0;
    for (const b of blocks) for (const c of b.components) for (const s of c.stages) {
      const miss = s.parts.filter((p) => p.missing);
      if (!miss.length) continue;
      seen++;
      expect(s.done).toBeLessThan(s.plan);
      for (const p of miss) { expect(p.key).toBe(true); expect(Math.floor(p.done / p.perUnit)).toBeLessThanOrEqual(s.done); }
      expect(s.parts.some((p) => p.key && Math.floor(p.done / p.perUnit) > s.done)).toBe(true);
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe("partsOfMo", () => {
  const tx = blocks.find((b) => b.line === "TX" && b.mo)!;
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
