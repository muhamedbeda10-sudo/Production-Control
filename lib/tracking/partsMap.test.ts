import { parseCsv } from "@/lib/domain/csv";
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { TYPED_SOURCE, groupIssues, holderOf, libraryChoices, libraryLinks, linkedPart, libraryOfModel, bomsWithoutMap, byMapOrder, changedMapFields, editedMapCells, hasPartsMap, mapLineFields, mapLineIssues, mapRowSubject, mappedModels, planFgs, seedPartsMap, seedSignature, typedMapCells, type LibraryPart, type MapLineFields } from "./partsMap";
import { auditLineOf, rowSubject } from "./recordingLog";

// The Parts Map's writer (#268): a BoM with no map lines gets them seeded from the cutting library. The fixture is the
// inputs of 09-12 (16 of the TX plan's 70 BoMs have no map, among them 12011E18M14).

const root = new URL("../../", import.meta.url);
let inp: TrackInputs;
beforeAll(() => { inp = JSON.parse(gunzipSync(readFileSync(new URL("tests/fixtures/tracking/inputs-2026-12-09.json.gz", root))).toString()); });

/** The library's cut parts as they were beside the 09-12 inputs (a frozen copy of the planner's tx_cut_parts.csv: the
 *  planner is a separate application since ADR 0110 and its file moves on). */
