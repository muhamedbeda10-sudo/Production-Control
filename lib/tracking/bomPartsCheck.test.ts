import { describe, expect, it } from "vitest";
import { checkBomParts, countByKind, partsGapsOf, type CheckLine, type LaserRange } from "./bomPartsCheck";
import type { LibraryPart, MapLineFields } from "./partsMap";

const line = (id: number, f: Partial<MapLineFields>): CheckLine => ({
  id, fields: { component: "Tank", partNo: id, name: `part ${id}`, pcs: 1, key: false, bent: false, libNames: [], group: [], ...f },
});
const part = (p: Partial<LibraryPart>): LibraryPart => ({
  model_id: "B1", assembly: "TN Tank", part_name: "Side", qty_per_unit: 2, in_cut_set: "Yes", machine: "Bodor laser", thk_mm: 3, part_id: "B1-01", ...p,
});
const TR_PARTS = ["Core", "Tank", "Top Cover", "Cable Box"];
const LASERS: LaserRange[] = [{ code: "BOD1", thkMin: null, thkMax: null }];

describe("checkBomParts (#529)", () => {
  it("a clean TR BoM has no finding", () => {
    const maps = new Map([["b1", [line(1, { name: "Side", pcs: 2, libNames: ["Side"] })]]]);
    expect(checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: true }], maps, parts: TR_PARTS, library: [part({})], lasers: LASERS })).toEqual([]);
  });

  it("a BoM with no map is seeded from the library, one with no cut parts gets them first", () => {
    const r = checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: false }, { bom: "B2", hasMap: false }], maps: new Map(), parts: TR_PARTS, library: [part({})], lasers: LASERS });
    expect(r.map((i) => [i.map, i.kind, i.card?.tool ?? null])).toEqual([
      ["B1", "noMap", "propose_parts_map_seed"],
      ["B2", "noCutParts", null],
      ["B2", "noMap", null],
    ]);
  });

  it("a laser part with no thickness or one no active laser cuts (ADR 0054); a part not in the cut set or not a laser's is left", () => {
    const library = [
      part({ part_id: "a", part_name: "Thin", thk_mm: "" }),
      part({ part_id: "b", part_name: "Thick", thk_mm: 20 }),
      part({ part_id: "c", part_name: "Saw bar", thk_mm: "", machine: "Saw" }),
      part({ part_id: "d", part_name: "Dropped", thk_mm: 30, in_cut_set: "No (dropped)" }),
      part({ part_id: "e", part_name: "Mid", thk_mm: 5 }),
    ];
    const lasers: LaserRange[] = [{ code: "BOD1", thkMin: null, thkMax: 16 }, { code: "BOD2", thkMin: 1, thkMax: 5 }];
    const r = checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: false }], maps: new Map(), parts: TR_PARTS, library, lasers }).filter((i) => i.kind !== "noMap");
    expect(r.map((i) => [i.kind, i.card?.input.key])).toEqual([["noThickness", "a"], ["thicknessNotCut", "b"]]);
    expect(r[1].what).toContain("BOD1 0–16 mm");
    // every laser switched off: one finding, not one per part
    const off = checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: false }], maps: new Map(), parts: TR_PARTS, library, lasers: [] }).filter((i) => i.kind === "thicknessNotCut");
    expect(checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: false }], maps: new Map(), parts: TR_PARTS, library, lasers: [] }).filter((i) => i.kind === "noActiveLaser")).toHaveLength(1);
    expect(off).toEqual([]);
    // no laser known in Plant setup: no range to hold a thickness against
    expect(checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: false }], maps: new Map(), parts: TR_PARTS, library, lasers: null }).map((i) => i.kind)).not.toContain("thicknessNotCut");
  });

  it("a TR map's links to its cut parts: unlinked, unknown drawing, pieces that differ, a part on no line (#391)", () => {
    const library = [part({ part_name: "Side", qty_per_unit: 2 }), part({ part_id: "B1-02", part_name: "Bottom", qty_per_unit: 1 }), part({ part_id: "B1-03", part_name: "Lid", qty_per_unit: 1 })];
    const maps = new Map([["b1", [
      line(1, { name: "Side", pcs: 4, libNames: ["Side"] }),
      line(2, { name: "Bottom", libNames: [] }),
      line(3, { name: "Rib", libNames: ["Rib"] }),
    ]]]);
    const r = checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: true }], maps, parts: TR_PARTS, library, lasers: LASERS });
    expect(r.map((i) => i.kind)).toEqual(["piecesDiffer", "lineUnlinked", "unknownDrawing", "partOnNoLine", "partOnNoLine"]);
    expect(r[0].card).toEqual({ tool: "propose_parts_map_change", input: { kind: "edit", line: "TR", line_id: 1, set: { pcs: 2 } } });
    expect(r[3].card?.input).toMatchObject({ kind: "add", map: "B1", set: { component: "Tank", name: "Bottom", pcs: 1, drawings: ["Bottom"] } });
  });

  it("a name cut in two assemblies: each line counts its own, the other assembly's part left on no line is named once", () => {
    const library = [
      part({ part_id: "a", assembly: "TC Top Cover", part_name: "Lifting lug", qty_per_unit: 2 }),
      part({ part_id: "b", assembly: "CB Cable Box", part_name: "Lifting lug", qty_per_unit: 1, size_text: "3thx50x40" }),
      part({ part_id: "c", assembly: "CB Cable Box", part_name: "Lifting lug", qty_per_unit: 1, size_text: "3thx60x40" }),
    ];
    const maps = new Map([["b1", [line(1, { component: "Top Cover", name: "Lug", pcs: 2, libNames: ["Lifting lug"] })]]]);
    const r = checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: true }, { bom: "b1 ", hasMap: true }], maps, parts: TR_PARTS, library, lasers: LASERS });
    expect(r.map((i) => i.kind)).toEqual(["partOnNoLine"]);
    expect(r[0].what).toBe("Cut part Lifting lug (Cable Box) 3thx50x40, 3thx60x40 × 2 is on no line of the map: its pieces are never counted.");
  });

  it("box lines: map lines the parts maps refuse, on the line's generic maps once whatever the BoMs; a part # twice flags the later line", () => {
    const maps = new Map([["uss", [
      line(1, { component: "Frame", partNo: 1 }),
      line(2, { component: "Frame", partNo: 1 }),
      line(3, { component: "Nope", partNo: 2 }),
      line(4, { component: "Door", partNo: 3, pcs: 0 }),
    ]]]);
    const r = checkBomParts({ line: "LV", boms: [{ bom: "P1", hasMap: true }, { bom: "P2", hasMap: true }], maps, parts: ["Frame", "Door"], library: [], lasers: null });
    expect(r.map((i) => [i.map, i.card?.input.line_id])).toEqual([["USS", 2], ["USS", 3], ["USS", 4]]);
    expect(r.every((i) => i.kind === "lineInvalid" && i.card?.input.line === "LV")).toBe(true);
    expect(r[0].what).toContain("Frame #1 is on this map already");
  });

  it("a meter box BoM's orders' FG map (its design's own, #731) is checked once, beside the generic one", () => {
    const maps = new Map([["fg-dmb-2", [line(1, { component: "BODY", partNo: 1 }), line(2, { component: "BODY", partNo: 1 })]]]);
    const r = checkBomParts({ line: "MB", boms: [{ bom: "D-2.3", hasMap: true, fgs: ["FG-DMB-2"] }, { bom: "D-2.3b", hasMap: true, fgs: ["FG-DMB-2"] }], maps, parts: ["BODY"], library: [], lasers: null });
    expect(r.map((i) => [i.map, i.card?.input.line_id])).toEqual([["FG-DMB-2", 2]]);
  });

  it("a meter box BoM whose papers find no map lines is pointed at the MB map", () => {
    const r = checkBomParts({ line: "MB", boms: [{ bom: "DMB-4", hasMap: false }], maps: new Map(), parts: ["Box"], library: [], lasers: null });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: "noMap", card: { tool: "propose_parts_map_change", input: { kind: "add", line: "MB" } } });
    expect(r[0].fix).toContain("(MB)");
    expect(countByKind(r)).toEqual({ noMap: 1 });
  });
});

describe("partsGapsOf (#714: the Gaps tab's Parts maps rows)", () => {
  it("labels each finding, puts critical first and links the screen that fixes it", () => {
    const g = partsGapsOf("TR", [
      { map: "B2", kind: "noThickness", what: "w", fix: "f" },
      { map: "B1", kind: "noMap", what: "w", fix: "f" },
      { kind: "noActiveLaser", what: "w", fix: "f" },
    ]);
    expect(g.map((x) => [x.label, x.critical, x.href])).toEqual([
      ["No active laser", true, "/admin/plant"],
      ["No parts map", true, "/admin/library?table=maps&line=TR&bom=B1"],
      ["No thickness", false, "/admin/library?table=parts&model=B2"],
    ]);
  });
});
