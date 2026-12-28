import { describe, expect, it } from "vitest";
import { bomTreeOf, type BomTreeIn } from "./bomTree";
import { byBom, dayTreeOf } from "./dayTree";
import { fitsOf, fitWords, type FitBom } from "./looseFits";
import { planStageOf } from "@/lib/domain/rules/routing";
import type { NeedRow } from "./orderNeeds";
import type { LogEntry } from "./recordingLog";
import { partedBy } from "./rowPlaces";
import { componentSays, dayBomSays, daySays, lackSays, partSays, rootSays, shortName } from "./treeSays";

// The trees of #1398, on made-up figures.
const row = (id: number, x: Partial<LogEntry>): LogEntry => ({ id, day: "2026-12-26", shift: "Day", stage: "Cutting", machine: "Laser", fg: "", part: "Tank", partsNo: "", qty: 0, mo: "", bom: "B1", note: "", line: "TR", placed: "", placedOk: true, placedMo: "", origin: "app", by: null, at: null, source: "", recording: 5, changed: false, voided: null, ...x });
const cell = (done: number, plan: number, short = 0) => ({ done, plan, short });
const tank: NeedRow = {
  key: "tank", name: "Tank", need: 10, stages: [{ stage: "Cut", done: 6 }, { stage: "Weld", done: 4 }, { stage: "Paint", done: 4 }], holds: "Cut", left: 6, words: "",
  parts: [{ label: "#1 Wall", perUnit: 4, key: true, cells: { Cut: cell(26, 40, 2) } }, { label: "#2 Base", perUnit: 1, key: true, cells: { Cut: cell(10, 10) } }],
};
const line = (id: number, partNo: number, name: string, pcs = 1) => ({ id, component: "Tank", partNo, name, pcs, key: true, group: [] });
const treeOf = (x: Partial<BomTreeIn> = {}) => bomTreeOf({ line: "TR", name: "B1", bom: "B1", scope: "bom", map: "B1", day: "2026-12-26", orders: [{ mo: "1", ordered: 10, finished: 4, due: null }], needs: [tank], lines: [line(11, 1, "Wall", 4), line(12, 2, "Base")], rows: [], refused: {}, ...x });

describe("a BoM's tree", () => {
  it("each part has its pieces a unit, how far it is and what the next unit waits for", () => {
    const t = treeOf({ rows: [row(1, { partsNo: "1", qty: 8 }), row(2, { partsNo: "1", qty: 3, stage: "Bending" }), row(3, { qty: 2, stage: "Welding" })] }), [c] = t.components;
    expect(c.parts.map((p) => [p.no, p.per, p.need, p.at, p.short, p.lineId])).toEqual([[1, 4, 40, "Cut", 2, 11], [2, 1, 10, null, 0, 12]]);
    expect(c.parts[0].papers.map((p) => p.pieces).sort()).toEqual([3, 8]);
    expect([c.papers.length, t.faults]).toEqual([1, 0]);
    expect(partSays(c.parts[0], true)).toBe("26 of 40 cut, 2 short for the next unit");
    expect(partSays(c.parts[1], true)).toBe("All 10 made");
    expect(componentSays(c)).toBe("4 still to be cut");
    expect(rootSays(t)).toMatchObject({ words: "4 of 10 finished. Tank holds it at cutting.", tone: "bad" });
  });

  it("a number the papers write and the map does not have comes first, with the name other maps give it", () => {
    const t = treeOf({ rows: [row(1, { partsNo: "2, 7", partsName: "2 Base · 7 Rib", qty: 5, review: ["Part # 7 not in the parts map of B1"] })] }), off = t.components[0].parts[0];
    expect([off.no, off.name, off.per, off.lineId, off.fault?.kind, off.fault?.pieces]).toEqual([7, "Rib", null, null, "offMap", 5]);
    expect(t.faults).toBe(1);
  });

  it("a line the map's own check refuses is said on its part; a voided row counts nowhere", () => {
    const t = treeOf({ refused: { 12: "Base has no pieces a unit" }, rows: [row(1, { partsNo: "1", qty: 9, voided: { at: "", by: null, reason: null } })] });
    expect(t.components[0].parts[0]).toMatchObject({ no: 2, fault: { kind: "badLine", says: "Base has no pieces a unit" } });
    expect(t.components[0].parts[1].paperRows).toBe(0);
  });

  it("a BoM with no order still shows what a unit is made of", () => {
    const t = treeOf({ orders: [], needs: [] });
    expect(t.components.map((c) => [c.component, c.need, c.parts.length])).toEqual([["Tank", 0, 2]]);
    expect(rootSays(t).words).toBe("No order of it is on the plan.");
  });

  it("an order's own tree takes its share of a row, and still names what the BoM's rows miss on the map", () => {
    const own = row(1, { partsNo: "1", qty: 8 }), other = row(2, { partsNo: "7", qty: 5, review: ["Part # 7 not in the parts map of B1"] });
    const t = treeOf({ scope: "mo", rows: [own], mapRows: [own, other], took: () => 2 }), wall = t.components[0].parts.find((p) => p.no === 1);
    expect([wall?.papers[0].pieces, t.faults]).toEqual([2, 1]);
  });

  it("a component the plan does not count has nothing left; a finished one shows its parts made", () => {
    const t = treeOf({ needs: [{ ...tank, holds: null, left: 0, stages: [{ stage: "Cut", done: 10 }], parts: [] }], lines: [line(11, 1, "Wall", 4), { ...line(12, 1, "Lug"), component: "Mono Box" }] }), [made, box] = t.components;
    expect(partSays(made.parts[0], true)).toBe("All made");
    expect([box.counted, box.left, box.made, componentSays(box)]).toEqual([false, 0, 0, "Not counted on the plan"]);
  });

  it("a map several BoMs are made by says so, not that nobody ordered it", () => {
    expect(rootSays(treeOf({ orders: [], needs: [], madeBy: ["P1", "P2"] })).words).toBe("2 BoMs are made by this map.");
  });

  it("a name loses its drawing number and its group's words", () => expect([shortName("Side wall (temporary)"), shortName("Base · one of 3")]).toEqual(["Side wall", "Base"]));
});

