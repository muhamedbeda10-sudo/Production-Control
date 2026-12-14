import { describe, expect, it } from "vitest";
import { cutDims, trSizeOf, type TrComponent } from "@/lib/domain/trModel";
import { borrowedShapes, referenceOf, stretched, trGroupOf, type RefPart } from "@/lib/domain/shapeReference";
import { drawnPlateOf } from "@/lib/domain/drawnShape";
import { shapeBounds } from "@/lib/domain/boxModel";
import { box3dOf, partKey, trModelOfMap } from "./box3d";
import type { BomMap, MapComponent, MapPart, MapState } from "./bomMap";
import type { LinkedPart } from "./partsMap";

// #742: a TR BoM's transformer built from its own map and the library cut parts its lines link to.
const cut = (name: string, size: string, l?: number, w?: number, thk = 5): LinkedPart => ({ name, assembly: "", size, thk, material: "M.S", qty: 1, ...(l ? { l, w } : {}) });
const stage = (state: MapState) => ({ stage: "Cutting", needed: 10, done: state === "done" ? 10 : 4, left: 6, next: null, missing: state === "missing", state });
let n = 0;
const part = (component: string, name: string, state: MapState, cuts: LinkedPart[] = []): MapPart => {
  n++;
  return { id: `${component}|#${n}`, no: n, name, keyPart: false, perUnit: 2, state, papers: 1, stages: [stage(state)], line: { id: n, model: "14006E17M17", component, partNo: n, name, pcs: 2, key: false, bent: false, cut: cuts } };
};
const comp = (component: string, state: MapState, parts: MapPart[]): MapComponent =>
  ({ component, state, stages: [{ stage: "Cutting", plan: 10, done: 5, left: 5, state, wait: { kind: "done" } }], parts, unrecorded: [], untaken: [], papers: 0 });
const map = (components: MapComponent[], hasMap = true): BomMap => ({
  line: "TR", bom: "14006E17M17", mo: null, mos: [], plan: 10, complete: 0, delayed: 0, missing: 1, left: 5, state: "missing",
  components, papers: [], model: "14006E17M17", hasMap, countedTo: "2026-12-14", boxKind: null, boxVersion: null,
});

// the live 14006E17M17 map's lines (14-12), their cut parts as the library sizes them
const TR = map([
  comp("Tank", "missing", [
    part("Tank", "Tank walls (HV / LV / front / back)", "done", [cut("Tank front wall", "5thx1406x1610", 1610, 1406)]),
    part("Tank", "Short side walls (fin pocket)", "missing", [cut("Tank short side wall with fin pocket-2", "5thx1186x1610")]),
    part("Tank", "Tank base / base plate", "started", [cut("Tank base", "5thx816xL1396", 1396, 816), cut("Tank bottom side wall", "5thx121x697", 697, 121)]),
    part("Tank", "Frame angles long side", "idle"),
    part("Tank", "Some new line nobody placed", "idle"),
  ]),
  comp("Top Cover", "started", [part("Top Cover", "Top plate", "started", [cut("Top plate", "8x770x1470", 1470, 770, 8)])]),
  comp("Core", "idle", [part("Core", "Pressing beam upper (HV / LV)", "idle", [cut("HV Pressing Beam Upper Assembly", "5thx392x1320", 1320, 392)])]),
  comp("Cable Box", "idle", [part("Cable Box", "Front cover", "idle", [cut("Front Cover", "3thx666x1580", 1580, 666, 3)]), part("Cable Box", "Main body / main sheet (temporary)", "idle", [cut("Main Sheet Cable Box", "3thx1172x1490")])]),
  { ...comp("Fins", "done", []), stages: [] },
]);

