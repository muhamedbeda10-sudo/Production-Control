import { describe, expect, it } from "vitest";
import { checkBomParts, countByKind, partsGapsOf, type CheckLine } from "./bomPartsCheck";
import type { MapLineFields } from "./partsMap";

const line = (id: number, f: Partial<MapLineFields>): CheckLine => ({
  id, fields: { component: "Tank", partNo: id, name: `part ${id}`, pcs: 1, key: false, bent: false, libNames: [], group: [], ...f },
});
const TR_PARTS = ["Core", "Tank", "Top Cover", "Cable Box"];

describe("checkBomParts (#529; ADR 0112: map findings only)", () => {
  it("a clean TR BoM has no finding", () => {
    const maps = new Map([["b1", [line(1, { name: "Side", pcs: 2, libNames: ["Side"] })]]]);
    expect(checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: true }], maps, parts: TR_PARTS })).toEqual([]);
  });

  it("a TR BoM with no map is started with its first line", () => {
    const r = checkBomParts({ line: "TR", boms: [{ bom: "B1", hasMap: false }], maps: new Map(), parts: TR_PARTS });
    expect(r.map((i) => [i.map, i.kind, i.card])).toEqual([["B1", "noMap", { tool: "propose_parts_map_change", input: { kind: "add", line: "TR", map: "B1" } }]]);
  });

  it("box lines: map lines the parts maps refuse, on the line's generic maps once whatever the BoMs; a part # twice flags the later line", () => {
    const maps = new Map([["uss", [
      line(1, { component: "Frame", partNo: 1 }),
      line(2, { component: "Frame", partNo: 1 }),
      line(3, { component: "Nope", partNo: 2 }),
      line(4, { component: "Door", partNo: 3, pcs: 0 }),
    ]]]);
    const r = checkBomParts({ line: "LV", boms: [{ bom: "P1", hasMap: true }, { bom: "P2", hasMap: true }], maps, parts: ["Frame", "Door"] });
    expect(r.map((i) => [i.map, i.card?.input.line_id])).toEqual([["USS", 2], ["USS", 3], ["USS", 4]]);
    expect(r.every((i) => i.kind === "lineInvalid" && i.card?.input.line === "LV")).toBe(true);
    expect(r[0].what).toContain("Frame #1 is on this map already");
  });

  it("a meter box BoM's orders' FG map (its design's own, #731) is checked once, beside the generic one", () => {
    const maps = new Map([["fg-dmb-2", [line(1, { component: "BODY", partNo: 1 }), line(2, { component: "BODY", partNo: 1 })]]]);
    const r = checkBomParts({ line: "MB", boms: [{ bom: "D-2.3", hasMap: true, fgs: ["FG-DMB-2"] }, { bom: "D-2.3b", hasMap: true, fgs: ["FG-DMB-2"] }], maps, parts: ["BODY"] });
    expect(r.map((i) => [i.map, i.card?.input.line_id])).toEqual([["FG-DMB-2", 2]]);
  });

  it("a meter box BoM whose papers find no map lines is pointed at the MB map", () => {
    const r = checkBomParts({ line: "MB", boms: [{ bom: "DMB-4", hasMap: false }], maps: new Map(), parts: ["Box"] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: "noMap", card: { tool: "propose_parts_map_change", input: { kind: "add", line: "MB" } } });
    expect(r[0].fix).toContain("(MB)");
    expect(countByKind(r)).toEqual({ noMap: 1 });
  });
});

describe("partsGapsOf (#714: the Gaps tab's Parts maps rows)", () => {
  it("labels each finding, puts critical first and links the screen that fixes it", () => {
    const g = partsGapsOf("TR", [
      { map: "B2", kind: "lineInvalid", what: "w", fix: "f" },
      { map: "B1", kind: "noMap", what: "w", fix: "f" },
    ]);
    expect(g.map((x) => [x.label, x.critical, x.href])).toEqual([
      ["No parts map", true, "/admin/library?table=maps&line=TR&bom=B1"],
      ["Invalid map line", false, "/admin/library?table=maps&line=TR&bom=B2"],
    ]);
  });
});