describe("a day as a tree", () => {
  const went = (outside: number) => ({ orders: 3, outside, waiting: 0, nothing: 0, at: null }) as unknown as LogEntry["went"];
  it("pieces by stage beside the whole units the facts hold, and what the next unit waits for", () => {
    const rows = [row(1, { partsNo: "1", partsName: "1 Wall", qty: 8, went: went(0) }), row(2, { partsNo: "", stage: "Welding", qty: 2, went: went(1) }), row(3, { bom: "", part: "Hinge", qty: 40, went: went(0) }), row(4, { qty: 99, extra: "Recut" })];
    const d = dayTreeOf({ day: "2026-12-26", rows, made: [{ line: "TR", bom: "b1", component: "Tank", stage: "Welding", units: 2 }], needs: new Map([["TR|B1", { ordered: 10, finished: 4, needs: [tank] }]]), bomOf: (e) => ({ line: e.line, bom: e.bom }) });
    const [b] = d.boms, [c] = b.components;
    expect([d.boms.length, b.ordered, b.finished, b.pieces]).toEqual([1, 10, 4, 10]);
    expect(c.stages.map((s) => s.work.map((w) => [w.id, w.machine, w.shift, w.pieces]))).toEqual([[[1, "Laser", "Day", 8]], [[2, "Laser", "Day", 2]]]);
    expect(c.stages.map((s) => [s.stage, s.pieces, s.units])).toEqual([["Cutting", 8, 0], ["Welding", 2, 2]]);
    expect(c.parts.map((p) => [p.no, p.name, p.pieces])).toEqual([[1, "Wall", 8]]);
    expect([daySays(c), lackSays(c), dayBomSays(b)]).toEqual(["2 units welded", "Next unit waits for part 1", "10 pieces worked on, 1 on no order"]);
    expect(d.standard).toMatchObject([{ line: "TR", name: "Hinge", pieces: 40 }]);
    expect(d.extra).toEqual([{ line: "TR", rows: 1, pieces: 99 }]);
  });
});