describe("trSizeOf / cutDims", () => {
  it("reads a cut part's flat size from L / W, else its size text after the thickness", () => {
    expect(cutDims(cut("x", "", 1396, 816))).toEqual([1396, 816]);
    expect(cutDims(cut("x", "5thx816xL1396"))).toEqual([1396, 816]);
    expect(cutDims(cut("x", "Ø8 rod"))).toBeNull();
  });
  it("sizes the tank from its base and its height from the wall whose other side is the tank's length", () => {
    const comps: TrComponent[] = TR.components.map((c) => ({ component: c.component, lines: c.parts.map((p) => ({ id: p.id, no: p.no, name: p.name, perUnit: p.perUnit, cut: p.line!.cut })) }));
    const s = trSizeOf(comps);
    expect([s.L, s.W, s.H]).toEqual([1396, 816, 1610]);
    expect(s.cb).toMatchObject({ w: 666 });
    expect(s.guessed).toBe(false);
  });
  it("guesses a tank with no base or top plate in the library, and says so", () => {
    expect(trSizeOf([{ component: "Tank", lines: [{ id: "a", no: 1, name: "Logo plate support", perUnit: 1, cut: [] }] }]).guessed).toBe(true);
  });
});

describe("ADR 0095: trModelOfMap (#742)", () => {
  const model = trModelOfMap(TR)!;
  const parts = box3dOf(model, TR, null);
  const byName = (name: string) => parts.find((p) => p.part.name === name)!;

  it("draws every map line once, each with shapes, and a whole component (Fins) as one part", () => {
    const lines = TR.components.flatMap((c) => c.parts);
    expect(model.parts.filter((p) => p.mapId && !p.whole).map((p) => p.mapId).sort()).toEqual(lines.map((l) => l.id).sort());
    expect(new Set(model.parts.map(partKey)).size).toBe(model.parts.length);
    for (const p of model.parts) expect(p.shapes.length, p.name).toBeGreaterThan(0);
    expect(model.parts.find((p) => p.component === "Fins")).toMatchObject({ whole: true, group: "fins" });
    for (const p of model.parts) expect(model.groups.map((g) => g.key), p.name).toContain(p.group);
  });
  it("colours each part by its own line's state, a whole component by its component", () => {
    expect(byName("Short side walls (fin pocket)").state).toBe("missing");
    expect(byName("Tank walls (HV / LV / front / back)").state).toBe("done");
    expect(byName("Tank base / base plate")).toMatchObject({ state: "started", figure: { stage: "Cutting", done: 4, of: 10 } });
    expect(byName("Fins").state).toBe("done");
    expect(byName("Main body / main sheet")).toMatchObject({ state: "idle" }); // "(temporary)" is a line the table still knows
  });
  it("marks a line the placement table does not know as approximate, never drops it", () => {
    expect(model.parts.find((p) => p.name === "Some new line nobody placed")).toMatchObject({ approx: true });
    expect(model.parts.find((p) => p.name === "Top plate")).toMatchObject({ approx: false });
  });
  it("keeps every shape inside the model's size (it starts at 0)", () => {
    for (const p of model.parts) for (const s of p.shapes) for (let i = 0; i < 3; i++) expect(s.at[i], p.name).toBeGreaterThanOrEqual(-0.001);
    expect(model.size[0]).toBeGreaterThan(1396);
    expect(model.size[1]).toBeGreaterThan(1610);
  });
  it("draws no transformer for a BoM with no parts map, nor on the box lines", () => {
    expect(trModelOfMap(map(TR.components, false))).toBeNull();
    expect(trModelOfMap({ ...TR, line: "MB" })).toBeNull();
  });
});

