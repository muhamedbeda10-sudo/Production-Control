import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { TYPED_SOURCE, groupIssues, holderOf, byMapOrder, changedMapFields, editedMapCells, hasPartsMap, mapTreeOf, mapLineFields, mapLineIssues, mapNamesFor, mapRowSubject, mappedModels, planDesigns, planFgs, typedMapCells, type MapLineFields } from "./partsMap";
import { auditLineOf, rowSubject } from "./recordingLog";
import { BOX_DESIGN } from "./engine/layout";

// The Parts Map (#268, #386): which BoMs have one, and its lines typed by hand. The fixture is the inputs of 09-12 (16 of the TX plan's 70 BoMs have no map, among them 12011E18M14).

const root = new URL("../../", import.meta.url);
let inp: TrackInputs;
beforeAll(() => { inp = JSON.parse(gunzipSync(readFileSync(new URL("tests/fixtures/tracking/inputs-2026-12-09.json.gz", root))).toString()); });

describe("which BoMs have a parts map", () => {
  const pmap: Cell[][] = [["TX", "A1", "Core", 1, "Beam", 2], ["USS", "USS", "ENCLOSURE", 1, "Doors", 2], ["TX", "", "Core", 1, "x", 1]];

  it("a BoM, its FG or its line's generic lines, as the engine looks them up", () => {
    const m = mappedModels(pmap);
    expect([...m]).toEqual(["a1", "uss"]);
    expect(hasPartsMap(m, { bom: " a1 " })).toBe(true);
    expect(hasPartsMap(m, { bom: "B2", fg: "FG-1", line: "USS" })).toBe(true);
    expect(hasPartsMap(m, { bom: "B2", fg: "FG-1", line: "TX" })).toBe(false);
  });

  it("a box plan's FGs, one per order, with the map line their papers read (#731)", () => {
    const mb = planFgs(inp.plans.MB, "MB"), lv = planFgs(inp.plans.LV, "LV");
    expect(mb.length).toBeGreaterThan(0);
    expect(mb.every((f) => f.fg && f.line === "MB")).toBe(true);
    expect(lv.every((f) => f.fg && ["USS", "PSS"].includes(f.line))).toBe(true);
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

    const typed = typedMapCells("TX", BOM, { component: "Top Cover", partNo: 1, name: "Top plate", pcs: 1, key: true, bent: false }, "Top Cover");
    const after = ENG.computeAll({ ...withPaper, pmap: [...inp.pmap, typed] });
    expect(after.result.logChecks.at(-1)!.check).toBe("✓");
    expect(cutOf(after)).toBe(cutOf(before) + 1);
  });
});