describe("a day of a project counted by its cutting programs (ADR 0150)", () => {
  const went = (at: "orders" | "already", n: number) => ({ orders: 0, outside: 0, waiting: 0, nothing: 0, step: 0, already: 0, [at]: n, at }) as LogEntry["went"];
  it("its programs are one branch, its units stand once, and the whole units a paper wrote are in no sum", () => {
    const rows = [row(1, { part: "Right door", qty: 3, went: went("orders", 3) }), row(2, { part: "Left door", qty: 10, went: went("orders", 10) }), row(3, { part: "ENCLOSURE", qty: 5, placedOk: false, went: went("already", 5) }), row(4, { part: "ENCLOSURE", stage: "Bending", qty: 2, went: went("orders", 2) })];
    const [b] = dayTreeOf({ day: "2026-12-26", rows, made: ["ENCLOSURE", "SKID BASE"].flatMap((component) => [1, 2].map((units) => ({ line: "TR", bom: "B1", component, stage: "Cutting", units }))), needs: new Map(), bomOf: (e) => ({ line: e.line, bom: e.bom }),
      programOf: (e) => (e.stage !== "Cutting" ? null : e.placedOk ? "run" : "said"), programLacks: new Map([["TR|B1", [{ no: "RIGHT DOOR-004", name: "RIGHT DOOR-004", short: 1, done: 3, plan: 25 }]]]) }).boms;
    const [c, bent] = b.components;
    expect([b.components.length, b.pieces, bent.name, bent.pieces]).toEqual([2, 15, "Case", 2]);
    expect([c.name, c.pieces, c.stages.map((s) => [s.stage, s.pieces, s.units])]).toEqual(["Cutting programs", 13, [["Cutting", 13, 3]]]);
    expect(c.parts.map((p) => [p.name, p.pieces])).toEqual([["Left door", 10], ["Case, written as whole units: only compared", 5], ["Right door", 3]]);
    expect(lackSays(c)).toBe("Next unit waits for RIGHT DOOR-004");
  });
});

describe("a day's units and shares", () => {
  const day = (rows: LogEntry[], made: { stage: string; units: number }[]) => dayTreeOf({ day: "2026-12-26", rows, made: made.map((m) => ({ line: "TR", bom: "B1", component: "Tank", ...m })), needs: new Map(), bomOf: (e) => ({ line: e.line, bom: e.bom }) }).boms[0].components[0];
  it("the plan's one stage of two papers gives its units once, on the last", () => {
    const c = day([row(1, { stage: "Bending", qty: 6 }), row(2, { stage: "Pressing", qty: 6 }), row(3, { stage: "Welding", qty: 4 }), row(4, { stage: "Grinding", qty: 4 })], [{ stage: planStageOf("Pressing"), units: 6 }, { stage: planStageOf("Welding"), units: 4 }]);
    expect(c.stages.reduce((n, s) => n + s.units, 0)).toBe(10);
    expect(c.stages.filter((s) => s.units > 0).map((s) => s.stage)).toEqual(["Bending", "Grinding"]);
  });
  it("who made it: one line a machine, shift and paper, the most first, and they add up to the stage", () => {
    const [s] = day([row(1, { qty: 6, recording: 7 }), row(2, { qty: 5, recording: 7 }), row(3, { qty: 20, recording: 8, shift: "Night" }), row(4, { qty: 3, recording: 7, machine: "Punch" })], []).stages;
    expect(s.work.map((w) => [w.id, w.machine, w.shift, w.recording, w.pieces])).toEqual([[3, "Laser", "Night", 8, 20], [1, "Laser", "Day", 7, 11], [4, "Punch", "Day", 7, 3]]);
    expect(s.work.reduce((n, w) => n + w.pieces, 0)).toBe(s.pieces);
  });
  it("a row of two parts gives each half of what went on no order", () => {
    const c = day([row(1, { partsNo: "1, 2", qty: 5, went: { orders: 0, outside: 10, waiting: 0, nothing: 0, step: 0, already: 0, at: null } as unknown as LogEntry["went"] })], []);
    expect([c.parts.map((p) => p.went.outside), c.went.outside]).toEqual([[5, 5], 10]);
  });
});