describe("#756: every line drawn with its map count and its cut parts' sizes", () => {
  const withQty = (c: LinkedPart, qty: number): LinkedPart => ({ ...c, qty });
  const counted = (name: string, pcs: number, cuts: LinkedPart[] = []): MapPart => { const p = part("Core", name, "idle", cuts); return { ...p, perUnit: pcs, line: { ...p.line!, pcs } }; };
  // 14002E13M13 Core #3: the design's 058 sheet 2 labels Lower Pressing Beam Stiffener Qty=6, Upper Beam Stiffener Qty=4
  const TR2 = map([...TR.components.filter((c) => c.component !== "Core"), comp("Core", "idle", [
    { ...part("Core", "Pressing beam upper (HV / LV)", "idle", [cut("HV Pressing Beam Upper Assembly", "5thx392x1320", 1320, 392)]) },
    counted("Pressing beam stiffeners", 10, [withQty(cut("Lower Pressing Beam Stiffener", "5x45x110", 110, 45), 6), withQty(cut("Upper HV/LV Pressing Beam Stiffener", "5x45x110", 110, 45), 4)]),
    counted("Core clamp bridge", 3),
    counted("Supporting rod angle ribs", 12),
  ])]);
  const model = trModelOfMap(TR2)!;
  const shapesOf = (name: string) => model.parts.find((p) => p.name === name)!.shapes;

  it("draws as many pieces as the line counts (10 stiffeners, not the 16 the template had)", () => {
    expect(shapesOf("Pressing beam stiffeners")).toHaveLength(10);
    expect(shapesOf("Core clamp bridge")).toHaveLength(3);
    expect(shapesOf("Supporting rod angle ribs")).toHaveLength(12);
    expect(shapesOf("Frame angles long side")).toHaveLength(4); // 2 angles, two legs each
  });
  it("puts a lower stiffener on the lower beams and an upper one on the upper beams", () => {
    const ys = shapesOf("Pressing beam stiffeners").map((s) => Math.round(s.at[1]));
    const [low, high] = [Math.min(...ys), Math.max(...ys)];
    expect(ys.filter((y) => y === low)).toHaveLength(6);
    expect(ys.filter((y) => y === high)).toHaveLength(4);
  });
  it("sizes a flat piece from its cut part, largest side to the template's largest", () => {
    const s = shapesOf("Pressing beam stiffeners")[0];
    expect(s.kind === "block" && [...s.size].sort((a, b) => b - a)).toEqual([110, 45, 5]);
  });
});

describe("ADR 0096: a cut part drawn as its drawing shows it (Planning library › 3D shapes, #758)", () => {
  const web = drawnPlateOf({ piece: 1, plate: 1, frame: "core", plane: "xy", at: "-595 22 -106.5", outline: "0 0; 1190 0; 1190 135; 0 135", holes: "30 35 18", thkMm: 5 })!;
  const flange = drawnPlateOf({ piece: 1, plate: 2, frame: "core", plane: "xz", at: "-595 152 -196.5", outline: "0 0; 1190 0; 1190 95; 0 95", thkMm: "5" })!;
  const beam: LinkedPart = { ...cut("HV/LV pressing beam lower", "5thx275x1190", 1190, 275), drawn: [web, flange] };
  const TR3 = map([...TR.components.filter((c) => c.component !== "Core"), comp("Core", "idle", [
    part("Core", "Pressing beam lower (HV / LV)", "idle", [beam]),
    part("Core", "Pressing beam upper (HV / LV)", "idle", [cut("HV Pressing Beam Upper Assembly", "5thx392x1320", 1320, 392)]),
  ])]);
  const model = trModelOfMap(TR3)!;
  const of = (name: string) => model.parts.find((p) => p.name === name)!;

  it("reads a row's cells, and refuses one that does not read", () => {
    expect(web).toMatchObject({ plane: "xy", at: [-595, 22, -106.5], holes: [{ at: [30, 35], r: 9 }], thk: 5 });
    expect(web.outline).toHaveLength(4);
    expect(drawnPlateOf({ piece: 1, plate: 1, frame: "cb", plane: "xy", at: "0 0 0", outline: "0 0; 1 0; 1 1", thkMm: 5 })).toBeNull();
    expect(drawnPlateOf({ piece: 1, plate: 1, frame: "core", plane: "xy", at: "0 0", outline: "0 0; 1 0; 1 1", thkMm: 5 })).toBeNull();
  });
  it("draws the drawn line's plates, the core frame's middle over the tank's, and keeps the other lines as before", () => {
    const low = of("Pressing beam lower (HV / LV)");
    expect(low.shapes.map((s) => s.kind)).toEqual(["plate", "plate"]);
    expect(low.approx).toBe(false);
    const [a, b] = low.shapes;
    expect(a.at[0] - (-595)).toBeCloseTo(b.at[0] - (-595)); // one frame offset for both plates
    expect(of("Pressing beam upper (HV / LV)").shapes.every((s) => s.kind === "block")).toBe(true);
    expect(model.note).toMatch(/^1 line drawn from the design drawings/);
  });
  it("bounds a plate by its outline in its plane and its thickness along the third axis", () => {
    expect(shapeBounds({ kind: "plate", at: [0, 10, 0], plane: "xz", outline: [[0, 0], [100, 0], [100, 50]], holes: [], thk: 5 })).toEqual({ lo: [0, 10, 0], hi: [100, 15, 50] });
    expect(shapeBounds({ kind: "plate", at: [0, 0, 0], plane: "yz", outline: [[0, 0], [20, -45]], holes: [], thk: 5 })).toEqual({ lo: [0, 0, -45], hi: [5, 20, 0] });
  });
});

