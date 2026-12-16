import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, closedNoPaperOf } from ".";
import { readInputsFile } from "../numberLock";

// The closed list (report source closedNoPaper): what a later stage or the MTR closed with its own papers short.
const inp = readInputsFile(fileURLToPath(new URL("../../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const out = ENG.computeAll(structuredClone(inp));
const list = closedNoPaperOf(out);

describe("closed without papers", () => {
  it("lists only what is short, never TR bending or a stage off the component's route", () => {
    expect(list.length).toBeGreaterThan(0);
    for (const r of list) {
      expect(r.short).toBeGreaterThan(0);
      expect(r.counted).toBeGreaterThanOrEqual(r.papers + r.short);
      expect(r.line === "TX" && r.stage === "Bending").toBe(false);
    }
    expect(list.some((r) => r.line === "TX" && r.component === "Core" && r.stage === "Painting")).toBe(false);
  });
  it("holds every stage Paper gaps lists below a later stage, at least as short", () => {
    const at = new Map(list.filter((r) => r.partsNo === null).map((r) => [`${r.mo}|${r.component}|${r.stage}`, r.short]));
    const below = out.result.papers.below.filter((b) => !(b.stage === "Bending" && b.line === "TX"));
    expect(below.length).toBeGreaterThan(0);
    for (const b of below) if (at.has(`${b.mo}|${b.part}|${b.stage}`)) expect(at.get(`${b.mo}|${b.part}|${b.stage}`)!).toBeGreaterThanOrEqual(b.open);
    expect(below.filter((b) => at.has(`${b.mo}|${b.part}|${b.stage}`)).length / below.length).toBeGreaterThan(0.9);
  });
  it("lists the not-key parts and TR shot blasting under painting", () => {
    expect(list.some((r) => r.unit === "pcs" && r.partsNo !== null)).toBe(true);
    expect(list.some((r) => r.stage === "Shot Blasting" && r.closedBy.startsWith("Painting"))).toBe(true);
  });
  it("is empty under a shift", () => {
    expect(closedNoPaperOf(ENG.computeAll({ ...structuredClone(inp), shift: "Day" }))).toEqual([]);
  });
});