describe("a row on several orders", () => {
  const two = row(1, { stage: "Painting", qty: 28, mo: "", placedOn: [{ mo: "1", units: 10 }, { mo: "2", units: 18 }], went: { orders: 28, outside: 0, waiting: 0, nothing: 0, step: 0, already: 0, at: "orders" } });
  const bomOf = (e: LogEntry) => ({ line: "TR" as const, bom: e.placedOn?.[0]?.mo === "2" ? "B2" : "B1" });
  it("of two BoMs stands under each with its own share; of one it stays one row", () => {
    expect(byBom(two, bomOf).map((e) => [bomOf(e).bom, e.qty, e.went?.orders, e.placedOn?.length])).toEqual([["B1", 10, 10, 1], ["B2", 18, 18, 1]]);
    expect(byBom(two, () => ({ line: "TR", bom: "B1" }))).toEqual([two]);
  });
  it("the shares are whole and add up", () => {
    expect([partedBy(5, [1, 1]), partedBy(7, [5, 2]), partedBy(1, [1, 1, 1]), partedBy(4, [0, 0])]).toEqual([[3, 2], [5, 2], [1, 0, 0], [4, 0]]);
  });
  it("a stage's units stand on the papers that placed them, by the stage the engine read", () => {
    const stud = row(1, { stage: "Stud Welding", planStage: "Welding", qty: 250, placedOn: [{ mo: "1", units: 250 }] }), step = row(2, { stage: "Welding", planStage: "Welding", qty: 90, went: { orders: 0, outside: 0, waiting: 0, nothing: 0, step: 90, already: 0, at: "step" } });
    const [c] = dayTreeOf({ day: "2026-12-20", rows: [stud, step], made: [{ line: "TR", bom: "B1", component: "Tank", stage: "Welding", units: 250 }], needs: new Map(), bomOf }).boms[0].components;
    expect(c.stages.map((s) => [s.stage, s.units, s.step])).toEqual([["Welding", 0, true], ["Stud Welding", 250, false]]);
    const wait = { ...step, went: { ...step.went!, step: 0, waiting: 90, at: "waiting" as const } }, [w] = dayTreeOf({ day: "2026-12-20", rows: [stud, wait], made: [{ line: "TR", bom: "B1", component: "Tank", stage: "Welding", units: 250 }], needs: new Map(), bomOf }).boms[0].components;
    expect(w.stages.map((s) => [s.stage, s.units, s.step])).toEqual([["Welding", 0, false], ["Stud Welding", 250, false]]);
  });
});

describe("where a loose piece could go", () => {
  const parts = (n: number, from = "") => Array.from({ length: n }, (_, i) => ({ no: i + 1, name: `Part ${i + 1}${from}`, pcs: 1 }));
  const bom = (b: string, left: number, p = parts(5), line: FitBom["line"] = "TR"): FitBom => ({ line, bom: b, components: [{ component: "Tank", parts: p, open: [{ stage: "Welding", left, mo: "9" }] }] });
  const ask = { line: "TR" as const, bom: "12006E11M15", component: "Tank", stage: "Welding", parts: [] };
  it("only its own family, only what is still needed at that stage, the same tank number first", () => {
    const got = fitsOf(ask, [bom("12006E11M15", 0), bom("12006E12M15", 4), bom("12007E11M11", 9), bom("14006E11M15", 50), bom("12008E11M11", 0)]);
    expect(got.map((f) => [f.bom, f.left, f.code])).toEqual([["12006E12M15", 4, "M"], ["12007E11M11", 9, ""]]);
    expect(got.map(fitWords)).toEqual(["The same tank and cover number", "5 of 5 parts alike, check the size"]);
    expect(fitsOf({ ...ask, stage: "Painting" }, [bom("12006E12M15", 4)])).toEqual([]);
  });
  it("a component that is not alike is no place; a different drawing is another part", () => {
    const lv = (b: string, no: string) => bom(b, 5, [{ no: 1, name: `Door (123-45-AB-${no})`, pcs: 1 }], "LV"), of = { ...ask, line: "LV" as const, bom: "P1" };
    expect(fitsOf(ask, [bom("12006E11M15", 0), bom("12007E11M11", 9, parts(5, " other"))])).toEqual([]);
    expect(fitsOf(of, [lv("P1", "00001"), lv("P2", "00002"), lv("P3", "00001")]).map((f) => [f.bom, f.drawings])).toEqual([["P3", true]]);
  });
});