describe("ADR 0098: one drawn reference per group of alike BoMs (#763)", () => {
  const plate = (frame: string, plane: string, at: string, outline: string, piece = 1, plateNo = 1) => drawnPlateOf({ piece, plate: plateNo, frame, plane, at, outline, thkMm: 5 })!;
  // 14002E13M13's tank as drawing 022 draws it: the base pan's floor, the front wall, a base channel's web 125 below
  const floor = plate("tank", "xz", "-648 -5 -310.5", "0 0; 1296 0; 1296 621; 0 621");
  const front = plate("tank", "xy", "-648 120 305.5", "0 0; 1296 0; 1296 1400; 0 1400");
  const web = plate("tank", "yz", "-609 -130 -545", "0 0; 125 0; 125 920; 0 920");
  const fin = plate("tank", "yz", "-991 120 -545.5", "0 0; 1400 0; 1400 240; 0 240");
  const rib = plate("tank", "yz", "-333 92 310.5", "0 0; 1062 0; 1062 50; 0 50");
  const tank = (walls: LinkedPart[] = [{ ...cut("Tank Front wall", "5thx1400x1952", 1952, 1400), drawn: [front] }]) => comp("Tank", "idle", [
    part("Tank", "Tank walls (HV / LV / front / back)", "idle", walls),
    part("Tank", "Tank base / base plate", "idle", [{ ...cut("Tank base", "5thx857x1537", 1537, 857), drawn: [floor] }]),
    part("Tank", "Base channels (+ support)", "idle", [{ ...cut("Base channel short side", "5x350xL=910"), drawn: [web] }]),
  ]);
  const fins = (): MapComponent => ({ ...comp("Fins", "idle", []), stages: [] });
  const off = [
    { component: "Tank", part: { ...cut("Cooling Fins A(41x240x1400,@40,Dfr=30)", "1.5Th"), id: "TN-028", drawn: [fin] } },
    { component: "Tank", part: { ...cut("Tank vertical stiffener-2", "10thx50x1062"), id: "TN-042", qty: 2, drawn: [rib] } },
  ];

  it("sizes the tank from its drawn walls and base, its floor over the drawn channels", () => {
    const comps: TrComponent[] = [{ component: "Tank", lines: tank().parts.map((p) => ({ id: p.id, no: p.no, name: p.name, perUnit: 1, cut: p.line!.cut })) }];
    expect(trSizeOf(comps)).toMatchObject({ L: 1296, W: 621, H: 1520, base: 130, at: [648, 130, 310.5], guessed: false });
  });
  it("draws a drawn part no line takes as Not on the map, and the cooling fins as the whole Fins component", () => {
    const m = { ...map([tank(), fins()]), offMap: off };
    const model = trModelOfMap(m)!;
    const look = box3dOf(model, m, null);
    const stiff = look.find((p) => p.part.code === "TN-042")!;
    expect(stiff).toMatchObject({ state: "unmapped" });
    expect(stiff.part.perBox).toBe(2);
    const finsPart = look.find((p) => p.part.name === "Fins")!;
    expect(finsPart.part.shapes).toEqual([expect.objectContaining({ kind: "plate", plane: "yz" })]);
    expect(finsPart.part.approx).toBe(false);
    expect(look.some((p) => p.part.code === "TN-028")).toBe(false);
  });
  it("groups a BoM by its family and the assemblies beyond core frame, top cover and tank", () => {
    expect(trGroupOf({ modelId: "14003E16M17", assemblies: "CB + CF + TC + TN" })).toBe("14|CB");
    expect(trGroupOf({ modelId: "14006E17M17", assemblies: "CB + CF + MB + TC + TN" })).toBe("14|CB+MB");
    const models = [{ modelId: "14002E13M13", assemblies: "CB + CF + TC + TN" }, { modelId: "14003E16M17", assemblies: "CB + CF + TC + TN" }, { modelId: "14006E17M17", assemblies: "CB + CF + MB + TC + TN" }];
    const drawn = new Map([["14002E13M13", 186]]);
    expect(referenceOf("14003E16M17", models, drawn)).toBe("14002E13M13");
    expect(referenceOf("14006E17M17", models, drawn)).toBeNull(); // a mono box: another group
    expect(referenceOf("14002E13M13", models, drawn)).toBeNull(); // its own drawing is no reference
  });
  it("takes the reference's part of the same name, stretched by the tanks, as drawn for one standard drawing, only with its pieces", () => {
    const rp = (id: string, assembly: string, name: string, size: string, qty = 1, designCode = "022-14002E13M13"): RefPart => ({ id, assembly, name, designCode, size, qty });
    const ref = [rp("R-base", "TN Tank", "Tank base", "5thx857x1537"), rp("R-wall", "TN Tank", "Tank Front wall", "5thx1400x1952"), rp("R-fin", "TN Tank", "Cooling Fins A", "1.5Th"),
      rp("R-cb", "CB Cable Box", "Front Cover", "3thx666x1580", 1, "024-00013D11"), rp("R-rib", "TN Tank", "Tank vertical stiffener-2", "10thx50x1062", 2)];
    const target = [rp("T-base", "TN Tank", "TANK  base", "5thx836xL1541", 1, "022-14003E16M17"), rp("T-wall", "TN Tank", "Tank front wall", "5thx1394x1575", 1, "022-14003E16M17"),
      rp("T-cb", "CB Cable Box", "Front Cover", "3thx666x1580", 1, "024-00013D11"), rp("T-rib", "TN Tank", "Tank vertical stiffener-2", "10thx50x877", 3, "022-14003E16M17")];
    const plates = new Map([["R-base", [floor]], ["R-wall", [front]], ["R-cb", [front]], ["R-rib", [rib, { ...rib, piece: 2 }]]]);
    const got = borrowedShapes(target, ref, plates, "14002E13M13");
    expect([...got.keys()].sort()).toEqual(["T-base", "T-cb", "T-wall"]); // 3 ribs against the reference's 2: none
    expect(got.get("T-cb")![0]).toEqual({ ...front, from: "14002E13M13" });
    const k = [1541 / 1537, 1394 / 1400, 836 / 857] as const;
    expect(got.get("T-base")![0]).toEqual({ ...stretched(floor, k), from: "14002E13M13" });
    expect(stretched(floor, k).outline[2]).toEqual([1296 * k[0], 621 * k[2]]);
    expect(stretched(front, k).thk).toBe(5);
  });
  it("marks a part drawn from the reference as approximate and names the reference", () => {
    const borrowed: LinkedPart = { ...cut("Tank Front wall", "5thx1394x1575"), drawn: [{ ...front, from: "14002E13M13" }] };
    const model = trModelOfMap({ ...map([tank([borrowed])]), bom: "14003E16M17" })!;
    expect(model.parts.find((p) => p.name === "Tank walls (HV / LV / front / back)")!.approx).toBe(true);
    expect(model.note).toMatch(/≈ the reference 14002E13M13 of its group/);
  });
});