function repoLibrary(): LibraryPart[] {
  const [head, ...body] = parseCsv(gunzipSync(readFileSync(new URL("tests/fixtures/tracking/tx-cut-parts-2026-12-09.csv.gz", root))).toString("utf8"));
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

  it("a box plan's FGs, one per order, with the map line their papers read (#731)", () => {
    const mb = planFgs(inp.plans.MB, "MB"), lv = planFgs(inp.plans.LV, "LV");
    expect(mb.length).toBeGreaterThan(0);
    expect(mb.every((f) => f.fg && f.line === "MB")).toBe(true);
    expect(lv.every((f) => f.fg && ["USS", "PSS"].includes(f.line))).toBe(true);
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

describe("a map line by hand (#386)", () => {
  const parts = ["Core", "Top Cover", "Tank", "Cable Box"];
  const row: Cell[] = ["TX", "10004E13M14", "Cable Box", 7, "Gland plates", 5, "Gland plate 1 / Gland plate 2", "Medium", "BOM export", "No", "flat", "Yes"];
  const f = (o: Partial<MapLineFields> = {}): MapLineFields => ({ component: "cable box", partNo: 8, name: " New  plate ", pcs: 2, key: false, bent: true, libNames: ["Gland plate 1", "Gland plate 2"], ...o });
  const none = new Map<string, Set<number>>();

  it("reads a stored row's fields", () => {
    expect(mapLineFields(row)).toEqual({ component: "Cable Box", partNo: 7, name: "Gland plates", pcs: 5, key: true, bent: false, libNames: ["Gland plate 1", "Gland plate 2"], group: [] });
    expect(mapLineFields(["TX", "B", "Core", "x", "", ""])).toMatchObject({ partNo: null, pcs: null, key: false, bent: false });
  });

  it("takes the parts list's spelling of the component", () => {
    expect(mapLineIssues(f(), parts, none)).toEqual({ issues: [], component: "Cable Box" });
  });

  it("refuses what the engine cannot read, or would silently drop", () => {
    const issues = (o: Partial<MapLineFields>, taken = none) => mapLineIssues(f(o), parts, taken).issues;
    expect(issues({ component: "" })).toEqual(["pick a component"]);
    expect(issues({ component: "Fins" })).toEqual(["Fins is not a part of this line's parts list"]);
    expect(issues({ partNo: null })).toEqual(["the part # is a whole number from 1 to 999"]);
    expect(issues({ partNo: 1.5 })).toHaveLength(1);
    expect(issues({ partNo: 0 })).toHaveLength(1);
    expect(issues({ name: "  " })).toEqual(["type the part's name"]);
    expect(issues({ pcs: 0 })).toEqual(["the pieces per unit are a number above 0, at most 9999"]);
    expect(issues({ pcs: null })).toHaveLength(1);
    // the engine keeps one line per model + component + part #: a second would replace the first
    expect(issues({ partNo: 7 }, new Map([["cable box", new Set([7])]]))).toEqual(["Cable Box #7 is on this map already"]);
    expect(issues({ partNo: 7 }, new Map([["core", new Set([7])]]))).toEqual([]);
  });

  it("an edit changes the typed fields and keeps the rest of the row", () => {
    const after = editedMapCells(row, f(), "Cable Box");
    // a person said so: "Typed"; Bent flipped, its old reason goes
    expect(after).toEqual(["TX", "10004E13M14", "Cable Box", 8, "New plate", 2, "Gland plate 1 / Gland plate 2", "Typed", "BOM export", "Yes", "", "No"]);
    expect(changedMapFields(row, after)).toEqual(["partNo", "name", "pcs", "key", "bent"]);
    expect(editedMapCells(row, mapLineFields(row), "Cable Box")[10]).toBe("flat");
    expect(changedMapFields(row, editedMapCells(row, mapLineFields(row), "Cable Box"))).toEqual([]);
    // a name's capitals are a change
    expect(changedMapFields(row, editedMapCells(row, { ...mapLineFields(row), name: "Gland Plates" }, "Cable Box"))).toEqual(["name"]);
  });

  it("a typed line is a full row of the Parts Map's columns, said to be typed", () => {
    expect(typedMapCells("USS", "USS", f({ component: "ENCLOSURE", libNames: [] }), "ENCLOSURE")).toEqual(["USS", "USS", "ENCLOSURE", 8, "New plate", 2, "", "Typed", TYPED_SOURCE, "Yes", "", "No"]);
  });

  it("names the row in Change history, on its line", () => {
    expect(mapRowSubject(row)).toBe("Parts map 10004E13M14 · Cable Box #7");
    expect(rowSubject("pmap", row)).toBe("Parts map 10004E13M14 · Cable Box #7");
    expect(["TX", "USS", "PSS", "MB"].map((l) => auditLineOf("pmap", [l, "M", "C", 1]))).toEqual(["TR", "LV", "LV", "MB"]);
  });

  it("orders the lines as the plan form does, then by part #", () => {
    const l = [{ component: "Tank", partNo: 2 }, { component: "Zeta", partNo: 1 }, { component: "Core", partNo: 3 }, { component: "Tank", partNo: 1 }];
    expect(l.sort(byMapOrder).map((x) => `${x.component}${x.partNo}`)).toEqual(["Core3", "Tank1", "Tank2", "Zeta1"]);
  });
});

describe("one parts list: a map line linked to its cut parts (#391)", () => {
  const lib: LibraryPart[] = [
    { model_id: "10004E13M14", assembly: "CB Cable Box", part_name: "Gland plate 1", qty_per_unit: 2, in_cut_set: "Yes", size_text: "3thx200x100", thk_mm: "3.0", material: "MS HR" },
    { model_id: "10004E13M14", assembly: "CB Cable Box", part_name: "Gland plate 2", qty_per_unit: 3, in_cut_set: "Yes", size_text: "3thx150x100", thk_mm: 3, material: "MS HR" },
    { model_id: "10004E13M14", assembly: "CB Cable Box", part_name: "Front cover", qty_per_unit: 1, in_cut_set: "Yes" },
    { model_id: "10004E13M14", assembly: "CB Cable Box", part_name: "Bought gasket", qty_per_unit: 1, in_cut_set: "No" },
    { model_id: "OTHER", assembly: "CB Cable Box", part_name: "Front cover", qty_per_unit: 1, in_cut_set: "Yes" },
  ];
  const mine = libraryOfModel(lib, " 10004e13m14 ");

  it("the BoM's cut parts only", () => {
    expect(mine.map((p) => p.part_name)).toEqual(["Gland plate 1", "Gland plate 2", "Front cover"]);
  });

  it("a name that is two cut parts links both, and a name twice counts once", () => {
    const two = [...mine, { model_id: "10004E13M14", assembly: "CB Cable Box", part_name: "Front Cover", qty_per_unit: 1, in_cut_set: "Yes", size_text: "3thx893x738" }];
    const { links } = libraryLinks([{ id: 1, libNames: ["Front cover", "front cover"], voided: null }], two);
    expect(links.get(1)!.parts.map((p) => p.size)).toEqual(["", "3thx893x738"]);
    expect(links.get(1)!.libPcs).toBe(2);
  });

  it("a name cut in two assemblies: the line's pieces are its own component's (#529)", () => {
    const lugs: LibraryPart[] = [
      { model_id: "B", assembly: "TC Top Cover", part_name: "Lifting lug", qty_per_unit: 2, in_cut_set: "Yes" },
      { model_id: "B", assembly: "CB Cable Box", part_name: "Lifting lug", qty_per_unit: 1, in_cut_set: "Yes" },
    ];
    const { links } = libraryLinks([
      { id: 1, libNames: ["Lifting lug"], component: "Top Cover", voided: null },
      { id: 2, libNames: ["Lifting lug"], component: "Core", voided: null },
    ], lugs);
    expect(links.get(1)).toMatchObject({ libPcs: 2 });
    expect(links.get(1)!.parts).toHaveLength(2); // both drawings still shown
    expect(links.get(2)!.libPcs).toBe(3); // none of its own component: all of them, as before
    // the Top Cover line alone takes the Top Cover's lug: the Cable Box's is on no line
    expect(libraryLinks([{ id: 1, libNames: ["Lifting lug"], component: "Top Cover", voided: null }], lugs).untaken.map((p) => p.assembly)).toEqual(["CB Cable Box"]);
  });

  it("one drawing, one line", () => {
    const fl = (libNames?: string[]): MapLineFields => ({ component: "Cable Box", partNo: 7, name: "Gland plates", pcs: 5, key: true, bent: false, libNames });
    const links = { library: null, elsewhere: new Set(["front cover"]) };
    expect(mapLineIssues(fl(["Gland plate 1", "Front cover"]), ["Cable Box"], new Map(), links).issues).toEqual(["Front cover is on another line of this map already"]);
    expect(mapLineIssues(fl(), ["Cable Box"], new Map(), links).issues).toEqual([]);
  });

  it("offers the BoM's cut parts by name, with the components they are", () => {
    const two = [...mine, { model_id: "10004E13M14", assembly: "CB Cable Box", part_name: "Front Cover", qty_per_unit: 1, in_cut_set: "Yes", size_text: "3thx893x738" }];
    const choices = libraryChoices(two.map(linkedPart));
    expect(choices.map((c) => [c.name, c.qty, c.components])).toEqual([["Gland plate 1", 2, ["cable box"]], ["Gland plate 2", 3, ["cable box"]], ["Front cover", 2, ["cable box"]]]);
    expect(choices[2].words).toEqual(["3thx893x738"]);
  });

  it("links a line to its drawings, adds their pieces, lists unknown names and what no live line takes", () => {
    const { links, untaken } = libraryLinks([
      { id: 1, libNames: ["gland plate 1", "Gland plate 2", "Gland plate 9"], voided: null },
      { id: 2, libNames: ["Front cover"], voided: { at: "x" } },
    ], mine);
    expect(links.get(1)).toEqual({
      parts: [{ name: "Gland plate 1", assembly: "CB Cable Box", size: "3thx200x100", thk: 3, material: "MS HR", qty: 2 }, { name: "Gland plate 2", assembly: "CB Cable Box", size: "3thx150x100", thk: 3, material: "MS HR", qty: 3 }],
      unknown: ["Gland plate 9"], libPcs: 5,
    });
    expect(links.get(2)!.libPcs).toBe(1);
    expect(untaken.map((p) => p.name)).toEqual(["Front cover"]); // a voided line takes nothing
  });

  it("refuses a link to a part the BoM's library does not cut", () => {
    const parts = ["Cable Box"], none = new Map<string, Set<number>>();
    const fl = (libNames: string[]): MapLineFields => ({ component: "Cable Box", partNo: 7, name: "Gland plates", pcs: 5, key: true, bent: false, libNames });
    const lib = (library: LibraryPart[] | null, kept?: Set<string>) => ({ library, elsewhere: new Set<string>(), kept });
    expect(mapLineIssues(fl(["Gland plate 1"]), parts, none, lib(mine)).issues).toEqual([]);
    expect(mapLineIssues(fl(["Bought gasket"]), parts, none, lib(mine)).issues).toEqual(["Bought gasket is not a cut part of this BOM in the cutting library"]);
    expect(mapLineIssues(fl(["Bought gasket"]), parts, none, lib(null)).issues).toEqual([]); // no library: not checked
    expect(mapLineIssues(fl(["Bought gasket"]), parts, none, lib(mine, new Set(["bought gasket"]))).issues).toEqual([]); // the line had it: it may stay
  });

  it("an edit writes the links, and a changed link is a change", () => {
    const row: Cell[] = ["TX", "10004E13M14", "Cable Box", 7, "Gland plates", 5, "Gland plate 1", "Medium", "BOM export", "No", "flat", "Yes"];
    const after = editedMapCells(row, { ...mapLineFields(row), libNames: ["Gland plate 1", "Gland plate 2"] }, "Cable Box");
    expect(after[6]).toBe("Gland plate 1 / Gland plate 2");
    expect(changedMapFields(row, after)).toEqual(["libNames"]);
    // the same drawings in another order or case are no change; left out, the row keeps its links
    expect(changedMapFields(after, editedMapCells(after, { ...mapLineFields(after), libNames: ["gland plate 2", "Gland plate 1"] }, "Cable Box"))).toEqual([]);
    const older: MapLineFields = { ...mapLineFields(row), libNames: undefined };
    expect(editedMapCells(row, older, "Cable Box")[6]).toBe("Gland plate 1");
  });
});

describe("a Part group (ADR 0100, #772): an old pooled line kept for its papers, counted on its single parts", () => {
  const f = (partNo: number, group: number[] = [], component = "Core"): Required<MapLineFields> => ({ component, partNo, name: `part ${partNo}`, pcs: 1, key: true, bent: false, libNames: [], group });
  const others = [f(14), f(15), f(3, [], "Tank"), f(9, [20])];
  it("holds single parts of its own component on the map", () => {
    expect(groupIssues(f(1, [14, 15]), "Core", others)).toEqual([]);
    expect(groupIssues(f(1, []), "Core", others)).toEqual([]);
    expect(groupIssues(f(1, [14, 3]), "Core", others).join()).toMatch(/#3 is not a line of Core/);
    expect(groupIssues(f(1, [1, 14]), "Core", others).join()).toMatch(/own part #/);
    expect(groupIssues(f(1, [14, 9]), "Core", others).join()).toMatch(/#9 is a group itself/);
    expect(groupIssues(f(20, [14]), "Core", others).join()).toMatch(/part of group #9/);
  });
  it("is written in its column, kept when an edit leaves it out, and shows in the changed fields", () => {
    const row = typedMapCells("TX", "B1", { ...f(1), group: [14, 15, 14] }, "Core");
    expect(mapLineFields(row).group).toEqual([14, 15]);
    const kept = editedMapCells(row, { component: "Core", partNo: 1, name: "renamed", pcs: 2, key: false, bent: false }, "Core");
    expect(mapLineFields(kept).group).toEqual([14, 15]);
    expect(changedMapFields(row, editedMapCells(row, { ...f(1), group: [] }, "Core"))).toContain("group");
    expect(holderOf(15, "core", [mapLineFields(row)])?.partNo).toBe(1);
  });
});