describe("a box order's design map (#1165)", () => {
  const P = ENG.PLAN.MB;
  const row = (mo: string, fg: string, design: string): Cell[] => { const r: Cell[] = Array(P.key + 1).fill(""); r[P.mo] = mo; r[P.fg] = fg; r[BOX_DESIGN] = design; return r; };
  const plan = (...rows: Cell[][]): Cell[][] => [[], [], [], ...rows];

  it("only the designs that split one FG are maps of their own", () => {
    expect(planDesigns(plan(row("M1", "FG-P", "TMB-1"), row("M2", "fg-p", "TMB-2"), row("M3", "FG-D", "D1"), row("M4", "FG-D", "d1 ")), "MB"))
      .toEqual([{ design: "TMB-1", line: "MB" }, { design: "TMB-2", line: "MB" }]);
    expect(planDesigns(plan(row("", "FG-P", "TMB-1"), row("M2", "FG-P", "TMB-2")), "MB")).toEqual([]);
  });

  it("the maps an order's papers may count by, in the engine's order: its design, its FG, its line's; never another's", () => {
    const p = plan(row("M1", "FG-P", "TMB-1"), row("M2", "FG-P", "TMB-2"), row("M3", "FG-D", "D1"));
    expect(mapNamesFor("MB", p, { model: "TMB-2" })).toEqual(["TMB-2", "FG-P", "MB"]);
    expect(mapNamesFor("MB", p, { model: "FG-P", mo: "m2" })).toEqual(["TMB-2", "FG-P", "MB"]);
    expect(mapNamesFor("MB", p, { model: "FG-P" })).toEqual(["FG-P", "MB"]); // two designs, no order named
    expect(mapNamesFor("MB", p, { model: "FG-D", fg: "FG-D" })).toEqual(["FG-D", "MB"]); // a paper with no order reads no design
    expect(mapNamesFor("MB", p, { model: "D1", mo: "" })).toEqual(["D1", "FG-D", "MB"]);
    expect(mapNamesFor("LV", p, { model: "NOPE" })).toEqual(["NOPE"]);
    expect(mapNamesFor("TR", [], { model: "99001E11M11" })).toEqual(["99001E11M11"]);
  });

  it("a paper that names only its order reads the order's own map", () => {
    const T = ENG.PLAN.TX, tx: Cell[] = Array(T.key + 1).fill("");
    tx[T.mo] = "M9"; tx[T.bom] = "99001E11M11"; tx[T.fg] = "FG-T";
    expect(mapNamesFor("TR", plan(tx), { model: "", mo: "m9" })).toEqual(["99001E11M11", "FG-T"]);
    expect(mapNamesFor("TR", plan(tx), { model: "FG-T", fg: "FG-T", mo: "M9" })).toEqual(["FG-T", "99001E11M11"]);
    expect(mapNamesFor("TR", plan(tx), { model: "99002E11M11", mo: "M9" })).toEqual(["99002E11M11"]); // a BoM of its own
    expect(mapNamesFor("TR", plan(tx), { model: "", mo: "M8" })).toEqual([]);
    expect(mapNamesFor("TR", plan(tx), { model: "", mo: "" })).toEqual([]);
    expect(mapNamesFor("MB", plan(row("M1", "FG-P", "TMB-1")), { model: "", mo: "M1" })).toEqual(["TMB-1", "FG-P", "MB"]);
  });

  it("a Parts # paper of the order reads its design's map before its FG's", () => {
    const rd = inp.rd as number, at = inp.plans.MB.findIndex((r, i) => i > 2 && String(r[P.mo]).trim() && String(r[P.fg]).trim());
    const order = inp.plans.MB[at], mo = String(order[P.mo]).trim();
    const plans = { ...inp.plans, MB: inp.plans.MB.map((r, i) => (i === at ? Object.assign([...r], { [BOX_DESIGN]: "TMB-1" }) : r)) };
    const paper: Cell[] = [rd, "Day", "Cutting", "GF", order[P.fg], "BODY", 1, "", "99", mo, ""];
    const base: TrackInputs = { ...inp, plans, rd, shift: "Day", log: [...inp.log, paper] };
    expect(ENG.computeAll(base).result.logChecks.at(-1)!.check).toMatch(/Part # 99 not in the parts map/);
    const typed = typedMapCells("MB", "TMB-1", { component: "BODY", partNo: 99, name: "TMB main box", pcs: 1, key: true, bent: false }, "BODY");
    const after = ENG.computeAll({ ...base, pmap: [...inp.pmap, typed] }).result.logChecks.at(-1)!.check;
    expect(after).toMatch(/^✓/);
    expect(after).not.toMatch(/not in the parts map|no parts map/);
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

describe("a TR line's drawings (typed names, #848)", () => {
  it("one drawing, one line", () => {
    const fl = (libNames?: string[]): MapLineFields => ({ component: "Cable Box", partNo: 7, name: "Gland plates", pcs: 5, key: true, bent: false, libNames });
    const links = { elsewhere: new Set(["front cover"]) };
    expect(mapLineIssues(fl(["Gland plate 1", "Front cover"]), ["Cable Box"], new Map(), links).issues).toEqual(["Front cover is on another line of this map already"]);
    expect(mapLineIssues(fl(), ["Cable Box"], new Map(), links).issues).toEqual([]);
  });

  it("an edit writes the drawings, and a changed drawing is a change", () => {
    const row: Cell[] = ["TX", "10004E13M14", "Cable Box", 7, "Gland plates", 5, "Gland plate 1", "Medium", "BOM export", "No", "flat", "Yes"];
    const after = editedMapCells(row, { ...mapLineFields(row), libNames: ["Gland plate 1", "Gland plate 2"] }, "Cable Box");
    expect(after[6]).toBe("Gland plate 1 / Gland plate 2");
    expect(changedMapFields(row, after)).toEqual(["libNames"]);
    // the same drawings in another order or case are no change; left out, the row keeps its drawings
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

describe("mapTreeOf (#1194): component -> lines -> a Part group's parts", () => {
  const L = (id: number, component: string, partNo: number, group: number[] = [], voided: unknown = null) => ({ id, component, partNo, group, voided });
  const rows = [L(1, "ENCLOSURE", 1, [101, 102]), L(2, "ENCLOSURE", 3), L(3, "ENCLOSURE", 101), L(4, "ENCLOSURE", 102), L(5, "SKID", 1)];
  const ids = (t: ReturnType<typeof mapTreeOf<(typeof rows)[number]>>) => t.map((c) => [c.component, c.lines.map((l) => [l.row.id, l.parts.map((p) => p.id), l.viaParts])]);

  it("puts a group's parts under it, never at the component's level", () => {
    expect(ids(mapTreeOf(rows, rows))).toEqual([["ENCLOSURE", [[1, [3, 4], false], [2, [], false]]], ["SKID", [[5, [], false]]]]);
  });
  it("a filter that keeps only a part shows its group, opened, with that part", () => {
    expect(ids(mapTreeOf(rows, [rows[3]]))).toEqual([["ENCLOSURE", [[1, [4], true]]]]);
  });
  it("a filter that keeps the group keeps all its parts", () => {
    expect(ids(mapTreeOf(rows, [rows[0]]))).toEqual([["ENCLOSURE", [[1, [3, 4], false]]]]);
  });
  it("a part in two groups shows under each", () => {
    const two = [...rows, L(6, "ENCLOSURE", 4, [102])];
    expect(ids(mapTreeOf(two, two))[0][1]).toEqual([[1, [3, 4], false], [2, [], false], [6, [4], false]]);
  });
  it("a part held only by a voided group stays at the component's level too", () => {
    const v = [L(1, "ENCLOSURE", 1, [101], { at: "" }), L(3, "ENCLOSURE", 101)];
    expect(ids(mapTreeOf(v, v))).toEqual([["ENCLOSURE", [[1, [3], false], [3, [], false]]]]);
  });
});
