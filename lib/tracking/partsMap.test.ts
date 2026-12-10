import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { bomsWithoutMap, hasPartsMap, mappedModels, seedPartsMap, seedSignature, type LibraryPart } from "./partsMap";

// The Parts Map's writer (#268): a BoM with no map lines gets them seeded from the cutting library. The fixture is the
// inputs of 09-12 (16 of the TX plan's 70 BoMs have no map, among them 12011E18M14).

const root = new URL("../../", import.meta.url);
let inp: TrackInputs;
beforeAll(() => { inp = JSON.parse(gunzipSync(readFileSync(new URL("tests/fixtures/tracking/inputs-2026-12-09.json.gz", root))).toString()); });

/** The library's cut parts of the repo (planner/10_TX_Library/tx_cut_parts.csv), as the planner's API serves them. */
function repoLibrary(): LibraryPart[] {
  const text = readFileSync(new URL("planner/10_TX_Library/tx_cut_parts.csv", root), "utf8").replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])) as unknown as LibraryPart);
}

const part = (model_id: string, assembly: string, part_name: string, qty: number, in_cut_set = "Yes"): LibraryPart =>
  ({ model_id, assembly, part_name, qty_per_unit: String(qty), in_cut_set, confidence: "High" });

describe("which BoMs have a parts map", () => {
  const pmap: Cell[][] = [["TX", "A1", "Core", 1, "Beam", 2], ["USS", "USS", "ENCLOSURE", 1, "Doors", 2], ["TX", "", "Core", 1, "x", 1]];

  it("a BoM, its FG or its line's generic lines, as the engine looks them up", () => {
    const m = mappedModels(pmap);
    expect([...m]).toEqual(["a1", "uss"]);
    expect(hasPartsMap(m, { bom: " a1 " })).toBe(true);
    expect(hasPartsMap(m, { bom: "B2", fg: "FG-1", line: "USS" })).toBe(true);
    expect(hasPartsMap(m, { bom: "B2", fg: "FG-1", line: "TX" })).toBe(false);
  });

  it("the BoMs with none, each once, in order", () => {
    expect(bomsWithoutMap(pmap, ["B2", "A1", "b2 ", "", "C3"])).toEqual(["B2", "C3"]);
  });

  it("16 of the TX plan's 70 BoMs on 09-12", () => {
    const P = ENG.PLAN.TX, boms = inp.plans.TX.slice(3).filter((r) => String(r[P.mo] ?? "").trim()).map((r) => r[P.bom]);
    expect(new Set(boms.map((b) => String(b).trim())).size).toBe(70);
    const gaps = bomsWithoutMap(inp.pmap, boms);
    expect(gaps.length).toBe(16);
    expect(gaps).toEqual(expect.arrayContaining(["12011E18M14", "78006E12M13"]));
  });
});

describe("seeding a map from the cutting library", () => {
  it("each cut part on the line its name has on the other BoMs; pieces summed; name, Key and Bent as most of them give", () => {
    const lib = [
      part("NEW1", "TC Top Cover", "Top plate", 1), part("NEW1", "TC Top Cover", "Lifting Lug", 2),
      part("NEW1", "CB Cable Box", "Main body", 1), part("NEW1", "CB Cable Box", "Main body", 1),
      part("NEW1", "TC Top Cover", "Handle rod", 2, "No"), part("NEW1", "TN Tank", "Mystery plate", 1), part("OTHER", "TC Top Cover", "Top plate", 9),
    ];
    const s = seedPartsMap("NEW1", lib, inp.pmap);
    expect(s.libraryParts).toBe(5);
    expect(s.lines.map((l) => [l.component, l.partNo, l.name, l.pcs, l.key, l.bent])).toEqual([
      ["Top Cover", 1, "Top plate", 1, true, false],
      ["Top Cover", 2, "Lifting lug", 2, true, false],
      ["Cable Box", 1, "Main body / main sheet", 2, true, true],
    ]);
    expect(s.unplaced).toEqual([{ name: "Mystery plate", assembly: "TN Tank", qty: 1 }]);
    expect(s.rows[0]).toEqual(["TX", "NEW1", "Top Cover", 1, "Top plate", 1, "Top plate", "High", expect.stringContaining("#268"), "No", "as on the other BoMs", "Yes"]);
    expect(s.rows.every((r) => r.length === 12)).toBe(true);
    expect(seedSignature(s)).toBe(JSON.stringify(s.rows));
  });

  it("the repo's library seeds back the maps the sheet's audit made: each BoM left out of its own seed", () => {
    const lib = repoLibrary(), tx = inp.pmap.filter((r) => r[0] === "TX");
    let lines = 0, found = 0, samePcs = 0;
    for (const bom of new Set(tx.map((r) => String(r[1])))) {
      const have = tx.filter((r) => r[1] === bom), seed = seedPartsMap(bom, lib, inp.pmap);
      const got = new Map(seed.lines.map((l) => [`${l.component}|${l.partNo}`, l]));
      for (const r of have) {
        lines++;
        const l = got.get(`${r[2]}|${r[3]}`);
        if (l) { found++; if (l.pcs === r[5]) samePcs++; }
      }
    }
    // 1582 lines: 97% seeded on the same line, 96% with the same pieces per unit
    expect(lines).toBe(1582);
    expect(found / lines).toBeGreaterThan(0.95);
    expect(samePcs / lines).toBeGreaterThan(0.94);
  });

  it("none of the 16 BoMs with no map is in the repo's library: the library needs them first", () => {
    const lib = repoLibrary();
    for (const bom of ["12011E18M14", "78006E12M13", "12015E13M15"]) expect(seedPartsMap(bom, lib, inp.pmap).libraryParts).toBe(0);
  });
});

describe("a BoM gains a map and its Parts # rows count as units (through the engine)", () => {
  const BOM = "12011E18M14", MO = "PF01/MO/48311";

  it("a Top Cover cutting paper with Parts # 1: pieces only before, a unit after", () => {
    const P = ENG.PLAN.TX, rd = inp.rd as number;
    const order = inp.plans.TX.find((r) => String(r[P.mo]).trim() === MO)!;
    expect(String(order[P.bom]).trim()).toBe(BOM);
    const paper: Cell[] = [rd, "Day", "Cutting", "Bodor 1 (B4-09)", order[P.fg], "Top Cover", 1, "", "1", MO, BOM];
    const withPaper: TrackInputs = { ...inp, rd, shift: "Day", log: [...inp.log, paper] };
    const cutOf = (out: ReturnType<typeof ENG.computeAll>) => {
      const line = out.result.plans.TX.find((l) => String(l.mo).trim() === MO)!;
      return line.parts.find((p) => p.part === "Top Cover")!.stages.find((s) => s.stage === "Cutting")!.done;
    };
    const before = ENG.computeAll(withPaper);
    expect(before.result.logChecks.at(-1)!.check).toMatch(/^✓ · no parts map for 12011E18M14 Top Cover/);

    const seed = seedPartsMap(BOM, [part(BOM, "TC Top Cover", "Top plate", 1)], inp.pmap);
    expect(seed.rows).toHaveLength(1);
    const after = ENG.computeAll({ ...withPaper, pmap: [...inp.pmap, ...seed.rows] });
    expect(after.result.logChecks.at(-1)!.check).toBe("✓");
    expect(cutOf(after)).toBe(cutOf(before) + 1);
  });
});
